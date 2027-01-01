import type { Document, Types } from 'mongoose';

/** What produced a notification; drives grouping and iconography on the client. */
export type NotificationType =
  | 'system'
  | 'agent_run'
  | 'mention'
  | 'share'
  | 'schedule'
  | 'knowledge';

/**
 * A per-user notification (blueprint §45 `notifications`).
 *
 * Notifications are owner-scoped: a user only ever reads their own rows, so the
 * read/mark methods filter on `userId` in addition to the ambient tenant filter.
 */
export interface INotification {
  _id?: Types.ObjectId;
  userId: Types.ObjectId;
  type: NotificationType;
  title: string;
  body?: string;
  /** In-app deep link the notification points at. */
  link?: string;
  read: boolean;
  readAt?: Date | null;
  /** Type-specific payload; opaque to this package. */
  data?: Record<string, unknown>;
  /** Stable producer key used to suppress duplicate deliveries. */
  dedupeKey?: string;
  tenantId?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface INotificationDocument extends Omit<INotification, '_id'>, Document {}

export interface CreateNotificationInput {
  userId: string;
  type: NotificationType;
  title: string;
  body?: string;
  link?: string;
  data?: Record<string, unknown>;
  dedupeKey?: string;
}

/** Per-user notification delivery rules stored on the user document. */
export interface NotificationPrefs {
  /** Event types the user does not want to be notified about. */
  mutedTypes?: string[];
  /** Local wall-clock hours (0-23); `start === end` or absent means no quiet window. */
  quietHours?: { start?: number; end?: number };
  /** Viewer's offset from UTC in minutes (east positive). */
  timezoneOffset?: number;
  /** Daily email summary of unread notifications. */
  digest?: 'off' | 'daily';
  digestLastSentAt?: Date | string | null;
  /** UI language the user last used, so the digest can be written in it. */
  locale?: string;
}

export interface ListNotificationsOptions {
  unreadOnly?: boolean;
  limit?: number;
  /** Rows to skip before the first returned row (offset paging). */
  skip?: number;
  /** Opaque cursor returned by a previous page (`nextCursor`). Takes precedence over skip. */
  cursor?: string;
}
