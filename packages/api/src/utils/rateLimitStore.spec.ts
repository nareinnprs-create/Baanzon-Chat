import { createSharedRateLimitStore } from './rateLimitStore';

describe('createSharedRateLimitStore', () => {
  it('enforces a fixed window in memory and resets after the window', async () => {
    let now = 1_000;
    const limiter = createSharedRateLimitStore({
      limit: 2,
      windowMs: 1_000,
      prefix: 'test',
      now: () => now,
    });
    expect(limiter.isUsingRedis()).toBe(false);
    expect(await limiter.check('u1')).toMatchObject({ allowed: true, remaining: 1 });
    expect(await limiter.check('u1')).toMatchObject({ allowed: true, remaining: 0 });
    const denied = await limiter.check('u1');
    expect(denied).toMatchObject({ allowed: false, remaining: 0 });
    expect(denied.retryAfterMs).toBeGreaterThan(0);
    expect(await limiter.check('u2')).toMatchObject({ allowed: true });

    now = 2_000;
    expect(await limiter.check('u1')).toMatchObject({ allowed: true });
    limiter.reset();
    expect(await limiter.check('u1')).toMatchObject({ allowed: true });
  });

  it('uses Redis INCR/PEXPIRE/PTTL when a client is supplied', async () => {
    const store = new Map<string, { count: number; ttl: number }>();
    const redis = {
      async incr(key: string) {
        const row = store.get(key) ?? { count: 0, ttl: 0 };
        row.count += 1;
        store.set(key, row);
        return row.count;
      },
      async pexpire(key: string, ms: number) {
        const row = store.get(key);
        if (row) row.ttl = ms;
        return 1;
      },
      async pttl(key: string) {
        return store.get(key)?.ttl ?? -2;
      },
    };
    const limiter = createSharedRateLimitStore({
      limit: 2,
      windowMs: 5_000,
      prefix: 'redis-test',
      redis,
    });
    expect(limiter.isUsingRedis()).toBe(true);
    expect(await limiter.check('u1')).toMatchObject({ allowed: true, remaining: 1 });
    expect(store.get('redis-test:u1')).toEqual({ count: 1, ttl: 5_000 });
    expect(await limiter.check('u1')).toMatchObject({ allowed: true, remaining: 0 });
    const denied = await limiter.check('u1');
    expect(denied).toMatchObject({ allowed: false, remaining: 0, retryAfterMs: 5_000 });
  });

  it('falls back to in-memory enforcement when Redis errors', async () => {
    const warn = jest.fn();
    const redis = {
      async incr() {
        throw new Error('redis down');
      },
    };
    const limiter = createSharedRateLimitStore({
      limit: 1,
      windowMs: 60_000,
      prefix: 'fallback',
      redis,
      logger: { warn },
    });
    expect(await limiter.check('u1')).toMatchObject({ allowed: true });
    expect(await limiter.check('u1')).toMatchObject({ allowed: false });
    expect(warn).toHaveBeenCalledTimes(1);
  });
});
