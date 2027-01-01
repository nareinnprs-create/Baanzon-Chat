/**
 * Voice Mode config endpoint + Diya audio endpoints.
 *
 * `GET  /config`        - client-facing Voice Mode payload: generic voice labels,
 *                         default mode, and the user's remaining voice seconds.
 *                         Provider and model identities never leave the server.
 * `POST /session-token` - short-lived HS256 voice session token + optional
 *                         server-signed scribe context token (V-19/V-20).
 * `POST /stt`           - speech in: Whisper large-v3-turbo on Workers AI
 *                         (auto language detection), base64 audio in, text out.
 * `POST /tts`           - speech out: one fixed female voice per language,
 *                         served as audio.
 *
 * Quota bypass hardening (V-20): a client-supplied `purpose` string is never
 * trusted. Orb TTS exemption requires a signed `voiceContextToken` minted by
 * /api/diya/turn or /api/voice/live/turn; scribe budget requires a signed
 * scribe context token. Everything else is charged to the strictest budget.
 */
const express = require('express');
const { logger } = require('@librechat/data-schemas');
const requireJwtAuth = require('~/server/middleware/requireJwtAuth');
const configMiddleware = require('~/server/middleware/config/app');
const { voiceLimiter, ttsLimiter } = require('~/server/middleware/limiters');
const {
  buildVoiceConfig,
  voiceClientConfig,
  voiceFeaturesFromFlags,
  resolveFlagMap,
  sessionTokenTtlSeconds,
  mintOrbContextToken,
  normalizeTier,
  isLikelyHallucination,
  normalizeVoiceLang,
  resolveVoiceLang,
  VOICE_PROTOCOL,
  transcribeWithBhashini,
  isBhashiniConfigured,
  verifyVoiceContextToken,
  signVoiceSessionToken,
  signVoiceContextToken,
  voiceQuotaRemaining,
  scribeQuotaRemaining,
  ttsQuotaRemaining,
} = require('@librechat/api');
const { cfRun, synthesize } = require('~/server/services/Voice/ttsLadder');
const { enforcer, configForRequest } = require('~/server/services/billing/entitlements');
const {
  getVoiceRuntime,
  userTier,
  chargeVoice,
  chargeScribe,
  chargeTts,
} = require('~/server/services/Voice/voiceUsage');

const router = express.Router();

// The global JSON parser stops at 3MB and base64 costs 4/3, so a 2MB clip is the
// most this route can actually receive. Keeping the check aligned means an
// oversized clip gets our JSON error instead of a body-parser 413.
const MAX_AUDIO_BYTES = 2 * 1024 * 1024;

const SCRIPT_LANG = [
  [/[\u0900-\u097F]/, 'hi'],
  [/[\u0980-\u09FF]/, 'bn'],
  [/[\u0A00-\u0A7F]/, 'pa'],
  [/[\u0A80-\u0AFF]/, 'gu'],
  [/[\u0B00-\u0B7F]/, 'or'],
  [/[\u0B80-\u0BFF]/, 'ta'],
  [/[\u0C00-\u0C7F]/, 'te'],
  [/[\u0C80-\u0CFF]/, 'kn'],
  [/[\u0D00-\u0D7F]/, 'ml'],
];

function isBhashiniReady() {
  return typeof isBhashiniConfigured === 'function' && isBhashiniConfigured(process.env);
}

/** Container hint for Bhashini ULCA audioFormat. */
function detectAudioFormat(bytes) {
  if (bytes.length >= 12 && bytes.subarray(0, 4).toString('ascii') === 'RIFF') {
    return 'wav';
  }
  if (bytes.length >= 4 && bytes.subarray(0, 4).toString('ascii') === 'OggS') {
    return 'ogg';
  }
  if (bytes.length >= 3 && bytes.subarray(0, 3).toString('ascii') === 'ID3') {
    return 'mp3';
  }
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x1a &&
    bytes[1] === 0x45 &&
    bytes[2] === 0xdf &&
    bytes[3] === 0xa3
  ) {
    return 'webm';
  }
  if (bytes.length >= 12 && bytes.subarray(4, 8).toString('ascii') === 'ftyp') {
    return 'm4a';
  }
  return 'wav';
}

/** Detects the language of a reply by its script; Latin text stays English. */
function detectLang(text, fallback = 'en') {
  for (const [pattern, lang] of SCRIPT_LANG) {
    if (pattern.test(text)) {
      return lang;
    }
  }
  return fallback;
}

/** Server-verified context token for the caller; null when absent/invalid. */
function voiceContextFor(req, purpose) {
  const verified = verifyVoiceContextToken(
    req.body?.voiceContextToken,
    process.env.JWT_SECRET,
    purpose,
  );
  if (!verified || verified.userId !== String(req.user?.id)) {
    return null;
  }
  return verified;
}

/** Voice config from either the app config shape or the raw config middleware shape. */
function voiceConfigFor(req) {
  return buildVoiceConfig(req?.config?.config?.voice ?? req?.config?.voice ?? null);
}

/** Resolve the closed feature flags (yaml levers + stored overrides) for voice. */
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

/** Server-signed orb context token for the caller (single TTL helper). */
function orbContextToken(userId) {
  return typeof mintOrbContextToken === 'function'
    ? mintOrbContextToken({ userId: String(userId), secret: process.env.JWT_SECRET })
    : undefined;
}

/**
 * Seconds left on the caller's tier today, through the shared usage store
 * and entitlement enforcer (same keys as the realtime gateway).
 */
async function voiceRemaining(userId, voiceConfig, req) {
  const config = voiceConfig ?? buildVoiceConfig(null);
  const tier = normalizeTier(await userTier(userId));
  return voiceQuotaRemaining({
    usage: getVoiceRuntime().usage,
    userId,
    tier,
    config,
    enforcer,
    billingConfig: configForRequest(req),
  });
}

async function scribeRemaining(userId, voiceConfig) {
  const config = voiceConfig ?? buildVoiceConfig(null);
  const tier = normalizeTier(await userTier(userId));
  return scribeQuotaRemaining({
    usage: getVoiceRuntime().usage,
    userId,
    tier,
    config,
  });
}

async function ttsRemaining(userId) {
  const tier = normalizeTier(await userTier(userId));
  return ttsQuotaRemaining({ usage: getVoiceRuntime().usage, userId, tier });
}

/** Speech in is billed to one of two independent daily budgets. */
async function chargeVoiceOrScribe(userId, seconds, isScribe) {
  if (isScribe) {
    await chargeScribe(userId, seconds);
    return;
  }
  await chargeVoice(userId, seconds);
}

/** Rough speech duration of an opus clip (~32kbps) and of spoken text. */
function audioSeconds(bytes) {
  return Math.min(bytes / 4000, 300);
}

router.get('/config', requireJwtAuth, configMiddleware, async (req, res) => {
  const fallback = voiceConfigFor(req);
  const features = await resolveVoiceFeatures(req);
  try {
    const config = voiceConfigFor(req);
    const remaining = await voiceRemaining(req.user.id, config, req);
    return res.json(voiceClientConfig(config, remaining, features));
  } catch {
    // Quota lookups fail open: a broken counter must not invent a full quota.
    return res.json(voiceClientConfig(fallback, null, features));
  }
});

/**
 * Short-lived voice session token. Clients offer `[token, 'baanzon.voice.v1']`
 * on the realtime WebSocket; the server echoes only the public protocol.
 * `{ purpose: 'scribe' }` also returns a signed context token for /stt.
 */
router.post('/session-token', requireJwtAuth, async (req, res) => {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    return res.status(503).json({ error: 'voice_unavailable' });
  }
  try {
    const userId = String(req.user.id);
    const voiceConfig = voiceConfigFor(req);
    // TTL covers a full maxSessionMs so a live session never expires mid-call;
    // password-version and per-tick revocation checks still close it early.
    const ttlSeconds = sessionTokenTtlSeconds(voiceConfig.maxSessionMs);
    const session = signVoiceSessionToken({
      userId,
      secret,
      ttlSeconds,
      ...(typeof req.user.passwordVersion === 'number' ? { pv: req.user.passwordVersion } : {}),
    });
    const body = {
      token: session.token,
      expiresIn: session.expiresIn,
      expiresAt: session.expiresAt,
      protocol: VOICE_PROTOCOL,
    };
    if (req.body?.purpose === 'scribe') {
      const context = signVoiceContextToken({
        userId,
        purpose: 'scribe',
        secret,
        ttlSeconds: 300,
      });
      body.contextToken = context.token;
      body.contextExpiresIn = context.expiresIn;
    }
    return res.json(body);
  } catch {
    return res.status(503).json({ error: 'voice_unavailable' });
  }
});

/** Speech in: base64 audio -> text (+ language when the engine reports it). */
router.post('/stt', requireJwtAuth, configMiddleware, voiceLimiter, async (req, res) => {
  const { audio, language: requestedLanguage } = req.body ?? {};
  const isScribe = Boolean(voiceContextFor(req, 'scribe'));
  if (typeof audio !== 'string' || audio.length === 0) {
    return res.status(400).json({ error: 'audio is required (base64)' });
  }
  // A user-pinned language is the reliable answer to Whisper's auto-detect,
  // which confuses Indic languages on short clips. Only languages the voice
  // stack speaks are accepted as a hint.
  const hint = normalizeVoiceLang(requestedLanguage);
  let bytes;
  try {
    bytes = Buffer.from(audio, 'base64');
  } catch {
    return res.status(400).json({ error: 'audio is not valid base64' });
  }
  if (bytes.length === 0 || bytes.length > MAX_AUDIO_BYTES) {
    return res.status(413).json({ error: 'audio size out of range' });
  }
  try {
    const voiceConfig = buildVoiceConfig(req?.config?.voice ?? null);
    const remaining = isScribe
      ? await scribeRemaining(req.user.id, voiceConfig)
      : await voiceRemaining(req.user.id, voiceConfig, req);
    if (remaining <= 0) {
      return res
        .status(429)
        .json({ error: isScribe ? 'scribe_quota_exhausted' : 'voice_quota_exhausted' });
    }
  } catch {
    // A broken counter must not block speech in; metering still applies.
  }
  const startedAt = Date.now();
  // Pinned Indic/Urdu clips prefer Bhashini ULCA when configured; Whisper's
  // auto-detect mislabels short Urdu/Tamil/Marathi clips.
  if (hint && isBhashiniReady() && typeof transcribeWithBhashini === 'function') {
    try {
      const bhashini = await transcribeWithBhashini({
        audio: bytes,
        language: hint,
        audioFormat: detectAudioFormat(bytes),
        env: process.env,
        timeoutMs: 30000,
      });
      if (bhashini.ok) {
        const text = bhashini.text.trim();
        if (!text || isLikelyHallucination(text)) {
          return res.status(422).json({ error: 'no speech detected' });
        }
        const language = resolveVoiceLang(bhashini.language ?? hint, text) ?? hint;
        await chargeVoiceOrScribe(req.user.id, audioSeconds(bytes.length), isScribe);
        const voiceContextToken = isScribe ? undefined : orbContextToken(req.user.id);
        logger.debug(
          `[voice] stt ok lang=${language} engine=bhashini bytes=${bytes.length} ms=${
            Date.now() - startedAt
          }`,
        );
        return res.json({
          text,
          language,
          ...(voiceContextToken ? { voiceContextToken } : {}),
        });
      }
      logger.warn(`[voice] bhashini stt unavailable: ${bhashini.message}`);
    } catch (error) {
      logger.warn(`[voice] bhashini stt failed: ${error.message}`);
    }
  }
  try {
    // Whisper takes the container bytes as base64 and detects the format itself;
    // an array of ints is only for raw PCM and is rejected for compressed audio.
    const response = await cfRun('@cf/openai/whisper-large-v3-turbo', {
      audio,
      ...(hint ? { language: hint } : {}),
    });
    const data = await response.json();
    const text = typeof data?.result?.text === 'string' ? data.result.text.trim() : '';
    if (!text) {
      return res.status(422).json({ error: 'no speech detected' });
    }
    // Whisper emits canned phrases for silence and noise ("Продолжение
    // следует..." and friends). They used to become real user messages and
    // Russian replies, so they are dropped as if nothing was said.
    if (isLikelyHallucination(text)) {
      logger.warn('[voice] stt dropped a known Whisper hallucination');
      return res.status(422).json({ error: 'no speech detected' });
    }
    const reported = data?.result?.transcription_info?.language ?? data?.result?.language;
    // Never hand the client a language the voice stack cannot speak: a wrong
    // code made the reply come back in that language and the TTS fall back to
    // an English voice reading it.
    const language = resolveVoiceLang(reported, text);
    if (language == null) {
      logger.warn(`[voice] stt dropped an unsupported language: ${String(reported).slice(0, 12)}`);
      return res.status(422).json({ error: 'unsupported language' });
    }
    await chargeVoiceOrScribe(req.user.id, audioSeconds(bytes.length), isScribe);
    const voiceContextToken = isScribe ? undefined : orbContextToken(req.user.id);
    logger.debug(
      `[voice] stt ok lang=${language} reported=${reported || '?'} bytes=${bytes.length} ms=${
        Date.now() - startedAt
      }`,
    );
    return res.json({
      text,
      language,
      ...(voiceContextToken ? { voiceContextToken } : {}),
    });
  } catch (error) {
    logger.warn(`[voice] stt failed: ${error.message}`);
    return res.status(502).json({ error: 'transcription failed' });
  }
});

/**
 * Dedicated Urdu speech-in route. Whisper auto-detect mislabels short Urdu
 * clips; this route uses Bhashini ULCA pinned to `ur` and fails closed with
 * 503 `unconfigured` when Bhashini credentials are absent.
 */
router.post('/stt/urdu', requireJwtAuth, configMiddleware, voiceLimiter, async (req, res) => {
  const { audio } = req.body ?? {};
  const isScribe = Boolean(voiceContextFor(req, 'scribe'));
  if (typeof audio !== 'string' || audio.length === 0) {
    return res.status(400).json({ error: 'audio is required (base64)' });
  }
  if (!isBhashiniReady() || typeof transcribeWithBhashini !== 'function') {
    return res.status(503).json({
      error: 'Urdu speech recognition is not configured on this server',
      code: 'unconfigured',
    });
  }
  let bytes;
  try {
    bytes = Buffer.from(audio, 'base64');
  } catch {
    return res.status(400).json({ error: 'audio is not valid base64' });
  }
  if (bytes.length === 0 || bytes.length > MAX_AUDIO_BYTES) {
    return res.status(413).json({ error: 'audio size out of range' });
  }
  try {
    const voiceConfig = buildVoiceConfig(req?.config?.voice ?? null);
    const remaining = isScribe
      ? await scribeRemaining(req.user.id, voiceConfig)
      : await voiceRemaining(req.user.id, voiceConfig, req);
    if (remaining <= 0) {
      return res
        .status(429)
        .json({ error: isScribe ? 'scribe_quota_exhausted' : 'voice_quota_exhausted' });
    }
  } catch {
    // A broken counter must not block speech in; metering still applies.
  }
  const startedAt = Date.now();
  try {
    const result = await transcribeWithBhashini({
      audio: bytes,
      language: 'ur',
      audioFormat: detectAudioFormat(bytes),
      env: process.env,
      timeoutMs: 30000,
    });
    if (!result.ok) {
      if (result.code === 'unconfigured') {
        return res.status(503).json({ error: result.message, code: 'unconfigured' });
      }
      logger.warn(`[voice] urdu stt failed: ${result.message}`);
      return res.status(502).json({ error: 'transcription failed', code: 'provider_failed' });
    }
    const text = result.text.trim();
    if (!text || isLikelyHallucination(text)) {
      return res.status(422).json({ error: 'no speech detected' });
    }
    const language = resolveVoiceLang('ur', text) ?? 'ur';
    await chargeVoiceOrScribe(req.user.id, audioSeconds(bytes.length), isScribe);
    const voiceContextToken = isScribe ? undefined : orbContextToken(req.user.id);
    logger.debug(
      `[voice] urdu stt ok lang=${language} bytes=${bytes.length} ms=${Date.now() - startedAt}`,
    );
    return res.json({
      text,
      language,
      ...(voiceContextToken ? { voiceContextToken } : {}),
    });
  } catch (error) {
    logger.warn(`[voice] urdu stt failed: ${error.message}`);
    return res.status(502).json({ error: 'transcription failed', code: 'provider_failed' });
  }
});

/** Speech out: text -> audio (one fixed female voice per language). */
router.post('/tts', requireJwtAuth, ttsLimiter, async (req, res) => {
  const text = String(req.body?.text || '')
    .slice(0, 1200)
    .trim();
  /**
   * The orb's own replies are part of its voice turn, not read-aloud. Only a
   * server-signed orb context token proves that; a body `purpose` is ignored.
   */
  const isOrb = Boolean(voiceContextFor(req, 'orb'));
  if (!text) {
    return res.status(400).json({ error: 'text is required' });
  }
  // The reply text is the final authority on what voice to use: a Tamil reply
  // in an English session must not be read by the English voice, and text in a
  // script we cannot voice is refused rather than spoken as gibberish.
  const lang = resolveVoiceLang(req.body?.lang, text);
  if (lang == null) {
    logger.warn(
      `[voice] tts refused an unsupported language: ${String(req.body?.lang).slice(0, 12)}`,
    );
    return res.status(422).json({ error: 'unsupported language' });
  }
  try {
    if (!isOrb) {
      const remaining = await ttsRemaining(req.user.id);
      if (remaining <= 0) {
        return res.status(429).json({ error: 'read_aloud_limit' });
      }
    }
  } catch {
    // Fail open on a counter read error; the reply still gets spoken.
  }
  const controller = new AbortController();
  res.on('close', () => controller.abort());
  try {
    const audio = await synthesize(text, lang, process.env, {
      signal: controller.signal,
      timeoutMs: 30000,
    });
    if (!isOrb) {
      await chargeTts(req.user.id, text.length);
    }
    res.setHeader('Content-Type', audio.mime);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Voice-Engine', audio.engine);
    return res.send(audio.buffer);
  } catch (error) {
    logger.warn(`[voice] tts failed for ${lang}: ${error.message} ${error.details || ''}`);
    if (error?.code === 'unconfigured') {
      return res.status(503).json({
        error: error.message || 'speech synthesis is not configured',
        code: 'unconfigured',
        lang,
      });
    }
    return res.status(502).json({ error: 'speech synthesis failed', lang });
  }
});

module.exports = router;
module.exports.detectLang = detectLang;
module.exports.detectAudioFormat = detectAudioFormat;
