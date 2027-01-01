/**
 * Live visual voice turn: speech transcript + camera/screen frames -> Diya reply.
 *
 * Conversation-backed: the turn verifies conversation ownership/tenant, loads
 * persisted history plus chat memory/personalization (temporary-chat memory
 * exclusion applies), and persists both messages back into the conversation.
 * Validation, vision message building and model-chain failover live in
 * `@librechat/api` (`voice/visualContext`); this module is wiring only.
 * Mounted at `/api/voice/live`.
 */
const crypto = require('crypto');
const express = require('express');
const { logger } = require('@librechat/data-schemas');
const {
  runVisualTurn,
  createRedisVisualRateLimiter,
  createVisualRateLimiter,
  chargeTextTurn,
  mintOrbContextToken,
  buildVoiceConfig,
  voiceFeaturesFromFlags,
  resolveFlagMap,
  ioredisClient,
  normalizeTier,
  voiceQuotaRemaining,
  resolveReplyLanguage,
  resolveVisualConversation,
  buildVisualContextInstructions,
  persistVisualTurn,
  visualChatRateLimitKey,
} = require('@librechat/api');
const requireJwtAuth = require('~/server/middleware/requireJwtAuth');
const { voiceLimiter } = require('~/server/middleware/limiters');
const { resolveModelChain } = require('~/server/services/billing/modelRouter');
const { enforcer, configForRequest } = require('~/server/services/billing/entitlements');
const { getVoiceRuntime, userTier } = require('~/server/services/Voice/voiceUsage');
const { recordVoiceTokens } = require('~/server/services/Voice/turnMetering');
const db = require('~/models');

const router = express.Router();
const FALLBACK_VISION_MODEL = '@cf/meta/llama-4-scout-17b-16e-instruct';
const DEFAULT_VISUAL_QUESTION =
  'What is visible in this image? Describe it briefly and read any text you can see.';
const visualRateLimiter =
  typeof createRedisVisualRateLimiter === 'function' && ioredisClient
    ? createRedisVisualRateLimiter({ redis: ioredisClient })
    : createVisualRateLimiter();

function orbContextToken(userId) {
  return typeof mintOrbContextToken === 'function'
    ? mintOrbContextToken({ userId: String(userId), secret: process.env.JWT_SECRET })
    : undefined;
}

function voiceConfigFor(req) {
  return buildVoiceConfig(req?.config?.config?.voice ?? req?.config?.voice ?? null);
}

async function resolveVoiceFeatures(req) {
  const levers = req?.config?.config?.featureFlags ?? req?.config?.featureFlags;
  let overrides = [];
  try {
    const models = require('~/models');
    if (typeof models.listFlagOverrides === 'function') {
      overrides = (await models.listFlagOverrides()) || [];
    }
  } catch {
    /* flag overrides unavailable: fall back to config levers/defaults */
  }
  const flags =
    typeof resolveFlagMap === 'function'
      ? resolveFlagMap(levers, Array.isArray(overrides) ? overrides : [])
      : levers;
  return voiceFeaturesFromFlags(flags);
}

async function voiceQuotaLeft(req, userId) {
  const config = buildVoiceConfig(req?.config?.config?.voice ?? req?.config?.voice ?? null);
  const tier = normalizeTier(await userTier(userId));
  return voiceQuotaRemaining({
    usage: getVoiceRuntime().usage,
    userId: String(userId),
    tier,
    config,
    enforcer,
    billingConfig: configForRequest(req),
  });
}

router.post('/turn', requireJwtAuth, voiceLimiter, async (req, res) => {
  const userId = String(req.user?.id ?? req.user?._id?.toString?.() ?? '');
  if (!userId) {
    return res.status(401).json({ error: 'auth_required' });
  }
  const tenantId =
    typeof req.user?.tenantId === 'string' && req.user.tenantId !== '' ? req.user.tenantId : null;

  const voiceConfig = voiceConfigFor(req);
  if (voiceConfig.enabled === false) {
    return res.status(503).json({ error: 'voice_disabled' });
  }
  const features = await resolveVoiceFeatures(req);
  if (!features.visual) {
    return res.status(403).json({ error: 'voice_visual_disabled' });
  }

  try {
    if ((await voiceQuotaLeft(req, userId)) <= 0) {
      return res.status(429).json({ error: 'voice_quota_exhausted' });
    }
  } catch (error) {
    // A broken counter read fails open; completed turns are still charged below.
    logger.warn(`[voice-live] quota check failed: ${error.message}`);
  }

  const conversation = await resolveVisualConversation({
    conversationId: req.body?.conversationId,
    userId,
    tenantId,
    isTemporary: req.body?.isTemporary,
    interfaceConfig: req.config?.interfaceConfig,
    db,
    newId: () => crypto.randomUUID(),
  });
  if (!conversation.ok) {
    return res.status(conversation.status).json({
      error: conversation.error,
      message: conversation.message,
    });
  }

  let additionalInstructions = '';
  try {
    additionalInstructions = await buildVisualContextInstructions({
      req,
      userId,
      isTemporary: conversation.isTemporary,
      db,
    });
  } catch (error) {
    logger.warn(`[voice-live] context build failed: ${error.message}`);
  }

  const baseUrl = process.env.OPRAIZ_BASEURL;
  const apiKey = process.env.OPRAIZ_API_KEY;
  const tier = String(req.user?.subscriptionTier || 'free').toLowerCase();
  const text = typeof req.body?.text === 'string' ? req.body.text : '';
  const chain = baseUrl && apiKey ? resolveModelChain(tier, 'baanzon-vision', text) : [];
  const models = (
    chain.length > 0 ? chain : [process.env.VOICE_VISION_MODEL || FALLBACK_VISION_MODEL]
  ).slice(0, 3);

  const body = { ...req.body };
  if (conversation.history.length > 0) {
    body.history = conversation.history;
  } else if (Array.isArray(req.body?.history)) {
    body.history = req.body.history;
  }

  const result = await runVisualTurn({
    body,
    baseUrl,
    apiKey,
    models,
    fetchImpl: fetch,
    userId,
    rateLimitKey: visualChatRateLimitKey(userId, tenantId),
    rateLimiter: visualRateLimiter,
    additionalInstructions,
    onAudit: (meta) => logger.debug('[voice-live] audit', meta),
  });

  if (!result.ok) {
    return res.status(result.status).json({
      error: result.error,
      ...(result.message ? { message: result.message } : {}),
    });
  }

  const userText = text.trim() === '' ? DEFAULT_VISUAL_QUESTION : text.trim();
  await persistVisualTurn({
    db,
    userId,
    conversationId: conversation.conversationId,
    parentMessageId: conversation.parentMessageId,
    userText,
    reply: result.reply,
    isTemporary: conversation.isTemporary,
    interfaceConfig: req.config?.interfaceConfig,
    newId: () => crypto.randomUUID(),
  });

  try {
    await chargeTextTurn({
      usage: getVoiceRuntime().usage,
      userId,
      parts: [userText, result.reply],
    });
    await recordVoiceTokens(userId, {
      inputText: userText,
      reply: result.reply,
      providerTotalTokens: result.usage?.totalTokens,
    });
  } catch (err) {
    logger.warn('[voice-live] metering failed', { error: err.message });
  }

  const voiceContextToken = orbContextToken(userId);
  const replyLanguage = resolveReplyLanguage(req.body?.language, result.reply);
  return res.json({
    reply: result.reply,
    conversationId: conversation.conversationId,
    ...(replyLanguage ? { language: replyLanguage } : {}),
    ...(voiceContextToken ? { voiceContextToken } : {}),
  });
});

module.exports = router;
