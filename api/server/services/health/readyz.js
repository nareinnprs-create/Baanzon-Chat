const { isEnabled } = require('@librechat/api');

const DEFAULT_TIMEOUT_MS = 1500;

function withTimeout(promise, timeoutMs) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('timeout')), timeoutMs);
    timer.unref?.();
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function checkMongo(mongoose, timeoutMs) {
  try {
    await withTimeout(mongoose.connection.db.admin().command({ ping: 1 }), timeoutMs);
    return 'ok';
  } catch {
    return 'down';
  }
}

async function checkMeili(fetchImpl, timeoutMs) {
  const host = process.env.MEILI_HOST;
  if (!host) {
    return 'disabled';
  }
  try {
    const res = await withTimeout(
      fetchImpl(`${host.replace(/\/$/, '')}/health`, {
        method: 'GET',
        headers: process.env.MEILI_MASTER_KEY
          ? { Authorization: `Bearer ${process.env.MEILI_MASTER_KEY}` }
          : undefined,
      }),
      timeoutMs,
    );
    return res.ok ? 'ok' : 'down';
  } catch {
    return 'down';
  }
}

async function checkRedis(api, timeoutMs) {
  if (!isEnabled(process.env.USE_REDIS)) {
    return 'disabled';
  }
  const client = api?.ioredisClient;
  if (!client) {
    return 'down';
  }
  try {
    const pong = await withTimeout(client.ping(), timeoutMs);
    return pong === 'PONG' ? 'ok' : 'down';
  } catch {
    return 'down';
  }
}

async function checkLlm(fetchImpl, timeoutMs) {
  const baseUrl = process.env.READYZ_LLM_PROBE_URL || process.env.OPRAIZ_BASEURL;
  if (!baseUrl) {
    return 'disabled';
  }
  const apiKey = process.env.OPRAIZ_API_KEY;
  try {
    const res = await withTimeout(
      fetchImpl(`${baseUrl.replace(/\/$/, '')}/models`, {
        method: 'GET',
        headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : undefined,
      }),
      timeoutMs,
    );
    // Any non-5xx response proves the gateway is reachable and serving HTTP.
    return res.status < 500 ? 'ok' : 'down';
  } catch {
    return 'down';
  }
}

/**
 * Deeper readiness check (E-05/P2-01). MongoDB is always critical. Redis is
 * also critical when USE_REDIS is enabled (shared sessions/rate limits/SSE
 * state require it); either critical dependency being down returns HTTP 503.
 * Meilisearch and the LLM gateway are optional and reported as
 * `ok`/`down`/`disabled`; when only an optional dependency is down the body
 * status becomes `degraded` while the HTTP status stays 200 so Cloudflare
 * health monitors keep the slot in rotation.
 */
async function collectReadinessChecks({
  mongoose,
  fetchImpl = fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  api,
  skipOptional = false,
} = {}) {
  if (!mongoose) {
    throw new Error('collectReadinessChecks: mongoose is required');
  }
  const apiModule = api ?? require('@librechat/api');
  const checks = { server: 'ok', mongodb: await checkMongo(mongoose, timeoutMs) };
  if (!skipOptional) {
    const [meilisearch, redis, llm] = await Promise.all([
      checkMeili(fetchImpl, timeoutMs),
      checkRedis(apiModule, timeoutMs),
      checkLlm(fetchImpl, timeoutMs),
    ]);
    checks.meilisearch = meilisearch;
    checks.redis = redis;
    checks.llm = llm;
  }
  const redisCritical = isEnabled(process.env.USE_REDIS) && checks.redis === 'down';
  const critical = checks.mongodb === 'ok' && !redisCritical;
  const optionalDegraded = !skipOptional
    ? ['meilisearch', 'redis', 'llm'].filter((key) => checks[key] === 'down')
    : [];
  const status = critical && optionalDegraded.length === 0 ? 'ok' : 'degraded';
  return {
    httpStatus: critical ? 200 : 503,
    body: {
      status,
      checks,
      ...(optionalDegraded.length > 0 ? { degraded: optionalDegraded } : {}),
    },
  };
}

module.exports = { collectReadinessChecks, DEFAULT_TIMEOUT_MS };
