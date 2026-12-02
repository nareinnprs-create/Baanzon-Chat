/**
 * Telemetry is fire-and-forget: a chat turn must never wait for, or fail
 * because of, a telemetry write. This buffer holds pending records, flushes them
 * in batches, and drops the oldest when the queue is full rather than growing
 * without bound.
 *
 * The writer it calls is injected, so the buffer stays testable and has no
 * opinion about storage.
 */
export interface TelemetryBufferOptions<T> {
  /** Persists a batch. Rejections are swallowed and counted, never rethrown. */
  write: (batch: T[]) => Promise<unknown>;
  /** Records held before the oldest are dropped. */
  maxSize?: number;
  /** Records per write call. */
  batchSize?: number;
  /** Flush interval in ms. */
  flushIntervalMs?: number;
  /** Called when records are dropped or a write fails, for logging. */
  onError?: (error: unknown, context: { dropped: number; pending: number }) => void;
}

export interface TelemetryBuffer<T> {
  push: (record: T) => void;
  flush: () => Promise<void>;
  size: () => number;
  stop: () => void;
  stats: () => { written: number; dropped: number; failedBatches: number };
}

const DEFAULTS = {
  maxSize: 500,
  batchSize: 50,
  flushIntervalMs: 2000,
};

export function createTelemetryBuffer<T>(options: TelemetryBufferOptions<T>): TelemetryBuffer<T> {
  const maxSize = options.maxSize ?? DEFAULTS.maxSize;
  const batchSize = options.batchSize ?? DEFAULTS.batchSize;
  const flushIntervalMs = options.flushIntervalMs ?? DEFAULTS.flushIntervalMs;

  let queue: T[] = [];
  let timer: ReturnType<typeof setInterval> | null = null;
  let writing = false;
  const counters = { written: 0, dropped: 0, failedBatches: 0 };

  const report = (error: unknown) => {
    try {
      options.onError?.(error, { dropped: counters.dropped, pending: queue.length });
    } catch {
      /* a logging failure must not escape */
    }
  };

  async function drain(): Promise<void> {
    if (writing) {
      return;
    }
    writing = true;
    try {
      while (queue.length > 0) {
        const batch = queue.slice(0, batchSize);
        queue = queue.slice(batch.length);
        try {
          await options.write(batch);
          counters.written += batch.length;
        } catch (error) {
          counters.failedBatches += 1;
          report(error);
        }
      }
    } finally {
      writing = false;
    }
  }

  function ensureTimer(): void {
    if (timer || flushIntervalMs <= 0) {
      return;
    }
    timer = setInterval(() => {
      void drain();
    }, flushIntervalMs);
    /** Do not hold the process open for telemetry. */
    if (typeof timer === 'object' && timer !== null && 'unref' in timer) {
      timer.unref();
    }
  }

  return {
    push(record) {
      if (maxSize <= 0) {
        return;
      }
      if (queue.length >= maxSize) {
        /** Drop the oldest: recent activity is more useful than a backlog. */
        queue.shift();
        counters.dropped += 1;
      }
      queue.push(record);
      ensureTimer();
      if (queue.length >= batchSize) {
        void drain();
      }
    },
    flush: drain,
    size: () => queue.length,
    stop() {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    },
    stats: () => ({ ...counters }),
  };
}
