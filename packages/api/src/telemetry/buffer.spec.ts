import { createTelemetryBuffer } from './buffer';

const tick = () => new Promise((resolve) => setImmediate(resolve));

describe('telemetry buffer', () => {
  it('writes a batch once batchSize is reached', async () => {
    const batches: number[][] = [];
    const buffer = createTelemetryBuffer<number>({
      write: async (batch) => {
        batches.push(batch);
      },
      batchSize: 3,
      flushIntervalMs: 0,
    });

    buffer.push(1);
    buffer.push(2);
    expect(batches).toEqual([]);
    buffer.push(3);
    await tick();

    expect(batches).toEqual([[1, 2, 3]]);
    expect(buffer.size()).toBe(0);
    buffer.stop();
  });

  it('drops the oldest record instead of growing without bound', async () => {
    const buffer = createTelemetryBuffer<number>({
      write: async () => {},
      maxSize: 2,
      batchSize: 10,
      flushIntervalMs: 0,
    });

    buffer.push(1);
    buffer.push(2);
    buffer.push(3);

    expect(buffer.size()).toBe(2);
    expect(buffer.stats().dropped).toBe(1);
    buffer.stop();
  });

  it('keeps accepting records when the writer fails', async () => {
    let calls = 0;
    const buffer = createTelemetryBuffer<number>({
      write: async () => {
        calls += 1;
        throw new Error('storage down');
      },
      batchSize: 2,
      flushIntervalMs: 0,
    });

    buffer.push(1);
    buffer.push(2);
    await tick();
    buffer.push(3);

    expect(calls).toBe(1);
    expect(buffer.stats().failedBatches).toBe(1);
    expect(buffer.size()).toBe(1);
    buffer.stop();
  });

  it('never throws from a failing onError handler', async () => {
    const buffer = createTelemetryBuffer<number>({
      write: async () => {
        throw new Error('storage down');
      },
      onError: () => {
        throw new Error('logger down');
      },
      batchSize: 1,
      flushIntervalMs: 0,
    });

    expect(() => buffer.push(1)).not.toThrow();
    await tick();
    buffer.stop();
  });

  it('flushes everything pending on demand', async () => {
    const written: number[] = [];
    const buffer = createTelemetryBuffer<number>({
      write: async (batch) => {
        written.push(...batch);
      },
      batchSize: 10,
      flushIntervalMs: 0,
    });

    buffer.push(1);
    buffer.push(2);
    await buffer.flush();

    expect(written).toEqual([1, 2]);
    expect(buffer.size()).toBe(0);
    buffer.stop();
  });
});
