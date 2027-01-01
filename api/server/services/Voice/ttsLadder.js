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
const CF_TIMEOUT_MS = 30000;
const SIDECAR_TIMEOUT_MS = 60000;

const synthesizeWithBhashini =
  typeof api.synthesizeWithBhashini === 'function' ? api.synthesizeWithBhashini : null;

function isBhashiniConfigured(env = process.env) {
  if (typeof api.isBhashiniConfigured === 'function') {
    return api.isBhashiniConfigured(env);
  }
  return Boolean(env.BHASHINI_USER_ID && env.BHASHINI_ULCA_API_KEY && env.BHASHINI_PIPELINE_ID);
}

/** The local TTS sidecar is on by default at 127.0.0.1:8471 unless explicitly disabled. */
function isSidecarConfigured(env = process.env) {
  return String(env.VOICE_TTS_DISABLED ?? '').toLowerCase() !== 'true';
}

function getConfiguredTtsProviders(env = process.env) {
  const providers = [];
  if (env.CF_ACCOUNT_ID && env.CF_API_TOKEN) {
    providers.push('cloudflare');
  }
  if (isBhashiniConfigured(env)) {
    providers.push('bhashini');
  }
  if (isSidecarConfigured(env)) {
    providers.push('sidecar');
  }
  return providers;
}

/** Links a parent AbortSignal with a per-request timeout. */
function linkSignal(timeoutMs, parent) {
  const controller = new AbortController();
  let timedOut = false;
  let timer = null;
  const onAbort = () => controller.abort();
  if (parent?.aborted) {
    controller.abort();
  } else {
    parent?.addEventListener('abort', onAbort, { once: true });
  }
  if (timeoutMs != null && timeoutMs > 0 && !controller.signal.aborted) {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    timer.unref?.();
  }
  return {
    signal: controller.signal,
    timedOut: () => timedOut,
    cleanup: () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      parent?.removeEventListener('abort', onAbort);
    },
  };
}

function livenessError(err, link, timeoutMs, label, parent, fallbackCode) {
  let message = (err && err.message) || `${label} failed`;
  let code = fallbackCode;
  if (link.timedOut()) {
    message = `${label} timed out after ${timeoutMs}ms`;
    code = 'timeout';
  } else if (parent?.aborted) {
    message = `${label} aborted`;
    code = 'aborted';
  }
  const error = new Error(message);
  error.code = code;
  if (err && err.status) {
    error.status = err.status;
  }
  return error;
}

async function cfRun(model, body, env = process.env, opts = {}) {
  const account = env.CF_ACCOUNT_ID;
  const token = env.CF_API_TOKEN;
  if (!account || !token) {
    const error = new Error('Cloudflare is not configured');
    error.code = 'unconfigured';
    throw error;
  }
  const timeoutMs = opts.timeoutMs ?? CF_TIMEOUT_MS;
  const link = linkSignal(timeoutMs, opts.signal);
  try {
    const response = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${model}`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: link.signal,
      },
    );
    if (!response.ok) {
      const error = new Error(`CF ${model} ${response.status}`);
      error.code = 'http';
      error.status = response.status;
      throw error;
    }
    return response;
  } catch (err) {
    if (err && err.code) {
      throw err;
    }
    throw livenessError(err, link, timeoutMs, `CF ${model}`, opts.signal, 'network');
  } finally {
    link.cleanup();
  }
}

async function sidecarTts(text, lang, env = process.env, opts = {}) {
  const sidecarUrl = env.VOICE_TTS_URL || SIDECAR_URL;
  const timeoutMs = opts.timeoutMs ?? SIDECAR_TIMEOUT_MS;
  const link = linkSignal(timeoutMs, opts.signal);
  try {
    const response = await fetch(`${sidecarUrl}/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, lang }),
      // Cold MMS loads pull weights from the HF cache; give the first call room.
      signal: link.signal,
    });
    if (!response.ok) {
      const error = new Error(`sidecar ${response.status}`);
      error.code = 'http';
      error.status = response.status;
      throw error;
    }
    return { buffer: Buffer.from(await response.arrayBuffer()), mime: 'audio/wav' };
  } catch (err) {
    if (err && err.code) {
      throw err;
    }
    throw livenessError(err, link, timeoutMs, 'sidecar', opts.signal, 'network');
  } finally {
    link.cleanup();
  }
}

/** Ordered providers per language: best human voice first, configured fallbacks after. */
async function synthesize(text, lang, env = process.env, opts = {}) {
  const errors = [];
  const attempts = [];
  const cfConfigured = Boolean(env.CF_ACCOUNT_ID && env.CF_API_TOKEN);
  const attemptOpts = { timeoutMs: opts.timeoutMs, signal: opts.signal };
  if (lang === 'en' && cfConfigured) {
    attempts.push([
      'aura-1',
      async () => {
        const response = await cfRun('@cf/deepgram/aura-1', { text }, env, attemptOpts);
        return { buffer: Buffer.from(await response.arrayBuffer()), mime: 'audio/mpeg' };
      },
    ]);
  }
  if (lang === 'es' && cfConfigured) {
    attempts.push([
      'aura-2-es',
      async () => {
        const response = await cfRun('@cf/deepgram/aura-2-es', { text }, env, attemptOpts);
        return { buffer: Buffer.from(await response.arrayBuffer()), mime: 'audio/mpeg' };
      },
    ]);
  }
  if (synthesizeWithBhashini && isBhashiniConfigured(env)) {
    attempts.push([
      'bhashini',
      async () => {
        const result = await synthesizeWithBhashini({
          text,
          language: lang,
          env,
          timeoutMs: opts.timeoutMs,
          signal: opts.signal,
        });
        if (!result.ok) {
          const error = new Error(result.message);
          error.code = result.code;
          throw error;
        }
        return { buffer: result.buffer, mime: result.mime };
      },
    ]);
  }
  if (isSidecarConfigured(env)) {
    attempts.push([
      `sidecar:${lang}`,
      () =>
        sidecarTts(
          text,
          lang,
          env,
          opts.timeoutMs != null
            ? { timeoutMs: opts.timeoutMs, signal: opts.signal }
            : { signal: opts.signal },
        ),
    ]);
  }

  for (const [name, attempt] of attempts) {
    if (opts.signal?.aborted) {
      const error = new Error('TTS synthesis aborted');
      error.code = 'aborted';
      error.details = errors.join('; ');
      throw error;
    }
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

/**
 * Synthesizes queued sentences with bounded concurrency and emits audio in
 * push order. cancel() drops queued and in-flight results for barge-in.
 */
function createOrderedTtsQueue({
  synthesize: synthesizeOne,
  concurrency = 2,
  timeoutMs,
  signal,
  onAudio,
  onError,
}) {
  const max = Math.max(1, Math.floor(concurrency) || 1);
  let cancelled = false;
  let nextSeq = 0;
  let emitSeq = 0;
  let active = 0;
  const queued = new Map();
  const done = new Map();
  let idleWaiters = [];

  const checkIdle = () => {
    if (idleWaiters.length === 0) {
      return;
    }
    if (cancelled || (active === 0 && queued.size === 0 && done.size === 0)) {
      const waiters = idleWaiters;
      idleWaiters = [];
      for (const resolve of waiters) {
        resolve();
      }
    }
  };

  const emitReady = () => {
    if (cancelled) {
      checkIdle();
      return;
    }
    while (done.has(emitSeq)) {
      const item = done.get(emitSeq);
      done.delete(emitSeq);
      emitSeq += 1;
      if (item.ok) {
        try {
          onAudio(item.audio, item.seq);
        } catch (err) {
          if (onError) {
            onError(err, item.seq);
          }
        }
      } else if (onError) {
        onError(item.error, item.seq);
      }
    }
    checkIdle();
  };

  const pump = () => {
    while (!cancelled && active < max && queued.size > 0) {
      const seq = queued.keys().next().value;
      const task = queued.get(seq);
      queued.delete(seq);
      active += 1;
      let taskPromise;
      try {
        taskPromise = Promise.resolve(synthesizeOne(task.text, task.lang, { timeoutMs, signal }));
      } catch (error) {
        taskPromise = Promise.reject(error);
      }
      taskPromise
        .then(
          (audio) => {
            if (!cancelled) {
              done.set(seq, { ok: true, audio, seq });
            }
          },
          (error) => {
            if (!cancelled) {
              done.set(seq, { ok: false, error, seq });
            }
          },
        )
        .finally(() => {
          active -= 1;
          emitReady();
          pump();
        });
    }
    emitReady();
  };

  return {
    push(text, lang) {
      if (cancelled || !text) {
        return;
      }
      const seq = nextSeq;
      nextSeq += 1;
      queued.set(seq, { text, lang });
      pump();
    },
    flush() {
      return new Promise((resolve) => {
        idleWaiters.push(resolve);
        checkIdle();
      });
    },
    cancel() {
      cancelled = true;
      queued.clear();
      done.clear();
      checkIdle();
    },
  };
}

module.exports = {
  cfRun,
  sidecarTts,
  synthesize,
  getConfiguredTtsProviders,
  isSidecarConfigured,
  isBhashiniConfigured,
  createOrderedTtsQueue,
};
