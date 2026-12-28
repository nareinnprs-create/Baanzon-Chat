/**
 * Voice Mode config endpoint + Diya audio endpoints.
 *
 * `GET  /config` - client-facing Voice Mode payload: generic voice labels,
 *                  default mode, and the user's remaining voice seconds today.
 *                  Provider and model identities never leave the server.
 * `POST /stt`    - speech in: Whisper large-v3-turbo on Workers AI (auto
 *                  language detection), base64 audio in, text out.
 * `POST /tts`    - speech out: one fixed female voice per language, served as
 *                  audio. en -> aura-1 (CF), es -> aura-2-es (CF), everything
 *                  else -> the local Kokoro/MMS sidecar. Device voices are
 *                  never involved, so browser locale/settings cannot change
 *                  what users hear.
 */
const express = require('express');
const mongoose = require('mongoose');
const { logger } = require('@librechat/data-schemas');
const requireJwtAuth = require('~/server/middleware/requireJwtAuth');
const configMiddleware = require('~/server/middleware/config/app');
const { voiceLimiter, ttsLimiter } = require('~/server/middleware/limiters');
const {
  buildVoiceConfig,
  voiceClientConfig,
  remainingSeconds,
  normalizeTier,
  isLikelyHallucination,
  normalizeVoiceLang,
  resolveVoiceLang,
  VOICE_TIER_MINUTES,
  transcribeWithBhashini,
  isBhashiniConfigured,
} = require('@librechat/api');
const { cfRun, synthesize } = require('~/server/services/Voice/ttsLadder');
const { enforcer, configForRequest } = require('~/server/services/billing/entitlements');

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

async function userTier(userId) {
  const user = await mongoose.connection.db
    .collection('users')
    .findOne(
      { _id: new mongoose.Types.ObjectId(String(userId)) },
      { projection: { subscriptionTier: 1 } },
    );
  return String(user?.subscriptionTier || 'free').toLowerCase();
}

/** The same Asia/Kolkata day bucket the WebSocket gateway meters against. */
function voiceDay() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

function voiceCounters() {
  return mongoose.connection.db.collection('usage_counters');
}

/**
 * Seconds left on the caller's tier today.
 *
 * The orb used to be unmetered: `addSeconds` existed only in the WebSocket
 * gateway, which the orb never touches, so `/config` reported a number that
 * never moved. Both audio routes charge here now.
 */
async function voiceRemaining(userId, voiceConfig, req) {
  const config = voiceConfig ?? buildVoiceConfig(null);
  const tier = normalizeTier(await userTier(userId));
  const counter = await voiceCounters().findOne({ key: `voice:${userId}:${voiceDay()}` });
  const fallbackSeconds = Math.round((config.tierMinutes?.[tier] ?? VOICE_TIER_MINUTES[tier]) * 60);
  const usage = await enforcer.check({
    userId,
    plan: tier,
    resource: 'voice',
    window: 'day',
    config: configForRequest(req),
    fallbackLimit: fallbackSeconds,
    fallbackUsed: counter?.count || 0,
  });
  return usage.allowed ? usage.remaining : 0;
}

/**
 * Dictation is speech-in only - no model call, no synthesis - so it must not
 * spend the orb's minutes. It gets its own daily budget, scaled off the same
 * per-tier minutes so a plan change moves both together.
 */
const SCRIBE_TIER_MULTIPLE = 3;

function scribeCapSeconds(tier, tierMinutes) {
  const minutes = (tierMinutes?.[tier] ?? VOICE_TIER_MINUTES[tier] ?? 10) * SCRIBE_TIER_MULTIPLE;
  return Math.round(minutes * 60);
}

async function scribeRemaining(userId, voiceConfig) {
  const config = voiceConfig ?? buildVoiceConfig(null);
  const tier = normalizeTier(await userTier(userId));
  const counter = await voiceCounters().findOne({ key: `stt:${userId}:${voiceDay()}` });
  return Math.max(0, scribeCapSeconds(tier, config.tierMinutes) - (counter?.count || 0));
}

function chargeScribe(userId, seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return;
  }
  voiceCounters()
    .updateOne(
      { key: `stt:${userId}:${voiceDay()}` },
      {
        $setOnInsert: { userId, date: voiceDay(), kind: 'stt' },
        $inc: { count: Math.round(seconds) },
      },
      { upsert: true },
    )
    .catch((error) => logger.warn(`[voice] scribe metering write failed: ${error.message}`));
}

/** Wall-clock-ish charge; a failure must never break the reply. */
function chargeVoice(userId, seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return;
  }
  const rounded = Math.round(seconds);
  voiceCounters()
    .updateOne(
      { key: `voice:${userId}:${voiceDay()}` },
      {
        $setOnInsert: { userId, date: voiceDay(), kind: 'voice' },
        $inc: { count: rounded },
      },
      { upsert: true },
    )
    .catch((error) => logger.warn(`[voice] metering write failed: ${error.message}`));
  enforcer.record({
    userId,
    resource: 'voice',
    value: rounded,
    unit: 'seconds',
    metadata: { kind: 'voice' },
  });
}

/** Speech in is billed to one of two independent daily budgets. */
function chargeVoiceOrScribe(userId, seconds, isScribe) {
  if (isScribe) {
    chargeScribe(userId, seconds);
    return;
  }
  chargeVoice(userId, seconds);
}

/** Rough speech duration of an opus clip (~32kbps) and of spoken text. */
function audioSeconds(bytes) {
  return Math.min(bytes / 4000, 300);
}
/**
 * Read-aloud is a cheap TTS call, not a voice turn: it gets its own daily
 * character budget so reading a long reply cannot drain the orb's minutes.
 */
const TTS_DAILY_CHARS = { free: 20000, lite: 50000, pro: 150000, enterprise: 300000 };

async function ttsRemaining(userId) {
  const tier = normalizeTier(await userTier(userId));
  const cap = TTS_DAILY_CHARS[tier] ?? TTS_DAILY_CHARS.free;
  const counter = await voiceCounters().findOne({ key: `tts:${userId}:${voiceDay()}` });
  return Math.max(0, cap - (counter?.count || 0));
}

function chargeTts(userId, chars) {
  if (!Number.isFinite(chars) || chars <= 0) {
    return;
  }
  voiceCounters()
    .updateOne(
      { key: `tts:${userId}:${voiceDay()}` },
      {
        $setOnInsert: { userId, date: voiceDay(), kind: 'tts' },
        $inc: { count: Math.round(chars) },
      },
      { upsert: true },
    )
    .catch(() => {});
}

router.get('/config', requireJwtAuth, configMiddleware, async (req, res) => {
  try {
    const config = buildVoiceConfig(req?.config?.voice ?? null);
    const remaining = await voiceRemaining(req.user.id, config, req);
    return res.json(voiceClientConfig(config, remaining));
  } catch {
    // Quota lookups fail open: a broken counter must not break voice setup.
    const fallback = buildVoiceConfig(req?.config?.voice ?? null);
    return res.json(voiceClientConfig(fallback, remainingSeconds('free', 0, fallback.tierMinutes)));
  }
});

/** Speech in: base64 audio -> text (+ language when the engine reports it). */
router.post('/stt', requireJwtAuth, configMiddleware, voiceLimiter, async (req, res) => {
  const { audio, language: requestedLanguage, purpose } = req.body ?? {};
  const isScribe = purpose === 'scribe';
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
      });
      if (bhashini.ok) {
        const text = bhashini.text.trim();
        if (!text || isLikelyHallucination(text)) {
          return res.status(422).json({ error: 'no speech detected' });
        }
        const language = resolveVoiceLang(bhashini.language ?? hint, text) ?? hint;
        chargeVoiceOrScribe(req.user.id, audioSeconds(bytes.length), isScribe);
        logger.debug(
          `[voice] stt ok lang=${language} engine=bhashini bytes=${bytes.length} ms=${
            Date.now() - startedAt
          }`,
        );
        return res.json({ text, language });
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
    chargeVoiceOrScribe(req.user.id, audioSeconds(bytes.length), isScribe);
    logger.debug(
      `[voice] stt ok lang=${language} reported=${reported || '?'} bytes=${bytes.length} ms=${
        Date.now() - startedAt
      }`,
    );
    return res.json({ text, language });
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
  const { audio, purpose } = req.body ?? {};
  const isScribe = purpose === 'scribe';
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
    chargeVoiceOrScribe(req.user.id, audioSeconds(bytes.length), isScribe);
    logger.debug(
      `[voice] urdu stt ok lang=${language} bytes=${bytes.length} ms=${Date.now() - startedAt}`,
    );
    return res.json({ text, language });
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
  /** The orb's own replies are part of its voice turn, not read-aloud. */
  const isOrb = req.body?.purpose === 'orb';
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
  try {
    const audio = await synthesize(text, lang);
    if (!isOrb) {
      chargeTts(req.user.id, text.length);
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
