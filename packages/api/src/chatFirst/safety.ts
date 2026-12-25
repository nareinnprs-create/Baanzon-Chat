/**
 * Safety rails shared by the chat-first execute route and tool instances:
 * per-user rate limiting, a hard output cap and a best-effort audit trail.
 */

export const MAX_TOOL_OUTPUT_CHARS = 100_000;
export const CHAT_FIRST_AUDIT_KIND = 'chat_first_audit_log';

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

export interface RateLimiterOptions {
  limit: number;
  windowMs: number;
  maxUsers?: number;
}

/** In-memory sliding-window limiter keyed by user id. */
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
    promptPreview: entry.promptPreview ? entry.promptPreview.slice(0, 300) : undefined,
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
