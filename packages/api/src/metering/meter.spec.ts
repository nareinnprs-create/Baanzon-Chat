import type { TPlanLimits } from 'librechat-data-provider';
import { createMeter, windowReset, windowStart } from './meter';

const limits = (overrides: Partial<TPlanLimits> = {}): TPlanLimits =>
  ({
    tokens: -1,
    storage: -1,
    voice: -1,
    media: -1,
    search: -1,
    agentCompute: -1,
    workflowExecutions: -1,
    ...overrides,
  }) as TPlanLimits;

describe('window boundaries', () => {
  it('starts a day window at midnight and resets at the next midnight', () => {
    const now = new Date(2026, 11, 3, 15, 42, 11);
    expect(windowStart(now, 'day')).toEqual(new Date(2026, 11, 3, 0, 0, 0, 0));
    expect(windowReset(now, 'day')).toEqual(new Date(2026, 11, 4, 0, 0, 0, 0));
  });

  it('starts a month window on the first and resets on the next first', () => {
    const now = new Date(2026, 11, 15, 9, 0, 0);
    expect(windowStart(now, 'month')).toEqual(new Date(2026, 11, 1, 0, 0, 0, 0));
    expect(windowReset(now, 'month')).toEqual(new Date(2027, 0, 1, 0, 0, 0, 0));
  });

  it('rolls a December month window into the next year', () => {
    const now = new Date(2026, 11, 31, 23, 59, 0);
    expect(windowReset(now, 'month')).toEqual(new Date(2027, 0, 1, 0, 0, 0, 0));
  });
});

describe('meter.check', () => {
  const now = () => new Date(2026, 11, 3, 12, 0, 0);

  it('reports unlimited without touching usage when the resource is uncapped', async () => {
    let summed = 0;
    const meter = createMeter({
      sumUsage: async () => {
        summed += 1;
        return 5;
      },
      limitsFor: () => limits(),
      now,
    });

    const result = await meter.check({ userId: 'u1', plan: 'free', resource: 'media' });
    expect(result.allowed).toBe(true);
    expect(result.limit).toBe(-1);
    expect(summed).toBe(0);
  });

  it('allows while under the cap and reports the remainder', async () => {
    const meter = createMeter({
      sumUsage: async () => 3,
      limitsFor: () => limits({ media: 10 }),
      now,
    });

    const result = await meter.check({ userId: 'u1', plan: 'pro', resource: 'media' });
    expect(result).toMatchObject({ allowed: true, used: 3, limit: 10, remaining: 7 });
  });

  it('denies at the cap rather than past it', async () => {
    const meter = createMeter({
      sumUsage: async () => 10,
      limitsFor: () => limits({ media: 10 }),
      now,
    });

    const result = await meter.check({ userId: 'u1', plan: 'pro', resource: 'media' });
    expect(result.allowed).toBe(false);
    expect(result.remaining).toBe(0);
  });

  it('clamps a negative remainder instead of reporting a negative budget', async () => {
    const meter = createMeter({
      sumUsage: async () => 14,
      limitsFor: () => limits({ media: 10 }),
      now,
    });

    const result = await meter.check({ userId: 'u1', plan: 'pro', resource: 'media' });
    expect(result.remaining).toBe(0);
  });

  it('sums from the start of the requested window', async () => {
    let seenFrom: Date | null = null;
    const meter = createMeter({
      sumUsage: async ({ from }) => {
        seenFrom = from;
        return 0;
      },
      limitsFor: () => limits({ search: 5 }),
      now,
    });

    await meter.check({ userId: 'u1', plan: 'pro', resource: 'search', window: 'day' });
    expect(seenFrom).toEqual(new Date(2026, 11, 3, 0, 0, 0, 0));
  });
});
