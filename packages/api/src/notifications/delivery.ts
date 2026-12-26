import { logger as defaultLogger } from '@librechat/data-schemas';
import type { NotificationPrefs } from './preferences';
import type { NotificationDataSource } from './types';
import type { NotificationDigest } from './digest';
import { buildNotificationDigest } from './digest';
import { serializeNotification } from './service';
import { isDigestDue } from './preferences';

/** Outcome of one delivery attempt. `not_configured` means no transport was wired. */
export type DigestDeliveryStatus =
  | 'sent'
  | 'dry_run'
  | 'not_configured'
  | 'not_due'
  | 'empty'
  | 'failed';

export interface DigestRecipient {
  id: string;
  name?: string;
  email?: string;
}

export interface DigestDeliveryMessage {
  userId: string;
  recipient?: DigestRecipient;
  digest: NotificationDigest;
  subject: string;
  text: string;
}

/**
 * Injected transport (email, push, ...). Resolve `false` or throw when the
 * message did not actually leave the system; only a successful send marks
 * `digestLastSentAt`.
 */
export interface DigestSender {
  channel?: string;
  send: (message: DigestDeliveryMessage) => Promise<boolean | void>;
}

export interface DigestCandidate extends DigestRecipient {
  notificationPrefs?: NotificationPrefs | null;
}

export interface DigestDeliveryResult {
  userId: string;
  delivery: DigestDeliveryStatus;
  due: boolean;
  digest: NotificationDigest | null;
  markedSent: boolean;
  channel?: string;
  error?: string;
}

export interface DigestPassResult {
  dryRun: boolean;
  /** True when another replica or concurrent pass already held the scheduler lock. */
  locked: boolean;
  candidates: number;
  sent: number;
  wouldSend: number;
  notConfigured: number;
  notDue: number;
  empty: number;
  failed: number;
  results: DigestDeliveryResult[];
}

export interface DigestDeliveryLogger {
  error: (...args: unknown[]) => void;
  warn?: (...args: unknown[]) => void;
}

/**
 * Cross-replica scheduler lock. `acquire` returns a non-empty token when this
 * replica won the pass and null when another replica holds it; `release` is
 * called with the same token after the pass finishes.
 */
export interface DigestLock {
  acquire: (key: string, ttlMs: number) => Promise<string | null>;
  release: (key: string, token: string) => Promise<unknown>;
}

export interface CreateDigestDeliveryDeps {
  notifications: NotificationDataSource;
  getPreferences: (userId: string) => Promise<NotificationPrefs | null>;
  /** Persists `digestLastSentAt`; called only after the sender succeeds. */
  markDigestSent: (userId: string, sentAt: Date) => Promise<unknown>;
  sender?: DigestSender | null;
  /** Candidate users with `digest: 'daily'`; needed only by `runDueDigests`. */
  listCandidates?: (limit?: number) => Promise<DigestCandidate[]>;
  /** Optional shared lock (Redis); without it an in-process guard still dedupes passes. */
  lock?: DigestLock | null;
  lockKey?: string;
  lockTtlMs?: number;
  now?: () => Date;
  logger?: DigestDeliveryLogger;
  maxUnread?: number;
}

export interface DeliverDueDigestOptions {
  now?: Date;
  dryRun?: boolean;
  recipient?: DigestRecipient;
}

export interface RunDueDigestsOptions {
  now?: Date;
  dryRun?: boolean;
  limit?: number;
}

export interface DigestDeliveryService {
  deliverDueDigest(
    userId: string,
    options?: DeliverDueDigestOptions,
  ): Promise<DigestDeliveryResult>;
  runDueDigests(options?: RunDueDigestsOptions): Promise<DigestPassResult>;
  isConfigured(): boolean;
}

const DEFAULT_MAX_UNREAD = 100;
const DEFAULT_CANDIDATE_LIMIT = 500;
const DEFAULT_LOCK_KEY = 'notifications:digest:lock';
const DEFAULT_LOCK_TTL_MS = 300_000;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Safe digest delivery: builds the same deterministic digest the preview shows
 * (`buildNotificationDigest`), requires an explicit sender, and records
 * `digestLastSentAt` only after the sender reports success. Dry-run computes the
 * same result without sending or writing anything.
 */
export function createDigestDelivery(deps: CreateDigestDeliveryDeps): DigestDeliveryService {
  const log = deps.logger ?? defaultLogger;
  const maxUnread =
    deps.maxUnread != null && Number.isFinite(deps.maxUnread) && deps.maxUnread > 0
      ? Math.floor(deps.maxUnread)
      : DEFAULT_MAX_UNREAD;
  const lockKey = deps.lockKey || DEFAULT_LOCK_KEY;
  const lockTtlMs =
    deps.lockTtlMs != null && Number.isFinite(deps.lockTtlMs) && deps.lockTtlMs > 0
      ? Math.floor(deps.lockTtlMs)
      : DEFAULT_LOCK_TTL_MS;
  /** Fail-safe single-process guard: always active, even with no shared lock. */
  let inProcessBusy = false;

  function isConfigured(): boolean {
    return deps.sender != null;
  }

  function emptySummary(dryRun: boolean, locked: boolean): DigestPassResult {
    return {
      dryRun,
      locked,
      candidates: 0,
      sent: 0,
      wouldSend: 0,
      notConfigured: 0,
      notDue: 0,
      empty: 0,
      failed: 0,
      results: [],
    };
  }

  async function withDigestLock(
    dryRun: boolean,
    run: () => Promise<DigestPassResult>,
  ): Promise<DigestPassResult> {
    if (inProcessBusy) {
      return emptySummary(dryRun, true);
    }
    inProcessBusy = true;
    let token: string | null = null;
    let external = false;
    try {
      if (deps.lock != null) {
        try {
          token = await deps.lock.acquire(lockKey, lockTtlMs);
          if (token == null || token === '') {
            return emptySummary(dryRun, true);
          }
          external = true;
        } catch (error) {
          log.warn?.(
            '[notifications] digest lock acquire failed; using in-process fallback:',
            error,
          );
        }
      }
      return await run();
    } finally {
      if (external && token != null && deps.lock != null) {
        try {
          await deps.lock.release(lockKey, token);
        } catch (error) {
          log.warn?.('[notifications] digest lock release failed:', error);
        }
      }
      inProcessBusy = false;
    }
  }

  async function deliverDueDigest(
    userId: string,
    options: DeliverDueDigestOptions = {},
  ): Promise<DigestDeliveryResult> {
    const now = options.now ?? deps.now?.() ?? new Date();
    const dryRun = options.dryRun === true;
    const channel = deps.sender?.channel;

    let prefs: NotificationPrefs | null;
    try {
      prefs = await deps.getPreferences(userId);
    } catch (error) {
      log.error('[notifications] digest preference read failed:', error);
      return {
        userId,
        delivery: 'failed',
        due: false,
        digest: null,
        markedSent: false,
        ...(channel != null ? { channel } : {}),
        error: errorMessage(error),
      };
    }

    if (!isDigestDue(prefs, now)) {
      return {
        userId,
        delivery: 'not_due',
        due: false,
        digest: null,
        markedSent: false,
        ...(channel != null ? { channel } : {}),
      };
    }

    let digest: NotificationDigest | null;
    try {
      const rows = await deps.notifications.listNotifications(userId, {
        unreadOnly: true,
        limit: maxUnread,
      });
      digest = buildNotificationDigest(rows.map(serializeNotification), {
        locale: prefs?.locale ?? undefined,
      });
    } catch (error) {
      log.error('[notifications] digest build failed:', error);
      return {
        userId,
        delivery: 'failed',
        due: true,
        digest: null,
        markedSent: false,
        ...(channel != null ? { channel } : {}),
        error: errorMessage(error),
      };
    }

    if (digest == null) {
      return {
        userId,
        delivery: 'empty',
        due: true,
        digest: null,
        markedSent: false,
        ...(channel != null ? { channel } : {}),
      };
    }

    if (dryRun) {
      return {
        userId,
        delivery: 'dry_run',
        due: true,
        digest,
        markedSent: false,
        ...(channel != null ? { channel } : {}),
      };
    }

    if (deps.sender == null) {
      return {
        userId,
        delivery: 'not_configured',
        due: true,
        digest,
        markedSent: false,
      };
    }

    try {
      const sent = await deps.sender.send({
        userId,
        ...(options.recipient != null ? { recipient: options.recipient } : {}),
        digest,
        subject: digest.title,
        text: digest.body,
      });
      if (sent === false) {
        return {
          userId,
          delivery: 'failed',
          due: true,
          digest,
          markedSent: false,
          ...(channel != null ? { channel } : {}),
          error: 'sender reported failure',
        };
      }
    } catch (error) {
      log.error('[notifications] digest send failed:', error);
      return {
        userId,
        delivery: 'failed',
        due: true,
        digest,
        markedSent: false,
        ...(channel != null ? { channel } : {}),
        error: errorMessage(error),
      };
    }

    try {
      await deps.markDigestSent(userId, now);
    } catch (error) {
      log.error('[notifications] digest mark-sent failed:', error);
      return {
        userId,
        delivery: 'sent',
        due: true,
        digest,
        markedSent: false,
        ...(channel != null ? { channel } : {}),
        error: errorMessage(error),
      };
    }

    return {
      userId,
      delivery: 'sent',
      due: true,
      digest,
      markedSent: true,
      ...(channel != null ? { channel } : {}),
    };
  }

  async function runDueDigests(options: RunDueDigestsOptions = {}): Promise<DigestPassResult> {
    const now = options.now ?? deps.now?.() ?? new Date();
    const dryRun = options.dryRun === true;
    if (deps.listCandidates == null) {
      return emptySummary(dryRun, false);
    }
    return withDigestLock(dryRun, async () => {
      const summary = emptySummary(dryRun, false);
      const limit =
        options.limit != null && Number.isFinite(options.limit) && options.limit > 0
          ? Math.floor(options.limit)
          : DEFAULT_CANDIDATE_LIMIT;
      const candidates = await deps.listCandidates!(limit);
      summary.candidates = candidates.length;
      for (const candidate of candidates) {
        let result: DigestDeliveryResult;
        try {
          result = await deliverDueDigest(candidate.id, {
            now,
            dryRun,
            recipient: {
              id: candidate.id,
              ...(candidate.name != null ? { name: candidate.name } : {}),
              ...(candidate.email != null ? { email: candidate.email } : {}),
            },
          });
        } catch (error) {
          log.error('[notifications] digest pass failed for user', candidate.id, error);
          result = {
            userId: candidate.id,
            delivery: 'failed',
            due: false,
            digest: null,
            markedSent: false,
            error: errorMessage(error),
          };
        }
        summary.results.push(result);
        switch (result.delivery) {
          case 'sent':
            summary.sent += 1;
            break;
          case 'dry_run':
            summary.wouldSend += 1;
            break;
          case 'not_configured':
            summary.notConfigured += 1;
            break;
          case 'not_due':
            summary.notDue += 1;
            break;
          case 'empty':
            summary.empty += 1;
            break;
          case 'failed':
            summary.failed += 1;
            break;
        }
      }
      return summary;
    });
  }

  return { deliverDueDigest, runDueDigests, isConfigured };
}
