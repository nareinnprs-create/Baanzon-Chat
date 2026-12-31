/**
 * Voice observability: counters/histograms, per-turn stage traces and
 * structured redacted logging. Pure module — callers inject `now` and sinks so
 * tests stay deterministic and nothing reaches for app singletons.
 *
 * Metric labels are scalar, low-cardinality tags (provider, stage, tier, lang).
 * Never pass user ids, transcripts, tokens or audio into labels or log fields;
 * sensitive keys are stripped/redacted defensively anyway.
 */

export const VOICE_TURN_STAGES = [
  'stt',
  'eot',
  'llm',
  'tts',
  'first-audio',
  'drain',
  'barge-in',
] as const;

export type VoiceTurnStage = (typeof VOICE_TURN_STAGES)[number];

export const VOICE_COUNTERS = [
  'voice_sessions_total',
  'voice_turns_total',
  'voice_provider_errors_total',
  'voice_cap_denied_total',
  'voice_barge_ins_total',
] as const;

export type VoiceCounter = (typeof VOICE_COUNTERS)[number];

export const VOICE_HISTOGRAMS = ['voice_turn_stage_ms', 'voice_turn_total_ms'] as const;

export type VoiceHistogram = (typeof VOICE_HISTOGRAMS)[number];

export type VoiceMetricLabels = Record<string, string | number | boolean>;

export interface VoiceCounterSample {
  name: VoiceCounter;
  labels: VoiceMetricLabels;
  value: number;
}

export interface VoiceHistogramSample {
  name: VoiceHistogram;
  labels: VoiceMetricLabels;
  count: number;
  sum: number;
  min: number;
  max: number;
}

export interface VoiceMetricsSnapshot {
  counters: VoiceCounterSample[];
  histograms: VoiceHistogramSample[];
  activeSessions: number;
}

export interface VoiceTurnStageSample {
  stage: VoiceTurnStage;
  ms: number;
}

export interface VoiceTurnSummary {
  turnId: string;
  totalMs: number;
  stages: VoiceTurnStageSample[];
}

export interface VoiceTurnTrace {
  readonly turnId: string;
  /** Records ms since the previous mark (or turn start) for one stage. */
  mark(stage: VoiceTurnStage, atMs?: number): number;
  /** Records the turn total and increments `voice_turns_total`; idempotent. */
  finish(atMs?: number): VoiceTurnSummary;
  /** Non-mutating view; totalMs is live until finish() is called. */
  summary(): VoiceTurnSummary;
}

export interface StartTurnMeta {
  turnId?: string;
  labels?: VoiceMetricLabels;
}

export interface VoiceMetrics {
  increment(name: VoiceCounter, labels?: VoiceMetricLabels, by?: number): void;
  observe(name: VoiceHistogram, ms: number, labels?: VoiceMetricLabels): void;
  sessionStarted(labels?: VoiceMetricLabels): void;
  sessionEnded(): void;
  providerError(
    provider: string,
    stage: VoiceTurnStage | 'session',
    labels?: VoiceMetricLabels,
  ): void;
  capDenied(labels?: VoiceMetricLabels): void;
  recordBargeIn(labels?: VoiceMetricLabels, latencyMs?: number): void;
  startTurn(meta?: StartTurnMeta): VoiceTurnTrace;
  getActiveSessions(): number;
  snapshot(): VoiceMetricsSnapshot;
  reset(): void;
}

const SENSITIVE_KEY_PATTERN =
  /transcript|text|token|authorization|cookie|secret|password|api[-_]?key|audio|pcm|buffer|prompt|message|jwt/i;

export const VOICE_REDACTED = '[redacted]';

export function isSensitiveVoiceKey(key: string): boolean {
  return SENSITIVE_KEY_PATTERN.test(key);
}

function sanitizeLabels(labels?: VoiceMetricLabels): VoiceMetricLabels {
  if (!labels) {
    return {};
  }
  const clean: VoiceMetricLabels = {};
  for (const key of Object.keys(labels).sort()) {
    const value = labels[key];
    if (isSensitiveVoiceKey(key)) {
      continue;
    }
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      clean[key] = value;
    }
  }
  return clean;
}

function labelKey(name: string, labels: VoiceMetricLabels): string {
  return `${name}|${JSON.stringify(labels)}`;
}

function roundMs(ms: number): number {
  return Math.round(Math.max(0, ms) * 100) / 100;
}

export function createVoiceMetrics(now: () => number = Date.now): VoiceMetrics {
  const counters = new Map<string, VoiceCounterSample>();
  const histograms = new Map<string, VoiceHistogramSample>();
  let activeSessions = 0;
  let turnSeq = 0;

  function increment(name: VoiceCounter, labels?: VoiceMetricLabels, by = 1): void {
    const clean = sanitizeLabels(labels);
    const key = labelKey(name, clean);
    const existing = counters.get(key);
    if (existing) {
      existing.value += by;
    } else {
      counters.set(key, { name, labels: clean, value: by });
    }
  }

  function observe(name: VoiceHistogram, ms: number, labels?: VoiceMetricLabels): void {
    const value = roundMs(ms);
    const clean = sanitizeLabels(labels);
    const key = labelKey(name, clean);
    const existing = histograms.get(key);
    if (existing) {
      existing.count += 1;
      existing.sum = roundMs(existing.sum + value);
      existing.min = Math.min(existing.min, value);
      existing.max = Math.max(existing.max, value);
    } else {
      histograms.set(key, {
        name,
        labels: clean,
        count: 1,
        sum: value,
        min: value,
        max: value,
      });
    }
  }

  function startTurn(meta: StartTurnMeta = {}): VoiceTurnTrace {
    turnSeq += 1;
    const turnId = meta.turnId ?? `turn-${turnSeq}`;
    const labels = sanitizeLabels(meta.labels);
    const startAt = now();
    let lastAt = startAt;
    let finishedAt: number | null = null;
    const stages: VoiceTurnStageSample[] = [];

    function mark(stage: VoiceTurnStage, atMs: number = now()): number {
      const delta = roundMs(Math.max(0, atMs - lastAt));
      lastAt = Math.max(lastAt, atMs);
      stages.push({ stage, ms: delta });
      observe('voice_turn_stage_ms', delta, { ...labels, stage });
      return delta;
    }

    function summary(): VoiceTurnSummary {
      const endAt = finishedAt ?? now();
      return {
        turnId,
        totalMs: roundMs(Math.max(0, endAt - startAt)),
        stages: stages.map((sample) => ({ ...sample })),
      };
    }

    function finish(atMs: number = now()): VoiceTurnSummary {
      if (finishedAt === null) {
        finishedAt = Math.max(startAt, atMs);
        observe('voice_turn_total_ms', finishedAt - startAt, labels);
        increment('voice_turns_total', labels);
      }
      return summary();
    }

    return { turnId, mark, finish, summary };
  }

  return {
    increment,
    observe,
    sessionStarted(labels) {
      activeSessions += 1;
      increment('voice_sessions_total', labels);
    },
    sessionEnded() {
      activeSessions = Math.max(0, activeSessions - 1);
    },
    providerError(provider, stage, labels) {
      increment('voice_provider_errors_total', { ...labels, provider, stage });
    },
    capDenied(labels) {
      increment('voice_cap_denied_total', labels);
    },
    recordBargeIn(labels, latencyMs) {
      increment('voice_barge_ins_total', labels);
      if (typeof latencyMs === 'number') {
        observe('voice_turn_stage_ms', latencyMs, { ...labels, stage: 'barge-in' });
      }
    },
    startTurn,
    getActiveSessions() {
      return activeSessions;
    },
    snapshot() {
      return {
        counters: [...counters.values()].map((sample) => ({
          ...sample,
          labels: { ...sample.labels },
        })),
        histograms: [...histograms.values()].map((sample) => ({
          ...sample,
          labels: { ...sample.labels },
        })),
        activeSessions,
      };
    },
    reset() {
      counters.clear();
      histograms.clear();
      activeSessions = 0;
      turnSeq = 0;
    },
  };
}

function redactValue(value: unknown): unknown {
  if (value instanceof Error) {
    const code = (value as Error & { code?: unknown }).code;
    return {
      name: value.name,
      ...(typeof code === 'string' || typeof code === 'number' ? { code } : {}),
    };
  }
  if (Array.isArray(value)) {
    return value.map(redactValue);
  }
  if (value && typeof value === 'object') {
    return redactVoiceFields(value as Record<string, unknown>);
  }
  return value;
}

/** Deep-copies fields, replacing sensitive keys (transcript/text/token/audio/…) with `[redacted]`. */
export function redactVoiceFields(fields: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (isSensitiveVoiceKey(key)) {
      out[key] = VOICE_REDACTED;
      continue;
    }
    out[key] = redactValue(value);
  }
  return out;
}

export type VoiceLogLevel = 'info' | 'warn' | 'error';

export interface VoiceLogEntry {
  ts: number;
  level: VoiceLogLevel;
  event: string;
  fields: Record<string, unknown>;
}

export type VoiceLogSink = (entry: VoiceLogEntry) => void;

export interface VoiceLogger {
  log(level: VoiceLogLevel, event: string, fields?: Record<string, unknown>): void;
  info(event: string, fields?: Record<string, unknown>): void;
  warn(event: string, fields?: Record<string, unknown>): void;
  error(event: string, fields?: Record<string, unknown>): void;
}

export function createVoiceLogger(sink: VoiceLogSink, now: () => number = Date.now): VoiceLogger {
  function log(level: VoiceLogLevel, event: string, fields: Record<string, unknown> = {}): void {
    sink({ ts: now(), level, event, fields: redactVoiceFields(fields) });
  }
  return {
    log,
    info: (event, fields) => log('info', event, fields),
    warn: (event, fields) => log('warn', event, fields),
    error: (event, fields) => log('error', event, fields),
  };
}
