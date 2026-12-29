const { logger, tenantStorage } = require('@librechat/data-schemas');
const models = require('~/models');
const { recoverDetachedRun } = require('./engine');

/**
 * Startup/periodic recovery runner for durable workflow control requests. It
 * scans control records with a pending `requestedAction` or an
 * `awaiting_approval` state and applies/park them via `recoverDetachedRun`
 * (cancel/pause/resume and approve/reject where the persisted checkpoint
 * allows a relaunch; awaiting-approval runs without an action are parked with
 * `metadata.recoveryRequired` while staying recoverable). One loop per process;
 * the action claim in `recoverDetachedRun` keeps concurrent workers from
 * applying twice.
 *
 * Detached-run context: the original approval request context (workflow id,
 * step input/action payload, run metadata and variables) is persisted on the
 * durable control record, so a relaunched approval restores the run context
 * instead of depending on the original HTTP request (headers, IP, locale and
 * request config are intentionally not persisted). It runs with the workflow
 * owner's user identity and the persisted checkpoint/variables, using the
 * user-scoped MCP runtime. Runs that cannot be relaunched (missing workflow
 * definition/run) are parked with `metadata.recoveryRequired` and audited
 * instead of being dropped.
 */

let recoveryHandle = null;

/** Deployment-level tuning; defaults to 30s. */
function defaultIntervalMs() {
  const configured = Number(process.env.WORKFLOW_RECOVERY_INTERVAL_MS);
  return Number.isFinite(configured) && configured > 0 ? Math.floor(configured) : 30_000;
}

async function runWorkflowRecoveryTick(overrides = {}) {
  const listRecoverable =
    overrides.listRecoverable ??
    (async () => {
      if (typeof models.listWorkflowControlRecords !== 'function') {
        return [];
      }
      return await models.listWorkflowControlRecords({
        recoverableOnly: true,
        limit: overrides.limit != null && overrides.limit > 0 ? overrides.limit : 50,
      });
    });
  const recover = overrides.recover ?? recoverDetachedRun;
  let records = [];
  try {
    records = await listRecoverable();
  } catch (error) {
    logger.warn('[workflows] Failed to list recoverable control records', error);
    return { scanned: 0, recovered: 0, failed: 1 };
  }
  let recovered = 0;
  let failed = 0;
  for (const record of records ?? []) {
    const userId = record.user?.toString?.() ?? record.userId ?? record.user;
    const runId = record.runId;
    if (!userId || !runId) {
      continue;
    }
    try {
      const tenantId =
        typeof record.tenantId === 'string' && record.tenantId.trim() !== ''
          ? record.tenantId
          : undefined;
      const applied = tenantId
        ? await tenantStorage.run({ tenantId }, () => recover(userId, runId))
        : await recover(userId, runId);
      if (applied) {
        recovered += 1;
      }
    } catch (error) {
      failed += 1;
      logger.warn('[workflows] Failed to recover detached run', {
        userId,
        runId,
        error: error?.message ?? String(error),
      });
    }
  }
  return { scanned: records.length, recovered, failed };
}

/** Starts the single-process recovery loop (runs once immediately by default). */
function startWorkflowRecovery(options = {}) {
  if (recoveryHandle != null && recoveryHandle.isRunning()) {
    return recoveryHandle;
  }
  const intervalMs =
    options.intervalMs != null && options.intervalMs > 0 ? options.intervalMs : defaultIntervalMs();
  let stopped = false;
  let timer = null;
  let inFlight = null;

  const runNow = () => {
    if (stopped) {
      return Promise.resolve({ scanned: 0, recovered: 0, failed: 0 });
    }
    if (inFlight != null) {
      return inFlight;
    }
    const tick = (async () => {
      try {
        return await runWorkflowRecoveryTick(options.deps ?? {});
      } catch (error) {
        logger.warn('[workflows] Recovery tick failed', error);
        return { scanned: 0, recovered: 0, failed: 1 };
      } finally {
        inFlight = null;
      }
    })();
    inFlight = tick;
    return tick;
  };

  timer = setInterval(() => {
    void runNow();
  }, intervalMs);
  timer.unref?.();
  if (options.runOnStart !== false) {
    void runNow();
  }

  const handle = {
    stop() {
      stopped = true;
      if (timer != null) {
        clearInterval(timer);
        timer = null;
      }
      if (recoveryHandle === handle) {
        recoveryHandle = null;
      }
    },
    runNow,
    isRunning() {
      return !stopped;
    },
  };
  recoveryHandle = handle;
  return handle;
}

function stopWorkflowRecovery() {
  if (recoveryHandle != null) {
    recoveryHandle.stop();
    recoveryHandle = null;
  }
}

module.exports = {
  startWorkflowRecovery,
  stopWorkflowRecovery,
  runWorkflowRecoveryTick,
};
