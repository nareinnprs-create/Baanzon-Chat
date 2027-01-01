import { logger, encodeCursor } from '@librechat/data-schemas';
import type { TNotification, TNotificationCreateRequest } from 'librechat-data-provider';
import type { NotificationDataSource, NotificationRecord } from './types';
import type { NotificationDigest } from './digest';
import { isDigestDue, shouldDeliverNotification, type NotificationPrefs } from './preferences';
import { buildNotificationDigest } from './digest';

/** Default page size when the caller does not ask for one. */
export const NOTIFICATIONS_DEFAULT_PAGE_SIZE = 20;
/** Hard cap mirroring `packages/data-schemas` `NOTIFICATION_LIST_MAX_LIMIT`. */
export const NOTIFICATIONS_MAX_PAGE_SIZE = 200;

export interface ListNotificationsParams {
  limit?: number;
  page?: number;
  unreadOnly?: boolean;
  cursor?: string;
}

export interface NotificationsPage {
  notifications: TNotification[];
  /** Backward-compatible alias of `notifications`. */
  items: TNotification[];
  unreadCount: number;
  hasMore: boolean;
  /** Cursor for the next page; null on the final page. */
  nextCursor: string | null;
}

export interface NotificationsDigestResult {
  /** True when the user has `digest: 'daily'` and has not received today's digest. */
  due: boolean;
  digest: NotificationDigest | null;
  preferences: { digest: 'off' | 'daily' | 'weekly'; locale?: string };
}

export interface NotificationsService {
  list(userId: string, params?: ListNotificationsParams): Promise<NotificationsPage>;
  create(userId: string, input: TNotificationCreateRequest): Promise<TNotification>;
  /** False when the user muted this type or is inside quiet hours. */
  shouldDeliver?: (userId: string, type: string) => Promise<boolean>;
  /** Current unread digest preview plus whether a daily digest is due now. */
  digest?: (userId: string, params?: { now?: Date }) => Promise<NotificationsDigestResult>;
  markRead(userId: string, id: string): Promise<TNotification | null>;
  markAllRead(userId: string): Promise<number>;
  remove(userId: string, id: string): Promise<boolean>;
  unreadCount(userId: string): Promise<number>;
}

export interface CreateNotificationsServiceDeps {
  notifications: NotificationDataSource;
  /**
   * Optional fan-out hook fired once per created notification (the single seam
   * shared by the REST handler and background producers). The hook owns its
   * errors: `create` never awaits or surfaces a rejection from it.
   */
  onCreated?: (userId: string, notification: TNotification) => void;
  /** Per-user delivery rules; absent means every notification is delivered. */
  getPreferences?: (userId: string) => Promise<NotificationPrefs | null>;
  /** Injectable clock for quiet-hours checks. */
  now?: () => Date;
  /**
   * Optional DB-backed dedupe lookup keyed by `data.dedupeKey`. When wired,
   * a replayed producer event returns the existing notification instead of
   * creating a duplicate even across restarts/replicas.
   */
  findNotificationByDedupeKey?: (
    userId: string,
    dedupeKey: string,
  ) => Promise<NotificationRecord | null>;
}

function toIsoString(value: Date | string | null | undefined): string | null {
  if (value == null) {
    return null;
  }
  const parsed = value instanceof Date ? value : new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function normalizePageSize(limit: number | undefined): number {
  if (limit == null || !Number.isFinite(limit) || limit <= 0) {
    return NOTIFICATIONS_DEFAULT_PAGE_SIZE;
  }
  return Math.min(Math.floor(limit), NOTIFICATIONS_MAX_PAGE_SIZE);
}

function normalizePage(page: number | undefined): number {
  if (page == null || !Number.isFinite(page) || page < 1) {
    return 1;
  }
  return Math.floor(page);
}

/** Serialize a storage row into the Mongoose-free wire shape the client consumes. */
export function serializeNotification(record: NotificationRecord): TNotification {
  return {
    id: record._id == null ? '' : String(record._id),
    type: record.type as TNotification['type'],
    title: record.title,
    body: record.body,
    link: record.link,
    read: Boolean(record.read),
    readAt: toIsoString(record.readAt),
    data: record.data,
    createdAt: toIsoString(record.createdAt) ?? new Date(0).toISOString(),
  };
}

export function createNotificationsService(
  deps: CreateNotificationsServiceDeps,
): NotificationsService {
  const { notifications } = deps;

  async function list(
    userId: string,
    params?: ListNotificationsParams,
  ): Promise<NotificationsPage> {
    const page = normalizePage(params?.page);
    const pageSize = normalizePageSize(params?.limit);
    const offset = (page - 1) * pageSize;
    const cursor =
      typeof params?.cursor === 'string' && params.cursor.length > 0 ? params.cursor : undefined;
    /**
     * Over-fetch by one row to detect `hasMore`. Cursor requests use the
     * `(createdAt, _id)` resume filter; offset requests keep the legacy skip.
     */
    const [rows, unreadCount] = await Promise.all([
      notifications.listNotifications(userId, {
        unreadOnly: params?.unreadOnly,
        limit: pageSize + 1,
        ...(cursor ? { cursor } : { skip: offset }),
      }),
      notifications.countUnreadNotifications(userId),
    ]);
    const pageRows = cursor ? rows.slice(0, pageSize) : rows.slice(offset, offset + pageSize);
    const hasMore = cursor ? rows.length > pageSize : rows.length > offset + pageSize;
    const last = pageRows[pageRows.length - 1];
    const nextCursor =
      hasMore && last != null ? (encodeCursor(last.createdAt, last._id) ?? null) : null;
    const items = pageRows.map(serializeNotification);
    return {
      notifications: items,
      items,
      unreadCount,
      hasMore,
      nextCursor,
    };
  }

  async function create(userId: string, input: TNotificationCreateRequest): Promise<TNotification> {
    const dedupeKey =
      input.data != null && typeof input.data.dedupeKey === 'string'
        ? input.data.dedupeKey
        : undefined;
    if (dedupeKey && deps.findNotificationByDedupeKey) {
      try {
        const existing = await deps.findNotificationByDedupeKey(userId, dedupeKey);
        if (existing != null) {
          return serializeNotification(existing);
        }
      } catch (err) {
        logger.warn('[notifications] dedupe lookup failed, creating normally:', err);
      }
    }
    const created = await notifications.createNotification({
      userId,
      type: input.type,
      title: input.title,
      body: input.body,
      link: input.link,
      data: input.data,
    });
    const serialized = serializeNotification(created);
    if (deps.onCreated) {
      try {
        deps.onCreated(userId, serialized);
      } catch (err) {
        logger.error('[notifications] onCreated hook error:', err);
      }
    }
    return serialized;
  }

  async function shouldDeliver(userId: string, type: string): Promise<boolean> {
    if (!deps.getPreferences) {
      return true;
    }
    try {
      const prefs = await deps.getPreferences(userId);
      return shouldDeliverNotification(prefs, type, deps.now?.() ?? new Date());
    } catch (err) {
      /** A preference read failure must not silence notifications. */
      logger.error('[notifications] preference read failed:', err);
      return true;
    }
  }

  async function digest(
    userId: string,
    params?: { now?: Date },
  ): Promise<NotificationsDigestResult> {
    const now = params?.now ?? deps.now?.() ?? new Date();
    let prefs: NotificationPrefs | null = null;
    if (deps.getPreferences) {
      try {
        prefs = await deps.getPreferences(userId);
      } catch (err) {
        /** A preference read failure degrades to "no digest rules", never a 500. */
        logger.error('[notifications] digest preference read failed:', err);
        prefs = null;
      }
    }
    // shortcut: digest summarizes up to 100 most recent unread rows; paginate if
    // feeds regularly exceed that.
    const rows = await notifications.listNotifications(userId, {
      unreadOnly: true,
      limit: 100,
    });
    const built = buildNotificationDigest(rows.map(serializeNotification), {
      locale: prefs?.locale ?? undefined,
    });
    const digestPref =
      prefs?.digest === 'daily' || (prefs?.digest as string | undefined) === 'weekly'
        ? (prefs?.digest as 'daily' | 'weekly')
        : 'off';
    return {
      due: isDigestDue(prefs, now),
      digest: built,
      preferences: {
        digest: digestPref,
        ...(prefs?.locale != null ? { locale: prefs.locale } : {}),
      },
    };
  }

  async function markRead(userId: string, id: string): Promise<TNotification | null> {
    const updated = await notifications.markNotificationRead(userId, id);
    return updated == null ? null : serializeNotification(updated);
  }
  async function markAllRead(userId: string): Promise<number> {
    return await notifications.markAllNotificationsRead(userId);
  }

  async function remove(userId: string, id: string): Promise<boolean> {
    return await notifications.deleteNotification(userId, id);
  }

  async function unreadCount(userId: string): Promise<number> {
    return await notifications.countUnreadNotifications(userId);
  }

  return { list, create, shouldDeliver, digest, markRead, markAllRead, remove, unreadCount };
}
