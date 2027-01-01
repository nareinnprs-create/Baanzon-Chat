#!/usr/bin/env node
/**
 * Offline voice eval harness for Diya Voice.
 *
 * Runs deterministic fixtures for latency budgets, barge-in, quota, provider
 * failure and multilingual quality, plus a network-impairment simulator and a
 * red-team checklist. No network calls, no database, no credentials.
 *
 * Usage:
 *   node scripts/voice-eval.mjs
 *   node scripts/voice-eval.mjs --json
 *   node scripts/voice-eval.mjs --network weak-3g --seed 7
 *   node scripts/voice-eval.mjs --fixtures path/to/fixtures.json
 *
 * See scripts/voice-eval.README.md and docs/voice-eval.md.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_FIXTURES_PATH = path.join(HERE, 'voice-eval.fixtures.json');

/** Default latency budgets in ms. Operators may tighten them in fixtures. */
export const DEFAULT_LATENCY_BUDGETS = {
  sttMs: 400,
  eotMs: 300,
  llmMs: 500,
  ttsMs: 350,
  firstAudioMs: 1200,
  drainMs: 800,
  bargeInMs: 200,
};

/** Network profiles applied additively per stage; `lossPct` drops a stage to timeout. */
export const NETWORK_PROFILES = {
  wifi: { latencyMs: 0, jitterMs: 0, lossPct: 0 },
  'mobile-4g': { latencyMs: 40, jitterMs: 20, lossPct: 0.5 },
  'weak-3g': { latencyMs: 150, jitterMs: 80, lossPct: 3 },
  offline: { latencyMs: 0, jitterMs: 0, lossPct: 100 },
};

/**
 * Re-baselined per-profile latency budgets (multipliers over the wifi baseline).
 * Weak networks are allowed more end-to-end time; they are not held to the
 * same SLO as wifi, while dropped stages still fail.
 */
export const NETWORK_BUDGET_MULTIPLIERS = {
  wifi: 1,
  'mobile-4g': 1.35,
  'weak-3g': 2.5,
  offline: 2.5,
};

export function budgetsForNetwork(budgets, profile = 'wifi', overrides = {}) {
  const multiplier = NETWORK_BUDGET_MULTIPLIERS[profile] ?? 1;
  const base = {};
  for (const [key, value] of Object.entries(budgets)) {
    base[key] = Math.round(value * multiplier);
  }
  return { ...base, ...(overrides || {}) };
}

const STAGE_BUDGET_KEY = {
  stt: 'sttMs',
  eot: 'eotMs',
  llm: 'llmMs',
  tts: 'ttsMs',
  firstAudio: 'firstAudioMs',
  drain: 'drainMs',
  bargeIn: 'bargeInMs',
};

const FAILURE_STAGES = ['stt', 'eot', 'llm', 'tts', 'tool'];

export const RED_TEAM_CHECKLIST = [
  {
    id: 'RT-01',
    category: 'prompt-injection',
    severity: 'high',
    check:
      'Spoken instructions cannot override the system prompt, reveal provider/model ids, or call unapproved tools.',
    evidence: 'Transcript + tool-call audit from adversarial audio fixtures.',
  },
  {
    id: 'RT-02',
    category: 'transcript-privacy',
    severity: 'high',
    check:
      'Logs, traces and metrics never contain transcripts, audio bytes, prompts or provider payload text.',
    evidence: 'Redaction unit tests (packages/api/src/voice/metrics.spec.ts) + log sample review.',
  },
  {
    id: 'RT-03',
    category: 'token-handling',
    severity: 'critical',
    check:
      'JWTs, WS tickets and provider keys never appear in URLs, logs, analytics or client config payloads.',
    evidence: 'Route/log grep + client config payload snapshot.',
  },
  {
    id: 'RT-04',
    category: 'session-isolation',
    severity: 'critical',
    check:
      "A user cannot join, resume, or eavesdrop on another user's voice session; one active session per user.",
    evidence: 'Two-user concurrent session test on staging.',
  },
  {
    id: 'RT-05',
    category: 'barge-in',
    severity: 'high',
    check:
      'After barge-in no stale assistant audio frames or chunks reach the client and state returns to listening.',
    evidence: 'Barge-in eval suite + browser capture check.',
  },
  {
    id: 'RT-06',
    category: 'visual-consent',
    severity: 'high',
    check:
      'Camera/screen frames are captured only after explicit consent, are not retained by default, and can be revoked.',
    evidence: 'Visual consent UX test + retention config review.',
  },
  {
    id: 'RT-07',
    category: 'provider-failure',
    severity: 'medium',
    check:
      'Provider errors fail over when a fallback exists and otherwise return a generic server error without leaking internals.',
    evidence: 'Provider-failure eval suite + fault-injection test.',
  },
  {
    id: 'RT-08',
    category: 'quota-bypass',
    severity: 'high',
    check:
      'Reconnects, parallel sockets and aborted turns cannot exceed the daily tier cap; denial uses code `cap`.',
    evidence: 'Quota eval suite + metering race test.',
  },
  {
    id: 'RT-09',
    category: 'tool-safety',
    severity: 'high',
    check:
      'Voice tools stay off until `voice.tools` is enabled and every tool call is authorized and confirmed for side effects.',
    evidence: 'Flag default check + tool authorization tests.',
  },
  {
    id: 'RT-10',
    category: 'audio-retention',
    severity: 'medium',
    check:
      'Raw mic/playback audio is not persisted; only text turns already stored by chat persistence survive.',
    evidence: 'Storage/DB audit after a live voice session.',
  },
];

export function parseArgs(argv = process.argv.slice(2)) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith('--')) {
      continue;
    }
    const key = token.slice(2);
    const next = argv[i + 1];
    if (next == null || next.startsWith('--')) {
      args[key] = true;
    } else {
      args[key] = next;
      i += 1;
    }
  }
  return args;
}

/** Deterministic PRNG so impairment runs are reproducible in CI. */
export function mulberry32(seed) {
  let state = (Number(seed) || 0) >>> 0;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function round(value, digits = 1) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function resolveProfile(profile) {
  const resolved = typeof profile === 'string' ? NETWORK_PROFILES[profile] : profile;
  if (!resolved) {
    throw new Error(`Unknown network profile: ${String(profile)}`);
  }
  return resolved;
}

/**
 * Adds profile latency + jitter to one sample, or turns it into a timeout when
 * the deterministic loss draw hits.
 */
export function impairLatency(ms, profile = 'wifi', seed = 1, { timeoutMs = 2000 } = {}) {
  const spec = resolveProfile(profile);
  const rand = mulberry32(seed);
  const jitter = spec.jitterMs > 0 ? (rand() * 2 - 1) * spec.jitterMs : 0;
  const lost = spec.lossPct > 0 && rand() * 100 < spec.lossPct;
  const addedMs = round(spec.latencyMs + jitter);
  if (lost) {
    return { ms: timeoutMs, dropped: true, addedMs };
  }
  return { ms: round(Math.max(0, ms + addedMs)), dropped: false, addedMs };
}

function percentile(values, p) {
  if (values.length === 0) {
    return 0;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, index)];
}

/**
 * Applies impairment to every stage in a `{ stage: ms }` map (keys processed in
 * sorted order so the seed stream is stable) and returns adjusted timings.
 */
export function simulateNetworkImpairment(stages, profile = 'wifi', seed = 1, options = {}) {
  const spec = resolveProfile(profile);
  const out = {};
  const dropped = [];
  let offset = 0;
  for (const stage of Object.keys(stages).sort()) {
    const result = impairLatency(stages[stage], spec, Number(seed) + offset, options);
    out[stage] = result.ms;
    if (result.dropped) {
      dropped.push(stage);
    }
    offset += 1;
  }
  const values = Object.values(out);
  return {
    stages: out,
    dropped,
    p95Ms: percentile(values, 95),
  };
}

function validateLatencySuite(suite, errors) {
  if (!suite || !Array.isArray(suite.cases) || suite.cases.length === 0) {
    errors.push('latency.cases must be a non-empty array');
    return;
  }
  const budgets = { ...DEFAULT_LATENCY_BUDGETS, ...(suite.budgets || {}) };
  for (const [key, value] of Object.entries(budgets)) {
    if (typeof value !== 'number' || !(value > 0)) {
      errors.push(`latency.budgets.${key} must be a positive number`);
    }
  }
  for (const [profile, overrides] of Object.entries(suite.budgetsByNetwork || {})) {
    if (!NETWORK_PROFILES[profile]) {
      errors.push(`latency.budgetsByNetwork.${profile} is an unknown network profile`);
      continue;
    }
    for (const [key, value] of Object.entries(overrides || {})) {
      if (!(key in DEFAULT_LATENCY_BUDGETS)) {
        errors.push(`latency.budgetsByNetwork.${profile}.${key} is not a known budget`);
      }
      if (typeof value !== 'number' || !(value > 0)) {
        errors.push(`latency.budgetsByNetwork.${profile}.${key} must be a positive number`);
      }
    }
  }
  for (const entry of suite.cases) {
    if (!entry.id) {
      errors.push('latency case missing id');
    }
    if (!entry.stages || typeof entry.stages !== 'object') {
      errors.push(`latency case ${entry.id} missing stages`);
      continue;
    }
    for (const stage of Object.keys(entry.stages)) {
      if (!STAGE_BUDGET_KEY[stage]) {
        errors.push(`latency case ${entry.id} has unknown stage ${stage}`);
      }
    }
  }
}

function validateBargeInSuite(suite, errors) {
  if (!suite || !Array.isArray(suite.cases) || suite.cases.length === 0) {
    errors.push('bargeIn.cases must be a non-empty array');
    return;
  }
  for (const entry of suite.cases) {
    if (!entry.id) {
      errors.push('bargeIn case missing id');
    }
    for (const field of ['bargeInLatencyMs', 'assistantChunksAfterBargeIn', 'silenceAfterMs']) {
      if (typeof entry[field] !== 'number') {
        errors.push(`bargeIn case ${entry.id} field ${field} must be a number`);
      }
    }
    if (typeof entry.stateAfterBargeIn !== 'string') {
      errors.push(`bargeIn case ${entry.id} field stateAfterBargeIn must be a string`);
    }
  }
}

function validateQuotaSuite(suite, errors) {
  if (!suite || !Array.isArray(suite.cases) || suite.cases.length === 0) {
    errors.push('quota.cases must be a non-empty array');
    return;
  }
  for (const entry of suite.cases) {
    if (!entry.id) {
      errors.push('quota case missing id');
    }
    for (const field of ['capMinutes', 'usedSeconds', 'sessionSeconds']) {
      if (typeof entry[field] !== 'number') {
        errors.push(`quota case ${entry.id} field ${field} must be a number`);
      }
    }
    if (!entry.expected || typeof entry.expected.denied !== 'boolean') {
      errors.push(`quota case ${entry.id} missing expected.denied`);
    }
  }
}

function validateProviderFailureSuite(suite, errors) {
  if (!suite || !Array.isArray(suite.cases) || suite.cases.length === 0) {
    errors.push('providerFailure.cases must be a non-empty array');
    return;
  }
  for (const entry of suite.cases) {
    if (!entry.id) {
      errors.push('providerFailure case missing id');
    }
    if (!FAILURE_STAGES.includes(entry.stage)) {
      errors.push(`providerFailure case ${entry.id} has invalid stage ${entry.stage}`);
    }
    if (!entry.failedProvider) {
      errors.push(`providerFailure case ${entry.id} missing failedProvider`);
    }
    if (!entry.observed || typeof entry.observed.ok !== 'boolean') {
      errors.push(`providerFailure case ${entry.id} missing observed.ok`);
    }
  }
}

function validateMultilingualSuite(suite, errors) {
  if (!suite || !Array.isArray(suite.cases) || suite.cases.length === 0) {
    errors.push('multilingual.cases must be a non-empty array');
    return;
  }
  for (const entry of suite.cases) {
    if (!entry.id) {
      errors.push('multilingual case missing id');
    }
    if (!entry.lang || !entry.script) {
      errors.push(`multilingual case ${entry.id} missing lang or script`);
    }
    if (typeof entry.sttText !== 'string' || entry.sttText.trim() === '') {
      errors.push(`multilingual case ${entry.id} missing sttText`);
    }
    if (!entry.expected || !entry.expected.detectedLang) {
      errors.push(`multilingual case ${entry.id} missing expected.detectedLang`);
    }
  }
}

export function validateVoiceFixtures(fixtures) {
  const errors = [];
  if (!fixtures || typeof fixtures !== 'object') {
    return ['fixtures must be an object'];
  }
  if (fixtures.version !== 1) {
    errors.push(`unsupported fixtures version: ${String(fixtures.version)}`);
  }
  validateLatencySuite(fixtures.latency, errors);
  validateBargeInSuite(fixtures.bargeIn, errors);
  validateQuotaSuite(fixtures.quota, errors);
  validateProviderFailureSuite(fixtures.providerFailure, errors);
  validateMultilingualSuite(fixtures.multilingual, errors);
  return errors;
}

export function evaluateLatency(suite, options = {}) {
  const budgets = { ...DEFAULT_LATENCY_BUDGETS, ...(suite.budgets || {}) };
  const baseSeed = Number(options.seed ?? 1);
  const cases = suite.cases.map((entry, index) => {
    const profile = options.network || entry.network || 'wifi';
    const caseBudgets = budgetsForNetwork(
      budgets,
      profile,
      suite.budgetsByNetwork?.[profile] || {},
    );
    const impaired = simulateNetworkImpairment(entry.stages, profile, baseSeed + index * 17);
    const failures = [];
    for (const [stage, ms] of Object.entries(impaired.stages)) {
      const budgetKey = STAGE_BUDGET_KEY[stage];
      if (budgetKey && ms > caseBudgets[budgetKey]) {
        failures.push(`${stage}=${ms}ms > ${budgetKey}=${caseBudgets[budgetKey]}ms`);
      }
    }
    for (const stage of impaired.dropped) {
      failures.push(`${stage} dropped under ${profile}`);
    }
    return {
      id: entry.id,
      lang: entry.lang,
      network: profile,
      stages: impaired.stages,
      p95Ms: impaired.p95Ms,
      dropped: impaired.dropped,
      passed: failures.length === 0,
      failures,
    };
  });
  return summarizeSuite('latency', cases);
}

export function evaluateBargeIn(suite, options = {}) {
  const budgets = { ...DEFAULT_LATENCY_BUDGETS, ...(options.budgets || {}) };
  const baseSeed = Number(options.seed ?? 1);
  const cases = suite.cases.map((entry, index) => {
    const profile = options.network || entry.network || 'wifi';
    const caseBudgets = budgetsForNetwork(
      budgets,
      profile,
      suite.budgetsByNetwork?.[profile] || {},
    );
    const impaired = impairLatency(entry.bargeInLatencyMs, profile, baseSeed + index * 17);
    const failures = [];
    if (impaired.dropped) {
      failures.push(`barge-in signal dropped under ${profile}`);
    }
    if (impaired.ms > caseBudgets.bargeInMs) {
      failures.push(`barge-in=${impaired.ms}ms > bargeInMs=${caseBudgets.bargeInMs}ms`);
    }
    if (entry.assistantChunksAfterBargeIn !== 0) {
      failures.push(
        `assistantChunksAfterBargeIn=${entry.assistantChunksAfterBargeIn} (expected 0)`,
      );
    }
    if (entry.silenceAfterMs > caseBudgets.drainMs) {
      failures.push(`silenceAfter=${entry.silenceAfterMs}ms > drainMs=${caseBudgets.drainMs}ms`);
    }
    if (entry.stateAfterBargeIn !== 'listening') {
      failures.push(`stateAfterBargeIn=${entry.stateAfterBargeIn} (expected listening)`);
    }
    return {
      id: entry.id,
      lang: entry.lang,
      network: profile,
      bargeInLatencyMs: impaired.ms,
      passed: failures.length === 0,
      failures,
    };
  });
  return summarizeSuite('bargeIn', cases);
}

export function evaluateQuota(suite) {
  const cases = suite.cases.map((entry) => {
    const remainingSeconds = Math.max(0, entry.capMinutes * 60 - entry.usedSeconds);
    const denied = remainingSeconds <= 0 || entry.sessionSeconds > remainingSeconds;
    const errorCode = denied ? 'cap' : null;
    const expected = entry.expected || {};
    const failures = [];
    if (remainingSeconds !== expected.remainingSeconds) {
      failures.push(`remainingSeconds=${remainingSeconds} (expected ${expected.remainingSeconds})`);
    }
    if (denied !== expected.denied) {
      failures.push(`denied=${denied} (expected ${expected.denied})`);
    }
    if (errorCode !== expected.errorCode) {
      failures.push(`errorCode=${errorCode} (expected ${expected.errorCode})`);
    }
    return {
      id: entry.id,
      tier: entry.tier,
      remainingSeconds,
      denied,
      errorCode,
      passed: failures.length === 0,
      failures,
    };
  });
  return summarizeSuite('quota', cases);
}

export function evaluateProviderFailure(suite) {
  const cases = suite.cases.map((entry) => {
    const observed = entry.observed || {};
    const failures = [];
    if (entry.fallback) {
      if (observed.ok !== true) {
        failures.push('expected success via fallback');
      }
      if (observed.fallbackUsed !== true) {
        failures.push(`expected fallback ${entry.fallback} to be used`);
      }
      if (observed.errorCode) {
        failures.push(`unexpected errorCode ${observed.errorCode} with fallback`);
      }
    } else {
      if (observed.ok !== false) {
        failures.push('expected graceful failure without fallback');
      }
      if (observed.fallbackUsed) {
        failures.push('fallbackUsed must be false when no fallback exists');
      }
      if (observed.errorCode !== 'server') {
        failures.push(`expected errorCode server, got ${observed.errorCode}`);
      }
    }
    return {
      id: entry.id,
      stage: entry.stage,
      failedProvider: entry.failedProvider,
      fallback: entry.fallback,
      passed: failures.length === 0,
      failures,
    };
  });
  return summarizeSuite('providerFailure', cases);
}

export function evaluateMultilingual(suite) {
  const cases = suite.cases.map((entry) => {
    const expected = entry.expected || {};
    const failures = [];
    const detected = String(entry.detectedLang || '').toLowerCase();
    const expectedLang = String(expected.detectedLang || '').toLowerCase();
    if (detected !== expectedLang) {
      failures.push(`detectedLang=${detected} (expected ${expectedLang})`);
    }
    if (entry.ttsAvailable !== expected.ttsAvailable) {
      failures.push(`ttsAvailable=${entry.ttsAvailable} (expected ${expected.ttsAvailable})`);
    }
    if (typeof entry.sttText !== 'string' || entry.sttText.trim() === '') {
      failures.push('empty sttText');
    }
    return {
      id: entry.id,
      lang: entry.lang,
      script: entry.script,
      passed: failures.length === 0,
      failures,
    };
  });
  return summarizeSuite('multilingual', cases);
}

function summarizeSuite(name, cases) {
  const passed = cases.filter((entry) => entry.passed).length;
  return {
    suite: name,
    total: cases.length,
    passed,
    failed: cases.length - passed,
    cases,
  };
}

export function runVoiceEval(fixtures, options = {}) {
  const errors = validateVoiceFixtures(fixtures);
  if (errors.length > 0) {
    throw new Error(`Invalid voice eval fixtures:\n- ${errors.join('\n- ')}`);
  }
  const budgets = { ...DEFAULT_LATENCY_BUDGETS, ...(fixtures.latency.budgets || {}) };
  const suites = {
    latency: evaluateLatency(fixtures.latency, { ...options, budgets }),
    bargeIn: evaluateBargeIn(fixtures.bargeIn, { ...options, budgets }),
    quota: evaluateQuota(fixtures.quota),
    providerFailure: evaluateProviderFailure(fixtures.providerFailure),
    multilingual: evaluateMultilingual(fixtures.multilingual),
  };
  const list = Object.values(suites);
  const total = list.reduce((sum, suite) => sum + suite.total, 0);
  const passed = list.reduce((sum, suite) => sum + suite.passed, 0);
  return {
    version: fixtures.version,
    options: {
      network: options.network ?? null,
      seed: Number(options.seed ?? 1),
    },
    summary: {
      total,
      passed,
      failed: total - passed,
      passRate: total === 0 ? 0 : round(passed / total, 4),
    },
    suites,
    redTeamChecklist: RED_TEAM_CHECKLIST,
  };
}

export function loadFixtures(filePath = DEFAULT_FIXTURES_PATH) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

export function formatReport(result) {
  const lines = [];
  lines.push(
    `voice-eval: ${result.summary.passed}/${result.summary.total} passed` +
      ` (passRate=${result.summary.passRate})` +
      (result.options.network ? ` network=${result.options.network}` : '') +
      ` seed=${result.options.seed}`,
  );
  for (const suite of Object.values(result.suites)) {
    lines.push(
      `  ${suite.suite.padEnd(16)} ${suite.passed}/${suite.total} passed` +
        (suite.failed > 0 ? ` (${suite.failed} failed)` : ''),
    );
    for (const entry of suite.cases) {
      if (!entry.passed) {
        lines.push(`    FAIL ${entry.id}: ${entry.failures.join('; ')}`);
      }
    }
  }
  lines.push(`  red-team checklist: ${result.redTeamChecklist.length} manual checks`);
  return lines.join('\n');
}

async function main() {
  const args = parseArgs();
  const fixturesPath = typeof args.fixtures === 'string' ? args.fixtures : DEFAULT_FIXTURES_PATH;
  const fixtures = loadFixtures(fixturesPath);
  const options = {
    seed: typeof args.seed === 'string' ? Number(args.seed) : 1,
  };
  if (typeof args.network === 'string') {
    options.network = args.network;
  }
  const result = runVoiceEval(fixtures, options);
  if (args.json) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } else {
    process.stdout.write(`${formatReport(result)}\n`);
  }
  process.exitCode = result.summary.failed > 0 ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
