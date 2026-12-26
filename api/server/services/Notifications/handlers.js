const {
  checkEmailConfig,
  createDigestDelivery,
  createNotificationsService,
  createNotificationStreamHub,
  createNotificationsHandlers,
  isPreviewMode,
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

const service = createNotificationsService({
  notifications: notificationDataSource,
  getPreferences: getUserNotificationPrefs,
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
 * Digest email transport: wired only when email is configured and not a
 * preview deployment. Without it the delivery helper reports
 * `delivery: 'not_configured'` instead of marking anything as sent.
 */
const digestSender =
  checkEmailConfig() && !isPreviewMode()
    ? {
        channel: 'email',
        send: async ({ userId, recipient, digest }) => {
          const user =
            recipient?.email != null ? recipient : await getUserById(userId, 'name email');
          if (!user || !user.email) {
            return false;
          }
          await sendEmail({
            email: user.email,
            subject: digest.title,
            template: 'notificationDigest.hbs',
            payload: {
              name: user.name || 'there',
              count: digest.total,
              plural: digest.total === 1 ? '' : 's',
              appTitle: process.env.APP_TITLE || 'Baanzon Chat',
              items: digest.items.map((item) => ({ title: item.title })),
              baseUrl: (process.env.DOMAIN_CLIENT || 'https://chat.opraiz.com').replace(/\/$/, ''),
            },
          });
          return true;
        },
      }
    : null;

const digestDelivery = createDigestDelivery({
  notifications: notificationDataSource,
  getPreferences: getUserNotificationPrefs,
  markDigestSent: markNotificationDigestSent,
  sender: digestSender,
  listCandidates: async (limit) => {
    const users = await findUsers(
      { 'notificationPrefs.digest': 'daily' },
      'name email notificationPrefs',
      { limit: limit ?? 500 },
    );
    return (users ?? []).map((user) => ({
      id: String(user._id ?? user.id),
      ...(user.name != null ? { name: user.name } : {}),
      ...(user.email != null ? { email: user.email } : {}),
      notificationPrefs: user.notificationPrefs ?? null,
    }));
  },
});

const handlers = createNotificationsHandlers({ service, hub });

module.exports = { handlers, hub, service, digestDelivery };
