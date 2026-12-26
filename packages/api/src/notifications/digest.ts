/**
 * Deterministic daily-digest builder: pure grouping/summarizing over unread
 * notifications, so the same rows always produce the same counts, order and
 * text regardless of locale or clock.
 */
export interface DigestNotificationInput {
  id?: string;
  type: string;
  title: string;
  link?: string;
  read?: boolean;
  createdAt?: string | null;
}

export interface NotificationDigestItem {
  id?: string;
  type: string;
  title: string;
  link?: string;
  createdAt?: string | null;
}

export interface NotificationDigest {
  total: number;
  countsByType: Record<string, number>;
  items: NotificationDigestItem[];
  title: string;
  body: string;
}

export interface BuildNotificationDigestOptions {
  maxItems?: number;
  maxBodyLength?: number;
}

const DEFAULT_MAX_ITEMS = 10;
const DEFAULT_MAX_BODY_LENGTH = 1000;

function timestamp(value: string | null | undefined): number {
  if (!value) {
    return 0;
  }
  const parsed = new Date(value).getTime();
  return Number.isNaN(parsed) ? 0 : parsed;
}

/** Builds a digest over unread notifications; null when there is nothing unread. */
export function buildNotificationDigest(
  notifications: readonly DigestNotificationInput[],
  options: BuildNotificationDigestOptions = {},
): NotificationDigest | null {
  const unread = notifications
    .map((notification, index) => ({ notification, index }))
    .filter((entry) => entry.notification.read !== true);
  if (unread.length === 0) {
    return null;
  }

  const maxItems = Math.max(
    1,
    Math.floor(
      options.maxItems != null && Number.isFinite(options.maxItems)
        ? options.maxItems
        : DEFAULT_MAX_ITEMS,
    ),
  );
  const maxBodyLength = Math.max(
    20,
    Math.floor(
      options.maxBodyLength != null && Number.isFinite(options.maxBodyLength)
        ? options.maxBodyLength
        : DEFAULT_MAX_BODY_LENGTH,
    ),
  );

  unread.sort((a, b) => {
    const diff = timestamp(b.notification.createdAt) - timestamp(a.notification.createdAt);
    return diff !== 0 ? diff : a.index - b.index;
  });

  const rawCounts = new Map<string, number>();
  for (const { notification } of unread) {
    const type = String(notification.type || 'system');
    rawCounts.set(type, (rawCounts.get(type) ?? 0) + 1);
  }
  const countsByType: Record<string, number> = {};
  for (const [type, count] of [...rawCounts.entries()].sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
  )) {
    countsByType[type] = count;
  }

  const items: NotificationDigestItem[] = unread.slice(0, maxItems).map(({ notification }) => ({
    ...(notification.id != null ? { id: notification.id } : {}),
    type: String(notification.type || 'system'),
    title: notification.title,
    ...(notification.link != null ? { link: notification.link } : {}),
    createdAt: notification.createdAt ?? null,
  }));

  const total = unread.length;
  const title = `You have ${total} unread notification${total === 1 ? '' : 's'}`;
  const summary = Object.entries(countsByType)
    .map(([type, count]) => `${count} ${type}`)
    .join(', ');
  const lines = [summary, ...items.map((item) => `- [${item.type}] ${item.title}`)];
  if (total > items.length) {
    lines.push(`... and ${total - items.length} more`);
  }
  let body = lines.join('\n');
  if (body.length > maxBodyLength) {
    body = `${body.slice(0, maxBodyLength - 1)}…`;
  }

  return { total, countsByType, items, title, body };
}
