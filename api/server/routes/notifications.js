const express = require('express');
const { z } = require('zod');
const { requireJwtAuth } = require('~/server/middleware');
const configMiddleware = require('~/server/middleware/config/app');
const { handlers } = require('~/server/services/Notifications/handlers');
const { getUserNotificationPrefs, setUserNotificationPrefs } = require('~/models');

const router = express.Router();

router.use(requireJwtAuth);
router.use(configMiddleware);

const NOTIFICATION_TYPES = ['system', 'agent_run', 'mention', 'share', 'schedule', 'knowledge'];

const notificationPrefsSchema = z
  .object({
    mutedTypes: z.array(z.enum(NOTIFICATION_TYPES)).max(NOTIFICATION_TYPES.length).optional(),
    quietHours: z
      .object({
        start: z.number().int().min(0).max(23),
        end: z.number().int().min(0).max(23),
      })
      .nullable()
      .optional(),
    timezoneOffset: z.number().int().min(-840).max(840).optional(),
    digest: z.enum(['off', 'daily', 'weekly']).optional(),
    locale: z.string().trim().max(16).optional(),
  })
  .strict();

/** The user's own notification delivery rules. */
router.get('/preferences', async (req, res) => {
  try {
    const prefs = await getUserNotificationPrefs(req.user.id);
    return res.json({ preferences: prefs ?? {} });
  } catch {
    return res.status(500).json({ error: 'Failed to read notification preferences' });
  }
});

router.put('/preferences', async (req, res) => {
  const parsed = notificationPrefsSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid notification preferences' });
  }
  try {
    const { quietHours, ...rest } = parsed.data;
    const prefs = {
      ...rest,
      ...(quietHours === undefined ? {} : { quietHours: quietHours ?? undefined }),
    };
    const saved = await setUserNotificationPrefs(req.user.id, prefs);
    return res.json({ preferences: saved ?? {} });
  } catch {
    return res.status(500).json({ error: 'Failed to save notification preferences' });
  }
});

/**
 * `/stream` and the fixed sub-paths are registered before the `/:id` routes so
 * they are not captured as an id segment.
 */
router.get('/stream', handlers.stream);
router.get('/unread-count', handlers.getUnreadCount);
router.get('/digest', handlers.getDigest);
router.post('/read-all', handlers.markAllRead);
router.get('/', handlers.listNotifications);
router.post('/', handlers.createNotification);
router.post('/:id/read', handlers.markRead);
router.delete('/:id', handlers.deleteNotification);

module.exports = router;
