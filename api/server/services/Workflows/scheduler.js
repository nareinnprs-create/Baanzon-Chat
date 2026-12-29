const {
  runDueWorkflowTriggers,
  createWorkflowTriggerLoop,
  nextCronOccurrence,
} = require('@librechat/api');
const { logger, runAsSystem, tenantStorage } = require('@librechat/data-schemas');
const models = require('~/models');
const { startDetachedRun, newRunId } = require('./engine');

/**
 * Runtime host for the workflow trigger scheduler: wires the pure runner in
 * `@librechat/api` to Mongo-backed trigger methods and the detached run engine.
 * One loop per process (singleton guard); cross-replica idempotency comes from
 * the atomic trigger claim in `claimWorkflowTrigger`.
 */

let schedulerHandle = null;

/** Deployment-level tuning; defaults to 15s so due triggers fire promptly. */
function defaultIntervalMs() {
  const configured = Number(process.env.WORKFLOW_SCHEDULER_INTERVAL_MS);
  return Number.isFinite(configured) && configured > 0 ? Math.floor(configured) : 15_000;
}

function buildRunnerDeps(overrides = {}) {
  const clock = overrides.clock ?? (() => new Date());
  const triggerTenants = new Map();
  const withTenant = (tenantId, fn) => (tenantId ? tenantStorage.run({ tenantId }, fn) : fn());
  return {
    clock,
    nextCronRun: overrides.nextCronRun ?? nextCronOccurrence,
    logger: overrides.logger ?? logger,
    createRunId: overrides.createRunId ?? ((workflowId) => newRunId(workflowId)),
    listDueTriggers:
      overrides.listDueTriggers ??
      (async (now) => {
        if (typeof models.listDueWorkflowTriggers !== 'function') {
          return [];
        }
        // Scheduler scans run outside a request/tenant context; read due rows
        // across tenants, then scope each claim/run to its trigger's tenant.
        const rows = await runAsSystem(async () => await models.listDueWorkflowTriggers(now));
        return (rows ?? []).map((row) => {
          const id = row._id?.toString?.() ?? row.id;
          const tenantId =
            typeof row.tenantId === 'string' && row.tenantId.trim() !== ''
              ? row.tenantId.trim()
              : undefined;
          if (tenantId) {
            triggerTenants.set(id, tenantId);
          }
          return {
            id,
            workflowId: row.workflowId?.toString?.() ?? row.workflowId,
            type: row.type,
            enabled: row.enabled,
            at: row.at,
            everyMs: row.everyMs,
            anchor: row.anchor,
            expression: row.expression,
            timezone: row.timezone,
            ...(tenantId ? { tenantId } : {}),
          };
        });
      }),
    claimTrigger:
      overrides.claimTrigger ??
      (async ({ triggerId, runId, now, nextRunAt }) => {
        if (typeof models.claimWorkflowTrigger !== 'function') {
          return false;
        }
        const claimed = await withTenant(triggerTenants.get(triggerId), () =>
          models.claimWorkflowTrigger(triggerId, {
            now,
            runId,
            nextRunAt,
          }),
        );
        return claimed != null;
      }),
    markTriggerError:
      overrides.markTriggerError ??
      (async (triggerId, error) => {
        if (typeof models.recordWorkflowTriggerResult === 'function') {
          await withTenant(triggerTenants.get(triggerId), () =>
            models.recordWorkflowTriggerResult(triggerId, { error }),
          );
        }
      }),
    startRun:
      overrides.startRun ??
      (async ({ runId, triggerId, workflowId }) => {
        const tenantId = triggerTenants.get(triggerId);
        return withTenant(tenantId, async () => {
          const workflow = await models.getWorkflow(workflowId);
          if (!workflow) {
            throw new Error('workflow_not_found');
          }
          if (workflow.enabled === false) {
            throw new Error('workflow_disabled');
          }
          const userId = workflow.createdBy?.toString?.() ?? workflow.createdBy;
          if (!userId) {
            throw new Error('workflow owner missing');
          }
          const { enforcer, configForRequest } = require('~/server/services/billing/entitlements');
          let plan = 'free';
          if (typeof models.getUserById === 'function') {
            try {
              const owner = await models.getUserById(userId, 'subscriptionTier');
              plan = String(owner?.subscriptionTier || 'free').toLowerCase();
            } catch {
              // Fall back to the free plan when the owner lookup fails.
            }
          }
          let usage = null;
          try {
            usage = await enforcer.check({
              userId,
              plan,
              resource: 'workflowExecutions',
              window: 'month',
              config: configForRequest(),
            });
          } catch (error) {
            logger.warn(
              '[workflows] Entitlement check failed for scheduled run, allowing run',
              error,
            );
          }
          if (usage != null && usage.allowed === false) {
            throw new Error('workflow_run_cap_reached');
          }
          await startDetachedRun({
            runId,
            workflowId,
            userId,
            metadata: { triggeredBy: 'schedule', triggerId },
          });
          try {
            await enforcer.record({
              userId,
              resource: 'workflowExecutions',
              value: 1,
              unit: 'run',
              metadata: { workflowId, runId, triggerId },
            });
          } catch (error) {
            logger.warn('[workflows] Failed to record scheduled workflow usage', error);
          }
        });
      }),
  };
}

async function runWorkflowTriggerTick(overrides = {}) {
  return await runDueWorkflowTriggers(buildRunnerDeps(overrides));
}

/**
 * Starts the single-process scheduler loop. Repeated calls return the running
 * handle; `stop()` clears the singleton so tests/shutdown can restart it.
 */
function startWorkflowScheduler(options = {}) {
  if (schedulerHandle != null && schedulerHandle.isRunning()) {
    return schedulerHandle;
  }
  const loop = createWorkflowTriggerLoop(buildRunnerDeps(options.deps ?? {}), {
    intervalMs:
      options.intervalMs != null && options.intervalMs > 0
        ? options.intervalMs
        : defaultIntervalMs(),
    runOnStart: options.runOnStart !== false,
  });
  const handle = {
    stop() {
      loop.stop();
      if (schedulerHandle === handle) {
        schedulerHandle = null;
      }
    },
    runNow: () => loop.runNow(),
    isRunning: () => loop.isRunning(),
  };
  schedulerHandle = handle;
  return handle;
}

function stopWorkflowScheduler() {
  if (schedulerHandle != null) {
    schedulerHandle.stop();
    schedulerHandle = null;
  }
}

module.exports = {
  startWorkflowScheduler,
  stopWorkflowScheduler,
  runWorkflowTriggerTick,
  buildRunnerDeps,
};
