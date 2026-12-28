/**
 * Speech-out provider ladder shared by the read-aloud route and the realtime
 * voice gateway: en -> aura-1, es -> aura-2-es, Indic/other -> Bhashini ULCA
 * when configured, then the local Kokoro/MMS sidecar. One ladder means a
 * language sounds the same whether it is read aloud or spoken in a live voice
 * turn, and no device voice is used.
 *
 * When no provider is configured the error carries `code = 'unconfigured'` so
 * routes can answer 503 instead of a generic 502.
 */
const { logger } = require('@librechat/data-schemas');
const api = require('@librechat/api');

const SIDECAR_URL = process.env.VOICE_TTS_URL || 'http://127.0.0.1:8471';

const synthesizeWithBhashini =
  typeof api.synthesizeWithBhashini === 'function' ? api.synthesizeWithBhashini : null;

function isBhashiniConfigured(env = process.env) {
  if (typeof api.isBhashiniConfigured === 'function') {
    return api.isBhashiniConfigured(env);
  }
  return Boolean(env.BHASHINI_USER_ID && env.BHASHINI_ULCA_API_KEY && env.BHASHINI_PIPELINE_ID);
}

function getConfiguredTtsProviders(env = process.env) {
  const providers = [];
  if (env.CF_ACCOUNT_ID && env.CF_API_TOKEN) {
    providers.push('cloudflare');
  }
  if (isBhashiniConfigured(env)) {
    providers.push('bhashini');
  }
  if (env.VOICE_TTS_URL) {
    providers.push('sidecar');
  }
  return providers;
}

async function cfRun(model, body, env = process.env) {
  const account = env.CF_ACCOUNT_ID;
  const token = env.CF_API_TOKEN;
  if (!account || !token) {
    throw new Error('Cloudflare is not configured');
  }
  const response = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${model}`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
  );
  if (!response.ok) {
    throw new Error(`CF ${model} ${response.status}`);
  }
  return response;
}

async function sidecarTts(text, lang, env = process.env) {
  const sidecarUrl = env.VOICE_TTS_URL || SIDECAR_URL;
  const response = await fetch(`${sidecarUrl}/tts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, lang }),
    // Cold MMS loads pull weights from the HF cache; give the first call room.
    signal: AbortSignal.timeout(60000),
  });
  if (!response.ok) {
    throw new Error(`sidecar ${response.status}`);
  }
  return { buffer: Buffer.from(await response.arrayBuffer()), mime: 'audio/wav' };
}

/** Ordered providers per language: best human voice first, configured fallbacks after. */
async function synthesize(text, lang, env = process.env) {
  const errors = [];
  const attempts = [];
  const cfConfigured = Boolean(env.CF_ACCOUNT_ID && env.CF_API_TOKEN);
  if (lang === 'en' && cfConfigured) {
    attempts.push([
      'aura-1',
      async () => {
        const response = await cfRun('@cf/deepgram/aura-1', { text }, env);
        return { buffer: Buffer.from(await response.arrayBuffer()), mime: 'audio/mpeg' };
      },
    ]);
  }
  if (lang === 'es' && cfConfigured) {
    attempts.push([
      'aura-2-es',
      async () => {
        const response = await cfRun('@cf/deepgram/aura-2-es', { text }, env);
        return { buffer: Buffer.from(await response.arrayBuffer()), mime: 'audio/mpeg' };
      },
    ]);
  }
  if (synthesizeWithBhashini && isBhashiniConfigured(env)) {
    attempts.push([
      'bhashini',
      async () => {
        const result = await synthesizeWithBhashini({ text, language: lang, env });
        if (!result.ok) {
          const error = new Error(result.message);
          error.code = result.code;
          throw error;
        }
        return { buffer: result.buffer, mime: result.mime };
      },
    ]);
  }
  attempts.push([`sidecar:${lang}`, () => sidecarTts(text, lang, env)]);

  for (const [name, attempt] of attempts) {
    try {
      const audio = await attempt();
      if (audio.buffer.length > 0) {
        logger.debug(`[voice] tts ok lang=${lang} engine=${name} bytes=${audio.buffer.length}`);
        return { ...audio, engine: name };
      }
    } catch (error) {
      errors.push(`${name}: ${error.message}`);
      logger.warn(`[voice] tts ${name} failed: ${error.message}`);
    }
  }

  // Last resort is gone on purpose: an English voice reading Tamil, Marathi or
  // Cyrillic text is not "something rather than silence", it is the wrong
  // language, which is exactly what users reported. A failure is surfaced.
  const configured = getConfiguredTtsProviders(env);
  if (configured.length === 0) {
    const error = new Error('No TTS provider is configured on this server');
    error.code = 'unconfigured';
    error.details = errors.join('; ');
    throw error;
  }
  const error = new Error('no TTS provider could synthesize this language');
  error.code = 'provider_failed';
  error.details = errors.join('; ');
  throw error;
}

module.exports = {
  cfRun,
  sidecarTts,
  synthesize,
  getConfiguredTtsProviders,
  isBhashiniConfigured,
};
