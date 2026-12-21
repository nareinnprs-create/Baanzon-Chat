/**
 * Image editing: inpainting, object removal, outpaint, background replacement,
 * upscale and variations. Validation, mask rasterisation and provider adapters
 * live in packages/api (images/edit); this route only wires auth, burst/daily
 * limits, moderation, persistence and the JSON response.
 *
 * Mounted at /api/images/edit before /api/images.
 */
const express = require('express');
const mongoose = require('mongoose');
const { logger } = require('@librechat/data-schemas');
const requireJwtAuth = require('~/server/middleware/requireJwtAuth');
const configMiddleware = require('~/server/middleware/config/app');
const { imagesLimiter } = require('~/server/middleware/limiters');
const {
  prepareImageEditRequest,
  editImage,
  createImageEditProviderFromEnv,
  createGeneratedImageLoader,
  checkImagePrompt,
  ImageEditError,
} = require('@librechat/api');
const db = require('~/models');
const {
  persistGeneratedImage,
  IMAGES_ROOT,
} = require('~/server/services/Images/persistGeneratedImage');
const { enforcer, configForRequest } = require('~/server/services/billing/entitlements');
const { imageCapFor } = require('~/server/config/planCaps');

const router = express.Router();
const loader = createGeneratedImageLoader({ getFiles: db.getFiles, imagesRoot: IMAGES_ROOT });

async function userTier(userId) {
  const tier = await mongoose.connection.db
    .collection('users')
    .findOne(
      { _id: new mongoose.Types.ObjectId(String(userId)) },
      { projection: { subscriptionTier: 1 } },
    );
  return String(tier?.subscriptionTier || 'free').toLowerCase();
}

function istDay() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

/** Same daily-limit check the generation route enforces. */
async function checkImageUsage(userId, req) {
  const tier = await userTier(userId);
  const row = await mongoose.connection.db
    .collection('usage_counters')
    .findOne({ key: `img:${userId}:${istDay()}` });
  return enforcer.check({
    userId,
    plan: tier,
    resource: 'media',
    window: 'day',
    config: configForRequest(req),
    fallbackLimit: imageCapFor(tier),
    fallbackUsed: row?.count || 0,
  });
}

router.get('/history', requireJwtAuth, async (req, res) => {
  try {
    const rawLimit = Number(req.query?.limit ?? 24);
    const limit = Number.isInteger(rawLimit) ? Math.min(Math.max(rawLimit, 1), 50) : 24;
    const edits = await db.listImageEdits(req.user.id, limit);
    return res.status(200).json({ edits, limit });
  } catch (_error) {
    return res.status(500).json({ message: 'Could not load image edit history' });
  }
});

router.post('/', requireJwtAuth, configMiddleware, imagesLimiter, async (req, res) => {
  let request;
  try {
    request = await prepareImageEditRequest(req.body, {
      loadGeneratedImage: (fileId) => loader(req.user.id, fileId),
    });
  } catch (err) {
    if (err instanceof ImageEditError) {
      return res.status(err.status).json({ message: err.message, code: err.code });
    }
    return res.status(400).json({ message: 'Invalid image edit request' });
  }

  const today = istDay();
  const usage = await checkImageUsage(req.user.id, req);
  if (!usage.allowed) {
    return res.status(402).json({
      message: `Daily image limit reached (${usage.limit}/day on your plan) - resets tonight.`,
    });
  }

  const provider = createImageEditProviderFromEnv();
  if (!provider) {
    return res.status(503).json({ message: 'Image editing is not configured on this deployment.' });
  }

  const account = process.env.CF_ACCOUNT_ID;
  const token = process.env.CF_API_TOKEN;
  if (account && token) {
    const verdict = await checkImagePrompt(request.effectivePrompt, { accountId: account, token });
    if (!verdict.safe) {
      return res.status(422).json({
        message: 'That prompt is not allowed. Try describing a different edit.',
        category: verdict.category,
      });
    }
  }

  try {
    const result = await editImage(request, { provider });
    const produced = result.images.length;

    /** Charge only for images the provider actually produced. */
    await mongoose.connection.db.collection('usage_counters').updateOne(
      { key: `img:${req.user.id}:${today}` },
      {
        $setOnInsert: { userId: req.user.id, date: today, kind: 'image' },
        $inc: { count: produced },
      },
      { upsert: true },
    );
    await enforcer.record({
      userId: req.user.id,
      resource: 'media',
      value: produced,
      unit: 'image',
    });

    const images = [];
    for (const image of result.images) {
      const persisted = await persistGeneratedImage({
        db,
        userId: req.user.id,
        buffer: image.buffer,
        mime: image.mime,
        model: result.model,
        conversationId: request.conversationId,
      });
      const url =
        persisted?.filepath ?? `data:${image.mime};base64,${image.buffer.toString('base64')}`;
      images.push({
        fileId: persisted?.fileId ?? null,
        url,
        mime: image.mime,
        bytes: image.buffer.length,
        width: image.width ?? null,
        height: image.height ?? null,
        seed: image.seed ?? null,
        revisedPrompt: image.revisedPrompt ?? null,
        model: result.model,
        provider: result.provider,
      });
    }

    try {
      await db.createImageEdit({
        user: req.user.id,
        operation: request.operation,
        prompt: request.prompt,
        revisedPrompt: result.revisedPrompt,
        seed: images[0]?.seed ?? null,
        model: result.model,
        provider: result.provider,
        sourceFileId: request.sourceFileId,
        conversationId: request.conversationId,
        images: images.map((image) => ({
          fileId: image.fileId ?? undefined,
          url: image.url,
          mime: image.mime,
          bytes: image.bytes,
          width: image.width ?? undefined,
          height: image.height ?? undefined,
          seed: image.seed,
          revisedPrompt: image.revisedPrompt ?? undefined,
        })),
      });
    } catch (historyError) {
      logger.warn('[images/edit] failed to record history:', historyError);
    }

    return res.status(200).json({
      operation: request.operation,
      prompt: request.prompt,
      revisedPrompt: result.revisedPrompt,
      seed: images[0]?.seed ?? null,
      model: result.model,
      provider: result.provider,
      images,
      usage: { count: produced, requested: request.count },
    });
  } catch (err) {
    if (err instanceof ImageEditError) {
      return res.status(err.status).json({ message: err.message, code: err.code });
    }
    return res.status(502).json({
      message: 'Image editing failed',
      detail: String(err?.message ?? err).slice(0, 200),
    });
  }
});

module.exports = router;
