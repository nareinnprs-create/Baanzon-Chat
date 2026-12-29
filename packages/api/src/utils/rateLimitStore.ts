/**
 * Shared fixed-window rate-limit store. Uses Redis (INCR + PEXPIRE) when a
 * client is supplied so limits hold across replicas; falls back to a bounded
 * in-memory map when Redis is absent or errors, so a Redis outage degrades to
 * per-process enforcement instead of disabling abuse controls.
 */

import type { NextFunction, Request, Response } from 'express';

export interface RateLimitRedisClient {
  incr(key: string): Promise<number> | number;
  pexpire?(key: string, ms: number): Promise<number> | number;
  expire?(key: string, seconds: number): Promise<number> | number;
  pttl?(key: string): Promise<number> | number;
  del?(key: string): Promise<number> | number;
}

export interface SharedRateLimitDecision {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterMs: number;
}

export interface SharedRateLimitOptions {
  limit: number;
  windowMs: number;
  /** Key namespace, e.g. `marketplace:agent:review`. */
  prefix?: string;
  redis?: RateLimitRedisClient | null;
  now?: () => number;
  /** Cap on in-memory keys before stale entries are pruned; defaults to 50k. */
  maxKeys?: number;
  logger?: { warn?: (...args: unknown[]) => void };
}

export interface SharedRateLimiter {
  check(key: string): Promise<SharedRateLimitDecision>;
  reset(key?: string): void;
  isUsingRedis(): boolean;
}

interface MemoryBucket {
  count: number;
  resetAt: number;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function createSharedRateLimitStore(options: SharedRateLimitOptions): SharedRateLimiter {
  const limit =
    Number.isFinite(options.limit) && options.limit > 0 ? Math.floor(options.limit) : 60;
  const windowMs =
    Number.isFinite(options.windowMs) && options.windowMs > 0
      ? Math.floor(options.windowMs)
      : 60_000;
  const prefix = options.prefix?.trim() || 'rate-limit';
  const now = options.now ?? (() => Date.now());
  const maxKeys = options.maxKeys != null && options.maxKeys > 0 ? options.maxKeys : 50_000;
  const redis = options.redis ?? null;
  const buckets = new Map<string, MemoryBucket>();
  let warnedRedisFailure = false;

  function prune(nowMs: number): void {
    if (buckets.size <= maxKeys) {
      return;
    }
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= nowMs) {
        buckets.delete(key);
      }
      if (buckets.size <= maxKeys) {
        break;
      }
    }
    // Still too many live keys: drop the oldest insertion order entries.
    while (buckets.size > maxKeys) {
      const oldest = buckets.keys().next().value;
      if (oldest === undefined) {
        break;
      }
      buckets.delete(oldest);
    }
  }

  function checkMemory(key: string): SharedRateLimitDecision {
    const nowMs = now();
    const existing = buckets.get(key);
    if (existing == null || existing.resetAt <= nowMs) {
      buckets.set(key, { count: 1, resetAt: nowMs + windowMs });
      prune(nowMs);
      return {
        allowed: true,
        limit,
        remaining: Math.max(0, limit - 1),
        retryAfterMs: 0,
      };
    }
    existing.count += 1;
    const allowed = existing.count <= limit;
    return {
      allowed,
      limit,
      remaining: Math.max(0, limit - existing.count),
      retryAfterMs: allowed ? 0 : Math.max(0, existing.resetAt - nowMs),
    };
  }

  async function checkRedis(key: string): Promise<SharedRateLimitDecision> {
    if (redis == null) {
      throw new Error('Redis client not configured');
    }
    const redisKey = `${prefix}:${key}`;
    const count = Number(await redis.incr(redisKey));
    if (!Number.isFinite(count)) {
      throw new Error('Redis INCR returned a non-numeric value');
    }
    if (count === 1) {
      if (typeof redis.pexpire === 'function') {
        await redis.pexpire(redisKey, windowMs);
      } else if (typeof redis.expire === 'function') {
        await redis.expire(redisKey, Math.max(1, Math.ceil(windowMs / 1000)));
      }
    }
    let ttlMs = windowMs;
    if (typeof redis.pttl === 'function') {
      const ttl = Number(await redis.pttl(redisKey));
      if (Number.isFinite(ttl) && ttl > 0) {
        ttlMs = ttl;
      }
    }
    const allowed = count <= limit;
    return {
      allowed,
      limit,
      remaining: Math.max(0, limit - count),
      retryAfterMs: allowed ? 0 : ttlMs,
    };
  }

  return {
    async check(key: string): Promise<SharedRateLimitDecision> {
      const normalizedKey = String(key || 'anonymous');
      if (redis != null) {
        try {
          return await checkRedis(normalizedKey);
        } catch (error) {
          if (!warnedRedisFailure) {
            warnedRedisFailure = true;
            options.logger?.warn?.(
              `[rate-limit] Redis check failed for ${prefix}; using in-memory fallback`,
              { error: errorMessage(error) },
            );
          }
        }
      }
      return checkMemory(normalizedKey);
    },
    reset(key?: string) {
      if (key === undefined) {
        buckets.clear();
        return;
      }
      buckets.delete(String(key));
    },
    isUsingRedis() {
      return redis != null;
    },
  };
}

/** Express middleware wrapper around a {@link SharedRateLimiter}. */
export function createSharedRateLimitMiddleware(
  limiter: SharedRateLimiter,
  keyResolver: (req: Request) => string,
) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void | Response> => {
    const decision = await limiter.check(keyResolver(req));
    if (decision.allowed) {
      next();
      return;
    }
    const retryAfterSec = Math.max(1, Math.ceil(decision.retryAfterMs / 1000));
    res.setHeader?.('Retry-After', String(retryAfterSec));
    return res.status(429).json({
      error: 'Too many requests',
      code: 'rate_limited',
      retryAfterMs: decision.retryAfterMs,
    });
  };
}
