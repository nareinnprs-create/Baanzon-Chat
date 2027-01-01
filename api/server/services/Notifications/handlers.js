const { randomUUID } = require('crypto');
const {
  checkEmailConfig,
  createDigestDelivery,
  createDatabaseDigestLock,
  createNotificationsService,
  createNotificationStreamHub,
  createNotificationsHandlers,
  getDigestLocaleStrings,
  isPreviewMode,
  ioredisClient,
} = require('@librechat/api');
const { logger } = require('@librechat/data-schemas');
const {
  createNotification,
  listNotifications,
  countUnreadNotifications,
  markNotificationRead,
  markAllNotificationsRead,
  deleteNotification,
  findUsers,
  getUserById,
  getUserNotificationPrefs,
  markNotificationDigestSent,
  acquireDigestLock,
  releaseDigestLock,
} = require('~/models');
const sendEmail = require('~/server/utils/sendEmail');
const {
  dispatcher: pushDispatcher,
  configured: pushConfigured,
} = require('~/server/services/Push/handlers');

/**
 * The hub is process-scoped: every request shares the one fan-out registry so a
 * background run's `publish` reaches any stream this process holds open.
 */
const hub = createNotificationStreamHub();

const notificationDataSource = {
  createNotification,
  listNotifications,
  countUnreadNotifications,
  markNotificationRead,
  markAllNotificationsRead,
  deleteNotification,
};

const { findNotificationByDedupeKey } = require('~/models');

const service = createNotificationsService({
  notifications: notificationDataSource,
  getPreferences: getUserNotificationPrefs,
  findNotificationByDedupeKey:
    typeof findNotificationByDedupeKey === 'function' ? findNotificationByDedupeKey : undefined,
  // Fire-and-forget web push for every notification (REST + producer seam).
  onCreated:
    pushConfigured && pushDispatcher
      ? (userId, notification) => {
          pushDispatcher
            .dispatch(userId, {
              title: notification.title,
              body: notification.body,
              link: notification.link,
            })
            .catch((err) => logger.error('[push] Dispatch error:', err));
        }
      : undefined,
});

/**
 * Digest transports: email when SMTP is configured, web push when VAPID is
 * configured, both skipped on preview deployments. Without any transport the
 * delivery helper reports `delivery: 'not_configured'` instead of marking
 * anything as sent.
 */
const emailDigestSender =
  checkEmailConfig() && !isPreviewMode()
    ? {
        channel: 'email',
        send: async ({ userId, recipient, digest }) => {
          const user =
            recipient?.email != null ? recipient : await getUserById(userId, 'name email');
          if (!user || !user.email) {
            return false;
          }
          const strings = getDigestLocaleStrings(digest.locale);
          await sendEmail({
            email: user.email,
            subject: digest.title,
            template: 'notificationDigest.hbs',
            payload: {
              name: user.name || 'there',
              title: digest.title,
              count: digest.total,
              plural: digest.total === 1 ? '' : 's',
              strings,
              appTitle: process.env.APP_TITLE || 'Baanzon Chat',
              items: digest.items.map((item) => ({ title: item.title })),
              baseUrl: (process.env.DOMAIN_CLIENT || 'https://chat.opraiz.com').replace(/\/$/, ''),
            },
          });
          return true;
        },
      }
    : null;

const pushDigestSender =
  pushConfigured && pushDispatcher && !isPreviewMode()
    ? {
        channel: 'push',
        send: async ({ userId, digest }) => {
          const delivered = await pushDispatcher.dispatch(userId, {
            title: digest.title,
            body: digest.body,
          });
          return delivered > 0;
        },
      }
    : null;

const digestSenders = [emailDigestSender, pushDigestSender].filter(Boolean);

let digestSender = null;
if (digestSenders.length === 1) {
  digestSender = digestSenders[0];
} else if (digestSenders.length > 1) {
  digestSender = {
    channel: digestSenders.map((sender) => sender.channel).join('+'),
    send: async (message) => {
      let delivered = false;
      for (const sender of digestSenders) {
        try {
          if (await sender.send(message)) {
            delivered = true;
          }
        } catch (err) {
          logger.error(`[notifications] digest ${sender.channel} send failed:`, err);
        }
      }
      return delivered;
    },
  };
}

const DIGEST_LOCK_KEY = 'notifications:digest:lock';
const DIGEST_LOCK_TTL_MS =
  Number.isFinite(Number(process.env.NOTIFICATION_DIGEST_LOCK_TTL_MS)) &&
  Number(process.env.NOTIFICATION_DIGEST_LOCK_TTL_MS) > 0
    ? Number(process.env.NOTIFICATION_DIGEST_LOCK_TTL_MS)
    : 300000;
const digestLockReleaseScript =
  "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end return 0";

const redisDigestLock = ioredisClient
  ? {
      acquire: async (key, ttlMs) => {
        const token = randomUUID();
        const result = await ioredisClient.set(key, token, 'PX', ttlMs, 'NX');
        return result === 'OK' ? token : null;
      },
      release: async (key, token) => {
        await ioredisClient.eval(digestLockReleaseScript, 1, key, token);
      },
    }
  : null;

/**
 * Cross-replica scheduler lock: Redis when configured, otherwise the shared
 * DB lock record. Null only when neither is available, so the delivery
 * helper's in-process guard is the last-resort fallback.
 */
const digestLock =
  redisDigestLock ??
  createDatabaseDigestLock({
    store:
      typeof acquireDigestLock === 'function' && typeof releaseDigestLock === 'function'
        ? { acquireDigestLock, releaseDigestLock }
        : null,
  });

const digestDelivery = createDigestDelivery({
  notifications: notificationDataSource,
  getPreferences: getUserNotificationPrefs,
  markDigestSent: markNotificationDigestSent,
  sender: digestSender,
  lock: digestLock,
  lockKey: DIGEST_LOCK_KEY,
  lockTtlMs: DIGEST_LOCK_TTL_MS,
  listCandidates: async (limit) => {
    const users = await findUsers(
      { 'notificationPrefs.digest': { $in: ['daily', 'weekly'] } },
      // Only identity fields: preferences are read per candidate inside delivery.
      'name email',
      { limit: limit ?? 500 },
    );
    return (users ?? []).map((user) => ({
      id: String(user._id ?? user.id),
      ...(user.name != null ? { name: user.name } : {}),
      ...(user.email != null ? { email: user.email } : {}),
    }));
  },
});

const handlers = createNotificationsHandlers({ service, hub });

module.exports = { handlers, hub, service, digestDelivery };
