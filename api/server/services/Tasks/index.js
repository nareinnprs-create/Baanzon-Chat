const {
  isLeader,
  createTaskBriefLlmSummarizer,
  createTasksService,
  getAppConfigOptionsFromUser,
  startTaskScheduler,
} = require('@librechat/api');
const { getAppConfig } = require('~/server/services/Config/app');
const {
  service: notificationService,
  hub,
  digestDelivery,
} = require('~/server/services/Notifications/handlers');
const methods = require('~/models');

async function loadUser(userId) {
  const user = await methods.getUserById(userId);
  if (user == null) {
    return null;
  }
  return { ...user, id: user.id ?? String(user._id) };
}

function createSummarizer() {
  return createTaskBriefLlmSummarizer({
    getAppConfig: async (userId) => {
      const user = await loadUser(userId);
      return getAppConfig(user ? getAppConfigOptionsFromUser(user) : undefined);
    },
    getUser: loadUser,
    db: {
      getUserKey: methods.getUserKey,
      getUserKeyValues: methods.getUserKeyValues,
      getRecentConversations: (userId, options) => methods.getConvosByCursor(userId, options),
      getAgent: methods.getAgent,
    },
  });
}

function createTaskService() {
  return createTasksService({
    methods,
    summarize: createSummarizer(),
    listSchedules: (userId) => methods.getSchedulesByUser(userId),
    listNotifications: async (userId) => {
      const rows = await methods.listNotifications(userId, { unreadOnly: true, limit: 5 });
      return (rows ?? []).map((row) => ({
        title: row.title,
        ...(row.createdAt != null && { createdAt: new Date(row.createdAt).toISOString() }),
      }));
    },
  });
}

/**
 * Builds the process-wide task scheduler. Notifications go through the existing
 * notifications service (which already fans out to web push) and the SSE hub.
 */
function initializeTaskScheduler() {
  return startTaskScheduler({
    methods,
    service: createTaskService(),
    notifications: notificationService,
    hub,
    digestDelivery: {
      runDue: (now) => digestDelivery.runDueDigests({ now }),
    },
    // With Redis enabled only the elected leader runs reminder/brief/digest ticks;
    // without Redis isLeader() resolves true (single-process behavior).
    isLeader: typeof isLeader === 'function' ? isLeader : undefined,
  });
}

module.exports = { createTaskService, initializeTaskScheduler };
