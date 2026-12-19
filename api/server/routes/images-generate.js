/**
 * Image generation and editing via Cloudflare Workers AI. Size, style,
 * negative prompt, seed and a reference image are validated in
 * packages/api imageGeneration, which also picks the model chain, gates the
 * prompt with llama-guard and renders the image. This route keeps the wiring:
 * auth, burst/daily limits (Free 5/day, Lite 15/day, Pro 75/day, Enterprise
 * 300/day), the Indic text overlay, and the response. Requires
 * CF_ACCOUNT_ID + CF_API_TOKEN in .env.
 */
const express = require('express');
const mongoose = require('mongoose');
const requireJwtAuth = require('~/server/middleware/requireJwtAuth');
const configMiddleware = require('~/server/middleware/config/app');
const { imagesLimiter } = require('~/server/middleware/limiters');
const {
  normalizeImageRequest,
  generateImage,
  checkImagePrompt,
  createImageUsageHandler,
} = require('@librechat/api');
const db = require('~/models');
const { persistGeneratedImage } = require('~/server/services/Images/persistGeneratedImage');
const { enforcer, configForRequest } = require('~/server/services/billing/entitlements');

/** Optional sharp import: the text overlay degrades to the plain image when
 *  the module or the system fonts are missing. */
let sharp = null;
try {
  sharp = require('sharp');
} catch {
  sharp = null;
}

const router = express.Router();
const MAX_PER_WINDOW = 5;
const hits = new Map(); // userId -> [timestamps] (burst guard)
const { imageCapFor } = require('~/server/config/planCaps');

function limited(userId, cap) {
  const day = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const key = `${userId}:${day}`;
  const used = hits.get(key) || 0;
  if (used >= cap) return true;
  hits.set(key, used + 1);
  return false;
}

function imageType(buffer) {
  if (buffer.subarray(0, 2).equals(Buffer.from([0xff, 0xd8]))) {
    return { mime: 'image/jpeg', extension: 'jpg' };
  }
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { mime: 'image/png', extension: 'png' };
  }
  return { mime: 'application/octet-stream', extension: 'bin' };
}

function sendImage(res, buffer) {
  const type = imageType(buffer);
  res.setHeader('Content-Type', type.mime);
  res.setHeader('Content-Disposition', `inline; filename="baanzon-image.${type.extension}"`);
  return res.send(buffer);
}

/** Quoted strings in the prompt ("..." / “...” / «...») are the text the user
 *  wants IN the image. Diffusion models render Latin text passably but Indic
 *  scripts as garbage, so we composite it ourselves with real fonts. */
const QUOTED_RE = /["“«']([^"”»']{1,60})["”»']/g;
const COMPOSITE_TRIGGER_RE =
  /\b(add|with|saying|write|text|caption|include|put|तस्वीर|लिखो|लिखें|दिखाओ|text|எழுத|రాయండి|লেখো)\b/i;

/** Extracts the overlay texts from a prompt: quoted fragments only - never
 *  the whole prompt (that would caption the image with instructions). */
function extractOverlayText(prompt) {
  if (!COMPOSITE_TRIGGER_RE.test(prompt)) {
    return [];
  }
  const texts = [];
  for (const match of prompt.matchAll(QUOTED_RE)) {
    const piece = match[1].trim();
    if (piece) {
      texts.push(piece);
    }
  }
  return texts.slice(0, 2);
}

/** Composites the overlay texts onto the image (centered band at the bottom,
 *  auto-wrapped, white with a dark scrim) via an SVG overlay. Uses Noto fonts
 *  (pod-level install) so Indic scripts render correctly. Degrades to the
 *  plain image on any failure - generation itself never breaks. */
async function compositeText(buffer, texts) {
  if (!sharp || texts.length === 0) {
    return buffer;
  }
  try {
    const image = sharp(buffer);
    const meta = await image.metadata();
    const width = meta.width || 1024;
    const height = meta.height || 1024;
    const fontSize = Math.max(28, Math.round(width / 18));
    const lineHeight = Math.round(fontSize * 1.3);
    // Wrap each text to the image width (roughly fontSize chars per line).
    const lines = [];
    for (const text of texts) {
      let current = '';
      for (const word of text.split(/\s+/)) {
        if ((current + ' ' + word).trim().length > Math.floor(width / (fontSize * 0.62))) {
          if (current) lines.push(current.trim());
          current = word;
        } else {
          current = `${current} ${word}`;
        }
      }
      if (current.trim()) lines.push(current.trim());
    }
    if (lines.length === 0) {
      return buffer;
    }
    const bandHeight = lines.length * lineHeight + Math.round(fontSize);
    const y0 = height - bandHeight - Math.round(fontSize * 0.6);
    const tspans = lines
      .map(
        (line, i) =>
          `<text x="${Math.round(width / 2)}" y="${y0 + Math.round(fontSize * 1.1) + i * lineHeight}" text-anchor="middle" font-family="Noto Sans, Noto Sans Devanagari, Noto Sans Tamil, Noto Sans Telugu, sans-serif" font-size="${fontSize}" font-weight="600" fill="#ffffff" stroke="#000000" stroke-width="${Math.max(2, fontSize / 16)}" paint-order="stroke">${line
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')}</text>`,
      )
      .join('');
    const svg = `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg"><rect x="0" y="${y0}" width="${width}" height="${bandHeight}" fill="#000000" opacity="0.45"/>${tspans}</svg>`;
    const composited = await image
      .composite([{ input: Buffer.from(svg), top: 0, left: 0 }])
      .png()
      .toBuffer();
    return composited;
  } catch {
    return buffer;
  }
}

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

async function countImagesToday(userId) {
  const row = await mongoose.connection.db
    .collection('usage_counters')
    .findOne({ key: `img:${userId}:${istDay()}` });
  return row?.count || 0;
}

/** The single daily-limit check shared by generation enforcement and the meter. */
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

const imageUsage = createImageUsageHandler({
  checkUsage: checkImageUsage,
  tierCap: async (userId, req) => {
    const tier = await userTier(userId);
    return enforcer.resolveEffectiveLimit({
      plan: tier,
      resource: 'media',
      config: configForRequest(req),
      fallbackLimit: imageCapFor(tier),
    });
  },
  countToday: countImagesToday,
});

router.get('/usage', requireJwtAuth, configMiddleware, imageUsage.getImageUsage);

router.post('/', requireJwtAuth, configMiddleware, imagesLimiter, async (req, res) => {
  const request = normalizeImageRequest(req.body);
  if (!request.prompt) {
    return res.status(400).json({ message: 'prompt is required' });
  }
  if (limited(`${req.user.id}`, MAX_PER_WINDOW)) {
    return res.status(429).json({ message: 'Too many images this minute - try again shortly.' });
  }
  const today = istDay();
  const usage = await checkImageUsage(req.user.id, req);
  if (!usage.allowed) {
    return res.status(402).json({
      message: `Daily image limit reached (${usage.limit}/day on your plan) - resets tonight.`,
    });
  }
  const account = process.env.CF_ACCOUNT_ID;
  const token = process.env.CF_API_TOKEN;
  if (!account || !token) {
    return res
      .status(501)
      .json({ message: 'Image generation is not configured on this deployment.' });
  }
  const verdict = await checkImagePrompt(request.prompt, { accountId: account, token });
  if (!verdict.safe) {
    return res.status(422).json({
      message: 'That prompt is not allowed. Try describing a different image.',
      category: verdict.category,
    });
  }
  try {
    const result = await generateImage(request, { accountId: account, token });
    if (!result) {
      return res.status(502).json({ message: 'Image generation failed' });
    }
    /**
     * Count the generation only once it succeeded. Charging the daily cap up
     * front meant a provider failure cost the user one of their images for the
     * day, which they cannot get back.
     */
    await mongoose.connection.db
      .collection('usage_counters')
      .updateOne(
        { key: `img:${req.user.id}:${today}` },
        { $setOnInsert: { userId: req.user.id, date: today, kind: 'image' }, $inc: { count: 1 } },
        { upsert: true },
      );
    await enforcer.record({
      userId: req.user.id,
      resource: 'media',
      value: 1,
      unit: 'image',
    });
    let rendered = result.buffer;
    const overlayTexts = extractOverlayText(request.prompt);
    if (overlayTexts.length > 0) {
      rendered = await compositeText(rendered, overlayTexts);
    }
    res.setHeader('X-Baanzon-Model', result.model);
    res.setHeader('X-Baanzon-Size', request.size);
    res.setHeader('X-Baanzon-Style', request.style);
    if (result.seed != null) {
      res.setHeader('X-Baanzon-Seed', String(result.seed));
    }
    /**
     * Persist so the image can be listed later. The helper never throws: a
     * failure to index costs the user nothing, and the bytes still stream.
     */
    const persisted = await persistGeneratedImage({
      db,
      userId: req.user.id,
      buffer: rendered,
      /** Sniffed, not assumed: the provider returns jpeg or png depending on the
       *  model, and the route already sniffs the same way to set Content-Type. */
      mime: imageType(rendered).mime,
      model: result.model,
      conversationId: req.body?.conversationId,
    });
    if (persisted?.fileId) {
      res.setHeader('X-Baanzon-File-Id', persisted.fileId);
      res.setHeader('X-Baanzon-Image-Url', persisted.filepath);
    }
    return sendImage(res, rendered);
  } catch (err) {
    return res
      .status(502)
      .json({ message: 'Image generation failed', detail: String(err.message).slice(0, 200) });
  }
});

module.exports = router;
