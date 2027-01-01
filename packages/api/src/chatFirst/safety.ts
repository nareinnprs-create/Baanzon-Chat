/**
 * Safety rails shared by the chat-first execute route and tool instances:
 * per-user rate limiting, a hard output cap, HMAC approval tokens and a
 * best-effort audit trail with PII-redacted previews.
 */

import { logger } from '@librechat/data-schemas';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { redactPII } from '~/india/core/trust';

export const MAX_TOOL_OUTPUT_CHARS = 100_000;
export const CHAT_FIRST_AUDIT_KIND = 'chat_first_audit_log';
export const APPROVAL_TOKEN_TTL_MS = 5 * 60_000;

export interface RateLimitDecision {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterMs: number;
}

export interface RateLimiter {
  check(userId: string, now?: number): RateLimitDecision;
  reset(): void;
}

export interface RedisRateLimiter extends RateLimiter {
  /** Shared-store check used when `USE_REDIS` is enabled; falls back locally on error. */
  checkAsync(userId: string, now?: number): Promise<RateLimitDecision>;
}

export interface RedisRateLimiterClient {
  incr(key: string): Promise<number>;
  pexpire(key: string, ms: number): Promise<number | unknown>;
  pttl(key: string): Promise<number>;
}

/**
 * Redis-backed sliding fixed-window limiter for chat-first execute. Uses
 * INCR + PEXPIRE so limits hold across replicas when `USE_REDIS` is enabled;
 * any Redis error falls back to the in-process limiter rather than failing open.
 */
export function createRedisChatFirstRateLimiter(
  options: RateLimiterOptions & {
    redis?: RedisRateLimiterClient | null;
    prefix?: string;
  },
): RedisRateLimiter {
  const local = createChatFirstRateLimiter(options);
  const prefix = options.prefix ?? 'chatFirst:execute:';
  const redis = options.redis ?? null;

  async function checkAsync(userId: string, now = Date.now()): Promise<RateLimitDecision> {
    if (!redis) {
      return local.check(userId, now);
    }
    const key = String(userId || 'anonymous');
    try {
      const redisKey = `${prefix}${key}:${Math.floor(now / options.windowMs)}`;
      const count = await redis.incr(redisKey);
      let ttl = await redis.pttl(redisKey);
      if (ttl < 0) {
        await redis.pexpire(redisKey, options.windowMs);
        ttl = options.windowMs;
      }
      if (count > options.limit) {
        return {
          allowed: false,
          limit: options.limit,
          remaining: 0,
          retryAfterMs: Math.max(0, ttl),
        };
      }
      return {
        allowed: true,
        limit: options.limit,
        remaining: Math.max(0, options.limit - count),
        retryAfterMs: 0,
      };
    } catch (error) {
      logger.warn('[chatFirst] Redis rate limiter unavailable, using local bucket:', error);
      return local.check(userId, now);
    }
  }

  return {
    check: (userId, now) => local.check(userId, now),
    checkAsync,
    reset: () => local.reset(),
  };
}

export interface RateLimiterOptions {
  limit: number;
  windowMs: number;
  maxUsers?: number;
}

/**
 * In-memory sliding-window limiter keyed by user id.
 *
 * Limits are per process: a restart clears them and each replica (or blue-green
 * slot) keeps its own counter, so N replicas allow up to N x limit. That is
 * acceptable for the current single-pod / single-active-slot deployment. Before
 * running multiple API replicas concurrently, move the counter to a shared store
 * (e.g. Redis sliding window via INCR + ZREMRANGEBYSCORE or a Lua script); that
 * needs an async `check`, so it is an explicit interface change rather than a
 * drop-in store swap.
 */
export function createChatFirstRateLimiter({
  limit,
  windowMs,
  maxUsers = 10_000,
}: RateLimiterOptions): RateLimiter {
  const buckets = new Map<string, number[]>();

  return {
    check(userId: string, now = Date.now()): RateLimitDecision {
      const key = String(userId || 'anonymous');
      const cutoff = now - windowMs;
      const timestamps = (buckets.get(key) ?? []).filter((stamp) => stamp > cutoff);
      if (timestamps.length >= limit) {
        buckets.set(key, timestamps);
        return {
          allowed: false,
          limit,
          remaining: 0,
          retryAfterMs: Math.max(0, (timestamps[0] ?? now) + windowMs - now),
        };
      }
      timestamps.push(now);
      buckets.set(key, timestamps);
      if (buckets.size > maxUsers) {
        for (const [entry, stamps] of buckets) {
          if (stamps.length === 0 || stamps[stamps.length - 1] <= cutoff) {
            buckets.delete(entry);
          }
          if (buckets.size <= maxUsers) {
            break;
          }
        }
      }
      return {
        allowed: true,
        limit,
        remaining: Math.max(0, limit - timestamps.length),
        retryAfterMs: 0,
      };
    },
    reset() {
      buckets.clear();
    },
  };
}

export interface ApprovalTokenBinding {
  userId: string;
  toolId: string;
  toolName: string;
  input: unknown;
}

export interface CreateApprovalTokenParams extends ApprovalTokenBinding {
  now?: number;
  ttlMs?: number;
}

export interface ApprovalTokenResult {
  token: string;
  expiresAt: number;
}

export type ApprovalTokenVerification =
  | { ok: true; expiresAt: number }
  | {
      ok: false;
      code: 'APPROVAL_INVALID' | 'APPROVAL_EXPIRED' | 'APPROVAL_UNAVAILABLE';
      error: string;
    };

interface ApprovalTokenPayload {
  v: 1;
  uid: string;
  tid: string;
  tn: string;
  ih: string;
  iat: number;
  exp: number;
}

const APPROVAL_SECRET_PREFIX = 'baanzon:chat-first-approval:v1:';
let processFallbackSecret: Buffer | null = null;
let warnedMissingApprovalSecret = false;

/**
 * Secret resolution order: CHAT_FIRST_APPROVAL_SECRET; in production the
 * explicit secret is mandatory (fail closed). Outside production it falls back
 * to a domain-separated derivation from JWT_SECRET or CREDENTIALS_KEY/CREDS_KEY,
 * then a random process-local key so local development needs no config.
 */
function getApprovalSecret(): Buffer | null {
  const explicit = process.env.CHAT_FIRST_APPROVAL_SECRET?.trim();
  if (explicit) {
    return createHash('sha256').update(`${APPROVAL_SECRET_PREFIX}explicit:${explicit}`).digest();
  }
  if (!warnedMissingApprovalSecret) {
    warnedMissingApprovalSecret = true;
    logger.warn(
      '[chatFirst] CHAT_FIRST_APPROVAL_SECRET is not set; approval tokens are unavailable in production and fall back to a derived or process-local key otherwise. Set CHAT_FIRST_APPROVAL_SECRET.',
    );
  }
  if (process.env.NODE_ENV === 'production') {
    return null;
  }
  const jwt = process.env.JWT_SECRET?.trim();
  if (jwt) {
    return createHash('sha256').update(`${APPROVAL_SECRET_PREFIX}jwt:${jwt}`).digest();
  }
  const credentials = (process.env.CREDENTIALS_KEY || process.env.CREDS_KEY)?.trim();
  if (credentials) {
    return createHash('sha256').update(`${APPROVAL_SECRET_PREFIX}creds:${credentials}`).digest();
  }
  if (!processFallbackSecret) {
    processFallbackSecret = randomBytes(32);
  }
  return processFallbackSecret;
}

function canonicalJson(value: unknown): string {
  if (value === null || value === undefined) {
    return 'null';
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? JSON.stringify(value) : 'null';
  }
  if (typeof value === 'string' || typeof value === 'boolean') {
    return JSON.stringify(value);
  }
  if (typeof value === 'bigint') {
    return JSON.stringify(value.toString());
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record)
      .filter((key) => record[key] !== undefined)
      .sort();
    return `{${keys
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(String(value));
}

/** Stable SHA-256 of a tool input regardless of object key order. */
export function hashApprovalInput(input: unknown): string {
  return createHash('sha256').update(canonicalJson(input)).digest('hex');
}

function signApprovalPayload(encodedPayload: string, secret: Buffer): string {
  return createHmac('sha256', secret).update(encodedPayload).digest('base64url');
}

export function createApprovalToken(params: CreateApprovalTokenParams): ApprovalTokenResult {
  const secret = getApprovalSecret();
  if (!secret) {
    const error = new Error('Approval signing secret is not configured') as Error & {
      code?: string;
    };
    error.code = 'APPROVAL_UNAVAILABLE';
    throw error;
  }
  const now = params.now ?? Date.now();
  const ttlMs = params.ttlMs && params.ttlMs > 0 ? params.ttlMs : APPROVAL_TOKEN_TTL_MS;
  const payload: ApprovalTokenPayload = {
    v: 1,
    uid: String(params.userId ?? ''),
    tid: String(params.toolId ?? ''),
    tn: String(params.toolName ?? ''),
    ih: hashApprovalInput(params.input),
    iat: now,
    exp: now + ttlMs,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = signApprovalPayload(encodedPayload, secret);
  return { token: `${encodedPayload}.${signature}`, expiresAt: payload.exp };
}

export function verifyApprovalToken(
  token: unknown,
  expected: ApprovalTokenBinding,
  options: { now?: number } = {},
): ApprovalTokenVerification {
  const invalid: ApprovalTokenVerification = {
    ok: false,
    code: 'APPROVAL_INVALID',
    error: 'Approval token is missing or invalid.',
  };
  const secret = getApprovalSecret();
  if (!secret) {
    return {
      ok: false,
      code: 'APPROVAL_UNAVAILABLE',
      error: 'Approval signing secret is not configured.',
    };
  }
  if (typeof token !== 'string' || !token) {
    return invalid;
  }
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return invalid;
  }
  const [encodedPayload, providedSignature] = parts;
  const expectedSignature = signApprovalPayload(encodedPayload, secret);
  const providedBuffer = Buffer.from(providedSignature, 'base64url');
  const expectedBuffer = Buffer.from(expectedSignature, 'base64url');
  if (
    providedBuffer.length !== expectedBuffer.length ||
    !timingSafeEqual(providedBuffer, expectedBuffer)
  ) {
    return invalid;
  }
  let payload: ApprovalTokenPayload;
  try {
    const parsed: unknown = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'));
    if (parsed == null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return invalid;
    }
    payload = parsed as ApprovalTokenPayload;
  } catch {
    return invalid;
  }
  if (
    payload.v !== 1 ||
    typeof payload.uid !== 'string' ||
    typeof payload.tid !== 'string' ||
    typeof payload.tn !== 'string' ||
    typeof payload.ih !== 'string' ||
    typeof payload.exp !== 'number'
  ) {
    return invalid;
  }
  if (
    payload.uid !== String(expected.userId ?? '') ||
    payload.tid !== String(expected.toolId ?? '') ||
    payload.tn !== String(expected.toolName ?? '') ||
    payload.ih !== hashApprovalInput(expected.input)
  ) {
    return invalid;
  }
  const now = options.now ?? Date.now();
  if (now >= payload.exp) {
    return {
      ok: false,
      code: 'APPROVAL_EXPIRED',
      error: 'Approval token has expired. Request approval again.',
    };
  }
  return { ok: true, expiresAt: payload.exp };
}

/**
 * Cap a tool result at MAX_TOOL_OUTPUT_CHARS while keeping it parseable JSON
 * whenever the input was JSON, so result cards can still render it.
 */
export function capToolResult(value: unknown, maxChars: number = MAX_TOOL_OUTPUT_CHARS): string {
  let text: string;
  if (typeof value === 'string') {
    text = value;
  } else {
    try {
      text = JSON.stringify(value) ?? '';
    } catch {
      text = String(value);
    }
  }
  if (text.length <= maxChars) {
    return text;
  }
  try {
    const parsed: unknown = JSON.parse(text);
    if (parsed != null && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const source = parsed as Record<string, unknown>;
      const capped: Record<string, unknown> = {};
      for (const key of [
        'ok',
        'toolId',
        'toolName',
        'title',
        'url',
        'code',
        'error',
        'runId',
        'status',
        'approval',
        'pendingApproval',
        'clientAction',
        'oauth_url',
        'oauthUrl',
        'action',
      ]) {
        if (source[key] !== undefined) {
          capped[key] = source[key];
        }
      }
      capped.summary =
        typeof source.summary === 'string'
          ? source.summary.slice(0, 2000)
          : 'Result was truncated because it exceeded the output size limit.';
      capped.truncated = true;
      const dataText = source.data === undefined ? '' : JSON.stringify(source.data);
      const remaining = Math.max(500, maxChars - JSON.stringify(capped).length - 200);
      capped.data = { truncated: true, preview: dataText.slice(0, remaining) };
      const out = JSON.stringify(capped);
      if (out.length <= maxChars) {
        return out;
      }
      capped.data = { truncated: true };
      return JSON.stringify(capped).slice(0, maxChars);
    }
  } catch {
    // Non-JSON output falls through to a plain slice below.
  }
  const suffix = '\n...[truncated]';
  return `${text.slice(0, Math.max(0, maxChars - suffix.length))}${suffix}`;
}

export interface ChatFirstAuditEntry {
  userId: string;
  source: 'execute' | 'tool';
  toolId?: string;
  toolName?: string;
  ok: boolean;
  code?: string;
  status?: number;
  durationMs?: number;
  conversationId?: string;
  role?: string;
  promptPreview?: string;
}

export interface ChatFirstAuditDeps {
  logger?: { info?: (...args: unknown[]) => void; warn?: (...args: unknown[]) => void };
  persist?: (
    userId: string,
    kind: string,
    data: Record<string, unknown>,
  ) => Promise<unknown> | unknown;
}

/** Structured log + best-effort persistence; auditing never fails the tool call. */
export async function recordChatFirstAudit(
  deps: ChatFirstAuditDeps,
  entry: ChatFirstAuditEntry,
): Promise<void> {
  const payload = {
    ...entry,
    // Redact before slicing so a value cut at the boundary cannot leak half a PII token.
    promptPreview: entry.promptPreview
      ? redactPII(entry.promptPreview).text.slice(0, 300)
      : undefined,
    createdAt: new Date().toISOString(),
  };
  try {
    deps.logger?.info?.('[chatFirst] audit', payload);
  } catch {
    // Logging must never break execution.
  }
  if (deps.persist) {
    try {
      await deps.persist(entry.userId, CHAT_FIRST_AUDIT_KIND, payload);
    } catch (error) {
      try {
        deps.logger?.warn?.('[chatFirst] audit persistence failed', error);
      } catch {
        // Ignore secondary logging failures.
      }
    }
  }
}
