/**
 * Live visual voice turn: speech transcript + camera/screen frames -> Diya reply.
 *
 * Validation, vision message building and model-chain failover live in
 * `@librechat/api` (`voice/visualContext`); this module is wiring only.
 * Mounted at `/api/voice/live`.
 */
const express = require('express');
const requireJwtAuth = require('~/server/middleware/requireJwtAuth');
const { voiceLimiter } = require('~/server/middleware/limiters');
const { runVisualTurn } = require('@librechat/api');
const { resolveModelChain } = require('~/server/services/billing/modelRouter');

const router = express.Router();
const FALLBACK_VISION_MODEL = '@cf/meta/llama-4-scout-17b-16e-instruct';

router.post('/turn', requireJwtAuth, voiceLimiter, async (req, res) => {
  const baseUrl = process.env.OPRAIZ_BASEURL;
  const apiKey = process.env.OPRAIZ_API_KEY;
  const tier = String(req.user?.subscriptionTier || 'free').toLowerCase();
  const text = typeof req.body?.text === 'string' ? req.body.text : '';
  const chain = baseUrl && apiKey ? resolveModelChain(tier, 'baanzon-vision', text) : [];
  const models = (
    chain.length > 0 ? chain : [process.env.VOICE_VISION_MODEL || FALLBACK_VISION_MODEL]
  ).slice(0, 3);

  const result = await runVisualTurn({
    body: req.body,
    baseUrl,
    apiKey,
    models,
    fetchImpl: fetch,
  });

  if (!result.ok) {
    return res.status(result.status).json({
      error: result.error,
      ...(result.message ? { message: result.message } : {}),
    });
  }
  return res.json({ reply: result.reply });
});

module.exports = router;
