import { logger } from '@librechat/data-schemas';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { sendOpenAIError } from './errors';

export const PUBLIC_API_SCOPES = [
  '*',
  'models',
  'chat',
  'files',
  'webhooks',
  'batches',
  'usage',
] as const;

export type PublicApiScope = (typeof PUBLIC_API_SCOPES)[number];

export interface PublicApiKeyValidation {
  userId: string | { toString(): string };
  keyId: string | { toString(): string };
  scopes?: string[];
}

export interface PublicApiUserRecord {
  _id?: unknown;
  id?: string;
  role?: string;
  tenantId?: string;
  [key: string]: unknown;
}

export interface PublicApiAuthDeps {
  validateAgentApiKey: (apiKey: string) => Promise<PublicApiKeyValidation | null>;
  findUser: (query: {
    _id: string | { toString(): string };
  }) => Promise<PublicApiUserRecord | null>;
  isPrincipalActive?: (userId: string) => Promise<boolean>;
  recordUsage?: (input: {
    userId: string;
    key: string;
    value: number;
    unit?: string;
    metadata?: Record<string, unknown>;
  }) => Promise<unknown>;
}

export interface PublicApiRequest extends Request {
  user?: PublicApiUserRecord & { id: string };
  apiKeyId?: string;
  apiKeyScopes?: string[];
}

export interface RateLimitOptions {
  windowMs?: number;
  maxRequests?: number;
  now?: () => number;
  /**
   * Shared store hook (Redis when `USE_REDIS`). When supplied it replaces the
   * in-process bucket counter so limits hold across replicas. Rejections/errors
   * fall back to the local limiter rather than failing requests open.
   */
  consume?: (
    key: string,
    options: { windowMs: number; maxRequests: number },
  ) => Promise<RateLimiterResult | null>;
}

export interface RateLimiterResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: number;
}

export interface RedisRateClient {
  incr(key: string): Promise<number>;
  pttl(key: string): Promise<number>;
  pexpire(key: string, ms: number): Promise<number | unknown>;
  on?(event: string, listener: (...args: unknown[]) => void): unknown;
}

/**
 * Redis fixed-window limiter (INCR + PEXPIRE). Returns null when the shared
 * store is unavailable so the caller falls back to the in-memory bucket.
 */
export function createRedisRateLimitConsumer(
  client: RedisRateClient | null | undefined,
  prefix = 'publicApi:rate:',
): NonNullable<RateLimitOptions['consume']> {
  return async (key, { windowMs, maxRequests }) => {
    if (!client) {
      return null;
    }
    try {
      const redisKey = `${prefix}${key}`;
      const count = await client.incr(redisKey);
      let ttl = await client.pttl(redisKey);
      if (ttl < 0) {
        await client.pexpire(redisKey, windowMs);
        ttl = windowMs;
      }
      return {
        allowed: count <= maxRequests,
        limit: maxRequests,
        remaining: Math.max(0, maxRequests - count),
        resetAt: Date.now() + Math.max(0, ttl),
      };
    } catch (error) {
      logger.warn('[publicApi] Redis rate limiter unavailable, using local bucket:', error);
      return null;
    }
  };
}

export function normalizeScopes(scopes?: string[] | null): string[] {
  if (!Array.isArray(scopes) || scopes.length === 0) {
    return ['*'];
  }
  return scopes.filter((scope): scope is string => typeof scope === 'string' && scope.length > 0);
}

export function hasScope(scopes: string[] | undefined, required: string): boolean {
  const normalized = normalizeScopes(scopes);
  return normalized.includes('*') || normalized.includes(required);
}

export function validateScopesInput(input: unknown): string[] | null {
  if (input === undefined || input === null) {
    return ['*'];
  }
  if (!Array.isArray(input) || input.length === 0) {
    return null;
  }
  const allowed = new Set<string>(PUBLIC_API_SCOPES);
  const scopes = new Set<string>();
  for (const value of input) {
    if (typeof value !== 'string' || !allowed.has(value)) {
      return null;
    }
    scopes.add(value);
  }
  return [...scopes];
}

export function createRateLimiter(options: RateLimitOptions = {}) {
  const windowMs = options.windowMs ?? 60_000;
  const maxRequests = options.maxRequests ?? 120;
  const now = options.now ?? (() => Date.now());
  const buckets = new Map<string, { count: number; resetAt: number }>();

  function consume(key: string): RateLimiterResult {
    const current = now();
    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= current) {
      bucket = { count: 0, resetAt: current + windowMs };
      buckets.set(key, bucket);
    }
    bucket.count += 1;
    if (buckets.size > 10_000) {
      for (const [bucketKey, value] of buckets) {
        if (value.resetAt <= current) {
          buckets.delete(bucketKey);
        }
      }
    }
    return {
      allowed: bucket.count <= maxRequests,
      limit: maxRequests,
      remaining: Math.max(0, maxRequests - bucket.count),
      resetAt: bucket.resetAt,
    };
  }

  function reset(): void {
    buckets.clear();
  }

  return { consume, reset };
}

function bearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string' || !header.startsWith('Bearer ')) {
    return null;
  }
  return header.slice(7).trim();
}

export function createPublicApiAuth(
  deps: PublicApiAuthDeps,
  options: RateLimitOptions = {},
): RequestHandler {
  const limiter = createRateLimiter(options);

  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const apiKey = bearerToken(req);
    if (!apiKey) {
      sendOpenAIError(
        res,
        401,
        'Missing or invalid Authorization header. Expected: Bearer <api_key>',
        'invalid_request_error',
        'missing_api_key',
      );
      return;
    }

    try {
      const validation = await deps.validateAgentApiKey(apiKey);
      if (!validation) {
        sendOpenAIError(res, 401, 'Invalid API key', 'invalid_request_error', 'invalid_api_key');
        return;
      }

      const userId = validation.userId.toString();
      const keyId = validation.keyId.toString();
      const [user, principalActive] = await Promise.all([
        deps.findUser({ _id: validation.userId }),
        deps.isPrincipalActive ? deps.isPrincipalActive(userId) : Promise.resolve(true),
      ]);

      if (!user) {
        sendOpenAIError(
          res,
          401,
          'User not found for this API key',
          'invalid_request_error',
          'invalid_api_key',
        );
        return;
      }
      if (!principalActive) {
        sendOpenAIError(
          res,
          409,
          'Account deletion is in progress',
          'invalid_request_error',
          'account_deletion_in_progress',
        );
        return;
      }

      const windowMs = options.windowMs ?? 60_000;
      const maxRequests = options.maxRequests ?? 120;
      let rate: RateLimiterResult | null = null;
      if (options.consume) {
        try {
          rate = await options.consume(keyId, { windowMs, maxRequests });
        } catch (error) {
          logger.warn('[publicApi] shared rate limiter failed, using local bucket:', error);
        }
      }
      if (rate == null) {
        rate = limiter.consume(keyId);
      }
      res.setHeader('X-RateLimit-Limit', String(rate.limit));
      res.setHeader('X-RateLimit-Remaining', String(rate.remaining));
      res.setHeader('X-RateLimit-Reset', String(Math.ceil(rate.resetAt / 1000)));
      if (!rate.allowed) {
        res.setHeader(
          'Retry-After',
          String(Math.max(1, Math.ceil((rate.resetAt - Date.now()) / 1000))),
        );
        sendOpenAIError(
          res,
          429,
          'Rate limit exceeded. Please retry later.',
          'rate_limit_error',
          'rate_limit_exceeded',
        );
        return;
      }

      const publicReq = req as PublicApiRequest;
      publicReq.user = {
        ...user,
        id: (user._id ?? user.id)?.toString() ?? userId,
      } as PublicApiUserRecord & { id: string };
      publicReq.apiKeyId = keyId;
      publicReq.apiKeyScopes = normalizeScopes(validation.scopes);

      if (deps.recordUsage) {
        void Promise.resolve(
          deps.recordUsage({
            userId,
            key: 'public_api.requests',
            value: 1,
            unit: 'request',
            metadata: {
              path: req.path,
              method: req.method,
              apiKeyId: keyId,
            },
          }),
        ).catch((error) => logger.error('[publicApi] Failed to record request usage:', error));
      }

      next();
    } catch (error) {
      logger.error('[publicApi] Error authenticating API key:', error);
      sendOpenAIError(
        res,
        500,
        'Internal server error during authentication',
        'server_error',
        'internal_error',
      );
    }
  };
}

export function requirePublicApiScope(scope: PublicApiScope): RequestHandler {
  return (req: Request, res: Response, next: NextFunction): void => {
    const publicReq = req as PublicApiRequest;
    if (!publicReq.user) {
      sendOpenAIError(
        res,
        401,
        'Authentication required',
        'invalid_request_error',
        'missing_api_key',
      );
      return;
    }
    if (!hasScope(publicReq.apiKeyScopes, scope)) {
      sendOpenAIError(
        res,
        403,
        `API key is missing required scope: ${scope}`,
        'permission_error',
        'insufficient_scope',
      );
      return;
    }
    next();
  };
}
