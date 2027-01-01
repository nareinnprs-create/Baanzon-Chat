import type { Model } from 'mongoose';
import type {
  INotification,
  INotificationDocument,
  CreateNotificationInput,
  ListNotificationsOptions,
} from '~/types/notification';
import { decodeCursor, encodeCursor } from '~/utils/cursor';
import { isValidObjectIdString } from '~/utils/objectId';

/** Default page size for a notification feed. */
export const NOTIFICATION_LIST_DEFAULT_LIMIT = 50;
/** Hard cap on a notification feed page. */
export const NOTIFICATION_LIST_MAX_LIMIT = 200;

function normalizeLimit(limit: number | undefined): number {
  if (limit == null || !Number.isFinite(limit) || limit <= 0) {
    return NOTIFICATION_LIST_DEFAULT_LIMIT;
  }
  return Math.min(Math.floor(limit), NOTIFICATION_LIST_MAX_LIMIT);
}

function normalizeSkip(skip: number | undefined): number {
  if (skip == null || !Number.isFinite(skip) || skip <= 0) {
    return 0;
  }
  return Math.floor(skip);
}

export interface NotificationPage {
  items: INotification[];
  nextCursor: string | null;
}

export interface NotificationMethods {
  createNotification(input: CreateNotificationInput): Promise<INotification>;
  findNotificationByDedupeKey(userId: string, dedupeKey: string): Promise<INotification | null>;
  listNotifications(userId: string, options?: ListNotificationsOptions): Promise<INotification[]>;
  listNotificationsPage(
    userId: string,
    options?: Omit<ListNotificationsOptions, 'skip'>,
  ): Promise<NotificationPage>;
  countUnreadNotifications(userId: string): Promise<number>;
  markNotificationRead(userId: string, notificationId: string): Promise<INotification | null>;
  /** Marks every unread notification read; returns how many changed. */
  markAllNotificationsRead(userId: string): Promise<number>;
  deleteNotification(userId: string, notificationId: string): Promise<boolean>;
}

export function createNotificationMethods(
  mongoose: typeof import('mongoose'),
): NotificationMethods {
  const Notification = (): Model<INotificationDocument> =>
    mongoose.models.Notification as Model<INotificationDocument>;

  async function createNotification(input: CreateNotificationInput): Promise<INotification> {
    let rawDedupeKey = '';
    if (typeof input.dedupeKey === 'string') {
      rawDedupeKey = input.dedupeKey;
    } else if (typeof input.data?.dedupeKey === 'string') {
      rawDedupeKey = input.data.dedupeKey;
    }
    const dedupeKey = rawDedupeKey.trim();
    const created = await Notification().create({
      userId: input.userId,
      type: input.type,
      title: input.title,
      body: input.body,
      link: input.link,
      data: input.data,
      ...(dedupeKey ? { dedupeKey } : {}),
      read: false,
    });
    return created.toObject() as INotification;
  }

  async function findNotificationByDedupeKey(
    userId: string,
    dedupeKey: string,
  ): Promise<INotification | null> {
    if (!isValidObjectIdString(userId) || typeof dedupeKey !== 'string') {
      return null;
    }
    const trimmed = dedupeKey.trim();
    if (!trimmed) {
      return null;
    }
    return await Notification().findOne({ userId, dedupeKey: trimmed }).lean<INotification>();
  }

  async function listNotifications(
    userId: string,
    options?: ListNotificationsOptions,
  ): Promise<INotification[]> {
    if (!isValidObjectIdString(userId)) {
      return [];
    }
    const filter: Record<string, unknown> = { userId };
    if (options?.unreadOnly) {
      filter.read = false;
    }
    const cursor = decodeCursor(options?.cursor);
    if (cursor) {
      filter.$or = [
        { createdAt: { $lt: cursor.createdAt } },
        { createdAt: cursor.createdAt, _id: { $lt: cursor.id } },
      ];
    }
    return await Notification()
      .find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip(cursor ? 0 : normalizeSkip(options?.skip))
      .limit(normalizeLimit(options?.limit))
      .lean<INotification[]>();
  }

  async function listNotificationsPage(
    userId: string,
    options?: Omit<ListNotificationsOptions, 'skip'>,
  ): Promise<NotificationPage> {
    const limit = normalizeLimit(options?.limit);
    const rows = await listNotifications(userId, {
      ...options,
      limit: limit + 1,
    });
    const hasMore = rows.length > limit;
    const items = hasMore ? rows.slice(0, limit) : rows;
    const last = items[items.length - 1];
    const nextCursor = hasMore && last != null ? encodeCursor(last.createdAt, last._id) : null;
    return { items, nextCursor };
  }

  async function countUnreadNotifications(userId: string): Promise<number> {
    if (!isValidObjectIdString(userId)) {
      return 0;
    }
    return await Notification().countDocuments({ userId, read: false });
  }

  async function markNotificationRead(
    userId: string,
    notificationId: string,
  ): Promise<INotification | null> {
    if (!isValidObjectIdString(userId) || !isValidObjectIdString(notificationId)) {
      return null;
    }
    return await Notification()
      .findOneAndUpdate(
        { _id: notificationId, userId },
        { $set: { read: true, readAt: new Date() } },
        { new: true },
      )
      .lean<INotification>();
  }

  async function markAllNotificationsRead(userId: string): Promise<number> {
    if (!isValidObjectIdString(userId)) {
      return 0;
    }
    const result = await Notification().updateMany(
      { userId, read: false },
      { $set: { read: true, readAt: new Date() } },
    );
    return result.modifiedCount ?? 0;
  }

  async function deleteNotification(userId: string, notificationId: string): Promise<boolean> {
    if (!isValidObjectIdString(userId) || !isValidObjectIdString(notificationId)) {
      return false;
    }
    const result = await Notification().deleteOne({ _id: notificationId, userId });
    return result.deletedCount === 1;
  }

  return {
    createNotification,
    findNotificationByDedupeKey,
    listNotifications,
    listNotificationsPage,
    countUnreadNotifications,
    markNotificationRead,
    markAllNotificationsRead,
    deleteNotification,
  };
}
