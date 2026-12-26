#!/usr/bin/env node
/**
 * Lightweight load/soak smoke for Baanzon Chat.
 *
 * Safe by default: it only targets localhost and never sends chat-first
 * execute requests unless a bearer token is supplied. Use against a staging
 * or preview deployment explicitly with --allow-remote.
 *
 * Usage:
 *   node scripts/load-smoke.mjs
 *   node scripts/load-smoke.mjs --url http://127.0.0.1:3080 --concurrency 8 --requests 200
 *   node scripts/load-smoke.mjs --url https://preview.example --allow-remote --duration 60
 *   LOAD_TOKEN=... node scripts/load-smoke.mjs --execute --command study --prompt photosynthesis
 *
 * Options:
 *   --url <base>          Base URL (default http://127.0.0.1:3080)
 *   --path <path>         Health path for non-execute requests (default /livez)
 *   --concurrency <n>     Parallel workers (default 4)
 *   --requests <n>        Total health requests (default 20; ignored with --duration)
 *   --duration <seconds>  Soak duration; workers loop until time is up
 *   --execute             Also POST /api/chat-first/execute (requires --token/LOAD_TOKEN)
 *   --command <cmd>       Slash command for execute (default study)
 *   --prompt <text>       Prompt for execute (default photosynthesis)
 *   --token <jwt>         Bearer token for execute (or LOAD_TOKEN env)
 *   --timeout-ms <ms>     Per-request timeout (default 10000)
 *   --allow-remote        Permit non-localhost targets
 *   --help                Show this help
 */
import { performance } from 'node:perf_hooks';

const args = process.argv.slice(2);

function usage() {
  const text = `Lightweight load/soak smoke for Baanzon Chat.

Safe defaults: localhost only, health endpoint only, no chat-first execute
unless --execute and a bearer token are supplied.

Options:
  --url <base>          Base URL (default http://127.0.0.1:3080)
  --path <path>         Health path (default /livez)
  --concurrency <n>     Parallel workers (default 4)
  --requests <n>        Total health requests (default 20; ignored with --duration)
  --duration <seconds>  Soak duration in seconds; workers loop until time is up
  --execute             Also POST /api/chat-first/execute (requires --token/LOAD_TOKEN)
  --command <cmd>       Slash command for execute (default study)
  --prompt <text>       Prompt for execute (default photosynthesis)
  --token <jwt>         Bearer token for execute (or LOAD_TOKEN env)
  --timeout-ms <ms>     Per-request timeout (default 10000)
  --allow-remote        Permit non-localhost targets
  --help                Show this help
`;
  console.log(text);
}

function readOption(name, fallback) {
  const index = args.indexOf(name);
  if (index === -1) return fallback;
  const value = args[index + 1];
  if (value === undefined || value.startsWith('--')) {
    throw new Error(`${name} requires a value`);
  }
  return value;
}

function hasFlag(name) {
  return args.includes(name);
}

function positiveInt(name, value) {
  const n = Number(value);
  if (!Number.isFinite(n) || !Number.isInteger(n) || n <= 0) {
    throw new Error(`${name} must be a positive integer`);
  }
  return n;
}

function isLocalHostname(hostname) {
  return (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '::1' ||
    hostname === '[::1]' ||
    hostname.endsWith('.localhost')
  );
}

let config;
try {
  if (hasFlag('--help') || hasFlag('-h')) {
    usage();
    process.exit(0);
  }
  const rawUrl = readOption('--url', 'http://127.0.0.1:3080');
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`--url is not a valid URL: ${rawUrl}`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('--url must use http or https');
  }
  const allowRemote = hasFlag('--allow-remote');
  if (!allowRemote && !isLocalHostname(parsed.hostname)) {
    throw new Error(
      `Refusing non-local target ${parsed.hostname} without --allow-remote (safe default).`,
    );
  }
  const execute = hasFlag('--execute');
  const token = readOption('--token', process.env.LOAD_TOKEN ?? '');
  if (execute && !token) {
    throw new Error(
      '--execute requires --token or LOAD_TOKEN (refusing to send unauthenticated load).',
    );
  }
  const durationSeconds = readOption('--duration', null);
  config = {
    baseUrl: parsed.origin + parsed.pathname.replace(/\/+$/, ''),
    healthPath: readOption('--path', '/livez'),
    concurrency: positiveInt('--concurrency', readOption('--concurrency', '4')),
    requests: positiveInt('--requests', readOption('--requests', '20')),
    durationMs: durationSeconds == null ? null : positiveInt('--duration', durationSeconds) * 1000,
    execute,
    command: readOption('--command', 'study').replace(/^\/+/, ''),
    prompt: readOption('--prompt', 'photosynthesis'),
    token,
    timeoutMs: positiveInt('--timeout-ms', readOption('--timeout-ms', '10000')),
    allowRemote,
  };
} catch (error) {
  console.error(`load-smoke: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(2);
}

const stats = {
  total: 0,
  ok: 0,
  failed: 0,
  statuses: new Map(),
  latenciesMs: [],
  errors: new Map(),
};

function record(status, latencyMs, error) {
  stats.total += 1;
  stats.latenciesMs.push(latencyMs);
  if (error || status < 200 || status >= 400) {
    stats.failed += 1;
    const key = error || `HTTP ${status}`;
    stats.errors.set(key, (stats.errors.get(key) ?? 0) + 1);
  } else {
    stats.ok += 1;
  }
  if (status > 0) {
    stats.statuses.set(status, (stats.statuses.get(status) ?? 0) + 1);
  }
}

async function timedFetch(url, init) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.timeoutMs);
  const started = performance.now();
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    // Drain the body so sockets are reusable and server work is accounted for.
    await response.arrayBuffer().catch(() => undefined);
    return { status: response.status, latencyMs: performance.now() - started, error: null };
  } catch (error) {
    const message =
      error instanceof Error
        ? error.name === 'AbortError'
          ? `timeout after ${config.timeoutMs}ms`
          : error.message
        : String(error);
    return { status: 0, latencyMs: performance.now() - started, error: message };
  } finally {
    clearTimeout(timer);
  }
}

async function oneHealthRequest() {
  const result = await timedFetch(`${config.baseUrl}${config.healthPath}`, { method: 'GET' });
  record(result.status, result.latencyMs, result.error);
  return result;
}

async function oneExecuteRequest() {
  const result = await timedFetch(`${config.baseUrl}/api/chat-first/execute`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.token}`,
    },
    body: JSON.stringify({ command: config.command, prompt: config.prompt }),
  });
  record(result.status, result.latencyMs, result.error);
  return result;
}

async function runHealthBatch(count) {
  let index = 0;
  const workers = Array.from({ length: Math.min(config.concurrency, count) }, async () => {
    while (index < count) {
      index += 1;
      await oneHealthRequest();
    }
  });
  await Promise.all(workers);
}

async function runSoak() {
  const deadline = performance.now() + config.durationMs;
  let executeLatch = false;
  const workers = Array.from({ length: config.concurrency }, async (_, workerIndex) => {
    let local = 0;
    while (performance.now() < deadline) {
      if (config.execute && !executeLatch && workerIndex === 0) {
        executeLatch = true;
        await oneExecuteRequest();
      } else {
        await oneHealthRequest();
      }
      local += 1;
    }
    return local;
  });
  await Promise.all(workers);
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, index)];
}

const startedAt = performance.now();
if (config.durationMs != null) {
  await runSoak();
  if (config.execute && !stats.total) {
    // Only reached if duration was too short for a worker; keep summary honest.
  }
} else {
  await runHealthBatch(config.requests);
  if (config.execute) {
    await oneExecuteRequest();
  }
}
const elapsedMs = performance.now() - startedAt;
const sorted = [...stats.latenciesMs].sort((a, b) => a - b);
const summary = {
  target: config.baseUrl,
  healthPath: config.healthPath,
  execute: config.execute
    ? {
        command: config.command,
        prompt: config.prompt,
        sent: stats.total > config.requests || config.durationMs != null,
      }
    : false,
  concurrency: config.concurrency,
  mode: config.durationMs != null ? 'soak' : 'fixed',
  durationMs: Math.round(elapsedMs),
  total: stats.total,
  ok: stats.ok,
  failed: stats.failed,
  errorRate: stats.total ? Number((stats.failed / stats.total).toFixed(4)) : 0,
  statuses: Object.fromEntries([...stats.statuses.entries()].sort(([a], [b]) => a - b)),
  latencyMs: {
    min: sorted[0] ?? 0,
    p50: Number(percentile(sorted, 50).toFixed(2)),
    p95: Number(percentile(sorted, 95).toFixed(2)),
    p99: Number(percentile(sorted, 99).toFixed(2)),
    max: sorted[sorted.length - 1] ?? 0,
  },
  errors: Object.fromEntries(stats.errors),
};
console.log(JSON.stringify(summary, null, 2));

if (stats.failed > 0) {
  process.exit(1);
}
