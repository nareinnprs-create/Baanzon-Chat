import { createTelemetryRetention } from './retention';

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date('2026-12-03T00:00:00Z');

describe('telemetry retention', () => {
  it('archives past the hot window and purges past the cold window', async () => {
    const calls: Array<{ phase: string; before: string; limit: number }> = [];
    const retention = createTelemetryRetention({
      archiveHot: async (before, limit) => {
        calls.push({ phase: 'archive', before: before.toISOString(), limit });
        return 2;
      },
      purgeCold: async (before, limit) => {
        calls.push({ phase: 'purge', before: before.toISOString(), limit });
        return 1;
      },
      hotDays: 90,
      coldDays: 365,
      batchSize: 10,
      now: () => NOW,
    });

    const result = await retention.run();

    expect(result.archived).toBe(2);
    expect(result.purged).toBe(1);
    expect(result.hotCutoff).toBe(new Date(NOW.getTime() - 90 * DAY).toISOString());
    expect(result.coldCutoff).toBe(new Date(NOW.getTime() - 365 * DAY).toISOString());
    expect(calls[0]).toMatchObject({ phase: 'archive', limit: 10 });
    expect(calls[1]).toMatchObject({ phase: 'purge', limit: 10 });
  });

  it('keeps draining while a batch comes back full', async () => {
    let remaining = 25;
    const retention = createTelemetryRetention({
      archiveHot: async () => {
        const take = Math.min(10, remaining);
        remaining -= take;
        return take;
      },
      purgeCold: async () => 0,
      hotDays: 90,
      coldDays: 365,
      batchSize: 10,
      now: () => NOW,
    });

    const result = await retention.run();
    expect(result.archived).toBe(25);
    expect(result.moreWork).toBe(true);
  });

  it('still purges when archiving fails', async () => {
    const errors: unknown[] = [];
    let purged = 0;
    const retention = createTelemetryRetention({
      archiveHot: async () => {
        throw new Error('archive down');
      },
      purgeCold: async () => {
        purged += 1;
        return 0;
      },
      hotDays: 90,
      coldDays: 365,
      onError: (error) => errors.push(error),
      now: () => NOW,
    });

    const result = await retention.run();
    expect(errors).toHaveLength(1);
    expect(result.archived).toBe(0);
    expect(purged).toBe(1);
  });

  it('refuses a cold window shorter than the hot window', () => {
    expect(() =>
      createTelemetryRetention({
        archiveHot: async () => 0,
        purgeCold: async () => 0,
        hotDays: 365,
        coldDays: 90,
      }),
    ).toThrow(/coldDays must exceed hotDays/);
  });
});
