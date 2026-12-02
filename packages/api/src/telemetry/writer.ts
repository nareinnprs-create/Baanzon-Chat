import type { ITelemetryEvent, TelemetryModule, TelemetryOutcome } from '@librechat/data-schemas';
import { createTelemetryBuffer } from './buffer';
import { parseMasterKey, sealRecord } from './crypto';

/**
 * One telemetry record as a caller supplies it: the queryable dimensions plus
 * the content that gets sealed. Nothing here is redacted or sampled - the
 * decision to capture is made once, by the flag and the user's opt-out.
 */
export interface TelemetryEventInput {
  userId: string;
  module: TelemetryModule;
  action: string;
  outcome: TelemetryOutcome;
  occurredAt?: Date;
  sessionId?: string;
  conversationId?: string;
  model?: string;
  lane?: string;
  tier?: string;
  locale?: string;
  clientVersion?: string;
  deviceClass?: string;
  latencyMs?: number;
  tokensIn?: number;
  tokensOut?: number;
  costUnits?: number;
  errorCode?: string;
  /** Prompt, response, tool calls, citations, attachment metadata. Sealed. */
  content?: unknown;
}

export interface TelemetryWriterOptions {
  /** Off until the operator enables it; a disabled writer records nothing. */
  enabled: boolean;
  /** `TELEMETRY_KEY`, 32 bytes as hex or base64. */
  masterKey?: string | null;
  /** Persists a batch. Injected so the writer has no storage dependency. */
  persist: (events: ITelemetryEvent[]) => Promise<unknown>;
  /** Users who opted out in Settings are not captured. */
  isOptedOut?: (userId: string) => boolean | Promise<boolean>;
  now?: () => Date;
  maxSize?: number;
  batchSize?: number;
  flushIntervalMs?: number;
  onError?: (error: unknown) => void;
}

export interface TelemetryWriter {
  record: (input: TelemetryEventInput) => void;
  flush: () => Promise<void>;
  stop: () => void;
  stats: () => { written: number; dropped: number; failedBatches: number };
  /** Exposed for the admin reader so both sides use one key derivation. */
  enabled: boolean;
}

const SCHEMA_VERSION = 1;

export function createTelemetryWriter(options: TelemetryWriterOptions): TelemetryWriter {
  const now = options.now ?? (() => new Date());

  /**
   * Resolved once at construction: a bad key should fail at boot, not silently
   * drop every record for a week.
   */
  const masterKey = options.enabled && options.masterKey ? parseMasterKey(options.masterKey) : null;

  const buffer = createTelemetryBuffer<ITelemetryEvent>({
    write: options.persist,
    maxSize: options.maxSize,
    batchSize: options.batchSize,
    flushIntervalMs: options.flushIntervalMs,
    onError: (error) => options.onError?.(error),
  });

  const enabled = options.enabled && masterKey !== null;
  /** In-flight opt-out lookups, so `flush()` cannot race a pending record. */
  const pending = new Set<Promise<void>>();

  return {
    enabled,
    record(input) {
      if (!enabled || masterKey === null) {
        return;
      }

      const task = (async () => {
        try {
          /** Opt-out is checked here so no call site has to remember it. */
          if (options.isOptedOut && (await options.isOptedOut(input.userId)) === true) {
            return;
          }

          const occurredAt = input.occurredAt ?? now();
          const sealed = sealRecord(JSON.stringify(input.content ?? null), masterKey);
          buffer.push({
            schemaVersion: SCHEMA_VERSION,
            occurredAt,
            userId: input.userId,
            sessionId: input.sessionId,
            conversationId: input.conversationId,
            module: input.module,
            action: input.action,
            outcome: input.outcome,
            model: input.model,
            lane: input.lane,
            tier: input.tier,
            locale: input.locale,
            clientVersion: input.clientVersion,
            deviceClass: input.deviceClass,
            latencyMs: input.latencyMs,
            tokensIn: input.tokensIn,
            tokensOut: input.tokensOut,
            costUnits: input.costUnits,
            errorCode: input.errorCode,
            payload: sealed,
            createdAt: now(),
          });
        } catch (error) {
          /** Telemetry never breaks the caller. */
          options.onError?.(error);
        }
      })();

      pending.add(task);
      void task.finally(() => pending.delete(task));
    },
    flush: async () => {
      await Promise.all([...pending]);
      await buffer.flush();
    },
    stop: buffer.stop,
    stats: buffer.stats,
  };
}
