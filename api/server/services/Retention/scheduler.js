const mongoose = require('mongoose');
const { logger: defaultLogger } = require('@librechat/data-schemas');
const { startLeaderTimer } = require('~/server/services/leader');

const DEFAULT_INTERVAL_MS = 6 * 60 * 60 * 1000;

/** Interval from env; 0 disables the automatic scheduler. */
function getRetentionIntervalMs() {
  const raw = process.env.RETENTION_SCHEDULER_INTERVAL_MS;
  if (raw === undefined || raw === '') {
    return DEFAULT_INTERVAL_MS;
  }
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) {
    return DEFAULT_INTERVAL_MS;
  }
  return value === 0 ? 0 : Math.floor(value);
}

/**
 * Best-effort Meili cleanup for purged conversations. The mongoMeili plugin
 * already removes indexed documents on Conversation/Message deleteMany; this
 * hook covers rows that were indexed but skipped by the plugin (for example
 * when a previous delete hook failed).
 */
async function deleteMeiliConversations(conversationIds) {
  if (!Array.isArray(conversationIds) || conversationIds.length === 0) {
    return 0;
  }
  if (!process.env.MEILI_HOST || !process.env.MEILI_MASTER_KEY) {
    return 0;
  }
  const { MeiliSearch } = require('meilisearch');
  const client = new MeiliSearch({
    host: process.env.MEILI_HOST,
    apiKey: process.env.MEILI_MASTER_KEY,
  });
  let removed = 0;
  try {
    const convos = client.index('convos');
    const task = await convos.deleteDocuments(conversationIds);
    removed += conversationIds.length;
    if (task?.waitTask) {
      await task.waitTask();
    }
  } catch (error) {
    defaultLogger.warn('[retention] Meili convo cleanup failed', {
      error: error?.message ?? String(error),
    });
  }
  try {
    const messages = client.index('messages');
    const search = await messages.search('', {
      filter: `conversationId IN [${conversationIds.map((id) => JSON.stringify(id)).join(', ')}]`,
      limit: 1000,
      attributesToRetrieve: ['id'],
    });
    const messageIds = (search?.hits ?? [])
      .map((hit) => hit.id)
      .filter((id) => typeof id === 'string' && id.length > 0);
    if (messageIds.length > 0) {
      await messages.deleteDocuments(messageIds);
      removed += messageIds.length;
    }
  } catch (error) {
    defaultLogger.warn('[retention] Meili message cleanup failed', {
      error: error?.message ?? String(error),
    });
  }
  return removed;
}

async function defaultListEnabledPolicies() {
  const db = mongoose.connection?.db;
  if (!db) {
    return [];
  }
  return db
    .collection('retentionpolicies')
    .find({ enabled: { $ne: false } })
    .toArray();
}

/**
 * Runs every enabled retention policy once. Each policy is executed in its own
 * tenant context by `runRetentionPurge`; a failure on one policy is logged and
 * does not stop the rest.
 */
async function runScheduledRetentionPurge({
  listEnabledPolicies = defaultListEnabledPolicies,
  runPurge,
  meiliDelete = deleteMeiliConversations,
  now = new Date(),
  dryRun = false,
  logger = defaultLogger,
} = {}) {
  if (typeof runPurge !== 'function') {
    throw new Error('runScheduledRetentionPurge: runPurge is required');
  }
  const policies = (await listEnabledPolicies()) ?? [];
  const summary = { policies: 0, purged: 0, failed: 0, counts: {} };
  for (const raw of policies) {
    const policy = {
      tenantId: raw.tenantId || undefined,
      scope: raw.scope,
      targetId: raw.targetId,
      conversationDays: raw.conversationDays ?? null,
      uploadDays: raw.uploadDays ?? null,
      auditDays: raw.auditDays ?? null,
      memoryDays: raw.memoryDays ?? null,
      artifactDays: raw.artifactDays ?? null,
      workflowDays: raw.workflowDays ?? null,
      indiaRecordDays: raw.indiaRecordDays ?? null,
    };
    summary.policies += 1;
    try {
      const report = await runPurge(policy.tenantId, {
        scope: policy.scope,
        targetId: policy.targetId,
        conversationDays: policy.conversationDays,
        uploadDays: policy.uploadDays,
        auditDays: policy.auditDays,
        ...(raw.memoryDays !== undefined ? { memoryDays: policy.memoryDays } : {}),
        ...(raw.artifactDays !== undefined ? { artifactDays: policy.artifactDays } : {}),
        ...(raw.workflowDays !== undefined ? { workflowDays: policy.workflowDays } : {}),
        ...(raw.indiaRecordDays !== undefined ? { indiaRecordDays: policy.indiaRecordDays } : {}),
        dryRun,
        now,
        meiliDelete,
      });
      summary.purged += 1;
      for (const [key, value] of Object.entries(report?.counts ?? {})) {
        if (typeof value === 'number') {
          summary.counts[key] = (summary.counts[key] ?? 0) + value;
        }
      }
    } catch (error) {
      summary.failed += 1;
      logger.warn?.('[retention] scheduled purge failed', {
        targetId: policy.targetId,
        error: error?.message ?? String(error),
      });
    }
  }
  if (summary.policies > 0) {
    logger.info?.(
      `[retention] scheduled purge: ${summary.purged}/${summary.policies} policies ran, ` +
        `${summary.failed} failed`,
    );
  }
  return summary;
}

let schedulerHandle = null;

/**
 * Starts the leader-guarded automatic retention scheduler. Without Redis,
 * `isLeader()` resolves true so single-process deployments run it normally.
 */
function startRetentionScheduler(options = {}) {
  if (schedulerHandle != null && schedulerHandle.isRunning()) {
    return schedulerHandle;
  }
  const intervalMs =
    options.intervalMs != null ? options.intervalMs : getRetentionIntervalMs();
  if (intervalMs === 0) {
    defaultLogger.info('[retention] scheduler disabled by RETENTION_SCHEDULER_INTERVAL_MS=0');
    return null;
  }
  const db = options.db ?? require('~/models');
  const handle = startLeaderTimer({
    name: 'retention-purge',
    intervalMs,
    isLeader: options.isLeader,
    logger: options.logger,
    runOnStart: options.runOnStart === true,
    run: async () => {
      await runScheduledRetentionPurge({
        listEnabledPolicies: options.listEnabledPolicies,
        runPurge: options.runPurge ?? db.runRetentionPurge,
        meiliDelete: options.meiliDelete,
        logger: options.logger,
        now: options.now,
      });
    },
  });
  schedulerHandle = handle;
  return handle;
}

function stopRetentionScheduler() {
  if (schedulerHandle) {
    schedulerHandle.stop();
    schedulerHandle = null;
  }
}

module.exports = {
  startRetentionScheduler,
  stopRetentionScheduler,
  runScheduledRetentionPurge,
  deleteMeiliConversations,
  getRetentionIntervalMs,
};
