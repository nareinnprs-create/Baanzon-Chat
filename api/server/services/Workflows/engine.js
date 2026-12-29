/* eslint-disable no-nested-ternary */
const { randomUUID } = require('crypto');
const {
  createWorkflowEngine,
  createLocalWorkflowExecutor,
  createWorkflowMcpToolHandler,
  createWorkflowControllerStore,
  parseWorkflowDefinition,
  cacheConfig,
  ioredisClient,
  duplicateIoRedisClient,
  createIoRedisSubscriber,
} = require('@librechat/api');
const { logger } = require('@librechat/data-schemas');
const { createWorkflowMcpRuntime } = require('./mcpRuntime');
const { createMongoWorkflowDurableStore } = require('./mongoControlStore');
const {
  getWorkflow,
  startWorkflowRun,
  getWorkflowRun,
  markWorkflowRunRunning,
  markWorkflowRunPaused,
  completeWorkflowRun,
  recordWorkflowRunStep,
  recordWorkflowApprovalAudit,
  markWorkflowRunRecoveryRequired,
  saveWorkflowControlRecord,
  getWorkflowControlRecord,
  claimWorkflowControlAction,
  deleteWorkflowControlRecord,
} = require('~/models');

/**
 * Glue between the workflow engine and this deployment's persistence: store
 * adapters over the data-schemas methods, the local step executor, and a
 * controller map so a detached run can still be cancelled. The engine owns
 * every state transition; this file only translates shapes.
 */

let engineInstance;

function buildEngine() {
  return createWorkflowEngine({
    workflows: {
      async getWorkflow(workflowId) {
        const doc = await getWorkflow(workflowId);
        if (!doc) {
          return null;
        }
        return {
          id: doc._id.toString(),
          enabled: doc.enabled !== false,
          definition: doc.definition,
        };
      },
    },
    runs: {
      async createRun(input) {
        await startWorkflowRun({
          runId: input.runId,
          workflowId: input.workflowId,
          user: input.userId,
          metadata: input.metadata,
        });
        return {
          runId: input.runId,
          workflowId: input.workflowId,
          userId: input.userId,
          state: 'queued',
        };
      },
      async getRun(userId, runId) {
        const doc = await getWorkflowRun(userId, runId);
        if (!doc) {
          return null;
        }
        return {
          runId: doc.runId,
          workflowId: doc.workflowId?.toString(),
          userId: doc.user?.toString(),
          state: doc.status === 'pending' ? 'queued' : doc.status,
          steps: doc.steps,
          nextStepId: doc.nextStepId,
          error: doc.error,
        };
      },
      async transition(input) {
        switch (input.to) {
          case 'queued':
            await startWorkflowRun({
              runId: input.runId,
              workflowId: input.workflowId,
              user: input.userId,
            });
            break;
          case 'running':
            await markWorkflowRunRunning(input.userId, input.runId);
            break;
          case 'paused':
            await markWorkflowRunPaused(input.userId, input.runId);
            break;
          case 'completed':
            await completeWorkflowRun(input.userId, input.runId, {
              status: 'succeeded',
              steps: input.steps,
            });
            break;
          case 'failed':
            await completeWorkflowRun(input.userId, input.runId, {
              status: 'failed',
              error: input.reason,
              steps: input.steps,
            });
            break;
          case 'cancelled':
            await completeWorkflowRun(input.userId, input.runId, {
              status: 'cancelled',
              error: input.reason,
              steps: input.steps,
            });
            break;
        }
        await persistControlState(input);
        return {
          runId: input.runId,
          workflowId: input.workflowId,
          userId: input.userId,
          state: input.to,
        };
      },
      async recordStep(input) {
        await recordWorkflowRunStep({
          user: input.userId,
          runId: input.runId,
          result: input.result,
          nextStepId: input.nextStepId,
          variables: input.variables,
        });
        try {
          await controllerStore.saveCheckpoint(input.userId, input.runId, {
            steps: { [input.result.stepId]: input.result },
          });
        } catch (error) {
          logger.warn('[workflows] Failed to persist step checkpoint', error);
        }
      },
    },
    executor: createLocalWorkflowExecutor({
      mcpTool: createWorkflowMcpToolHandler(createWorkflowMcpRuntime()),
    }),
    onEvent: persistWorkflowEvent,
    logger,
  });
}

async function persistControlState(input) {
  try {
    await controllerStore.saveState(input.userId, input.runId, { state: input.to });
    if (input.steps !== undefined || input.nextStepId !== undefined) {
      await controllerStore.saveCheckpoint(input.userId, input.runId, {
        ...(input.steps !== undefined ? { steps: input.steps } : {}),
        ...(input.nextStepId !== undefined ? { nextStepId: input.nextStepId } : {}),
      });
    }
  } catch (error) {
    logger.warn('[workflows] Failed to persist workflow control state', error);
  }
}

function isPlainRecord(value) {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Captures the approval gate's request context (workflow, step input/action
 * payload, run metadata and variables) on the durable control record so a
 * detached recovery can relaunch the run with the original context instead of
 * only the checkpoint.
 */
async function buildPendingApprovalContext(event) {
  const pendingApproval = {
    stepId: event.stepId ?? '',
    ...(event.message ? { prompt: event.message } : {}),
    requestedAt: event.at,
    ...(event.workflowId ? { workflowId: String(event.workflowId) } : {}),
  };
  const stepInput = event.data?.stepInput;
  if (isPlainRecord(stepInput)) {
    pendingApproval.stepInput = stepInput;
  }
  let run = null;
  try {
    run =
      typeof getWorkflowRun === 'function' ? await getWorkflowRun(event.userId, event.runId) : null;
  } catch (error) {
    logger.warn('[workflows] Failed to read run while persisting approval request', error);
  }
  if (run?.workflowId != null && !pendingApproval.workflowId) {
    pendingApproval.workflowId = run.workflowId.toString?.() ?? String(run.workflowId);
  }
  if (isPlainRecord(run?.metadata)) {
    pendingApproval.runMetadata = run.metadata;
  }
  let checkpoint = null;
  try {
    const state =
      typeof controllerStore.getState === 'function'
        ? await controllerStore.getState(event.userId, event.runId)
        : null;
    checkpoint = state?.checkpoint ?? null;
  } catch (error) {
    logger.warn('[workflows] Failed to read checkpoint while persisting approval request', error);
  }
  const variables = checkpoint?.variables ?? run?.variables;
  if (isPlainRecord(variables)) {
    pendingApproval.variables = variables;
  }
  return pendingApproval;
}

function persistWorkflowEvent(event) {
  if (event.type === 'run.approval_requested') {
    void buildPendingApprovalContext(event)
      .then((pendingApproval) =>
        controllerStore.saveState(event.userId, event.runId, {
          state: 'awaiting_approval',
          pendingApproval,
        }),
      )
      .catch((error) => logger.warn('[workflows] Failed to persist approval request', error));
    if (typeof recordWorkflowApprovalAudit === 'function' && event.stepId) {
      void Promise.resolve(
        recordWorkflowApprovalAudit({
          user: event.userId,
          runId: event.runId,
          workflowId: event.workflowId,
          stepId: event.stepId,
          decision: 'requested',
          prompt: event.message,
          at: event.at,
        }),
      ).catch((error) => logger.warn('[workflows] Failed to record approval request audit', error));
    }
    return;
  }
  if (event.type === 'run.approval_resolved') {
    const approved = event.data?.approved === true;
    const timedOut = event.data?.timedOut === true;
    let decision = 'rejected';
    if (approved) {
      decision = 'approved';
    } else if (timedOut) {
      decision = 'timed_out';
    }
    void Promise.resolve(
      controllerStore.saveState(event.userId, event.runId, { pendingApproval: null }),
    ).catch((error) => logger.warn('[workflows] Failed to clear pending approval', error));
    if (typeof recordWorkflowApprovalAudit === 'function' && event.stepId) {
      void Promise.resolve(
        recordWorkflowApprovalAudit({
          user: event.userId,
          runId: event.runId,
          workflowId: event.workflowId,
          stepId: event.stepId,
          decision,
          ...(approved ? {} : { reason: event.message }),
          at: event.at,
        }),
      ).catch((error) =>
        logger.warn('[workflows] Failed to record approval decision audit', error),
      );
    }
  }
}

function getEngine() {
  if (engineInstance == null) {
    engineInstance = buildEngine();
  }
  return engineInstance;
}

function buildControllerStore() {
  const durableStore = createMongoWorkflowDurableStore({
    saveWorkflowControlRecord,
    getWorkflowControlRecord,
    claimWorkflowControlAction,
    deleteWorkflowControlRecord,
  });
  if (
    cacheConfig?.USE_REDIS &&
    ioredisClient != null &&
    typeof ioredisClient.duplicate === 'function' &&
    typeof duplicateIoRedisClient === 'function' &&
    typeof createIoRedisSubscriber === 'function' &&
    typeof createWorkflowControllerStore === 'function'
  ) {
    const prefix = cacheConfig.REDIS_KEY_PREFIX ? `${cacheConfig.REDIS_KEY_PREFIX}:` : '';
    const publisher = duplicateIoRedisClient(ioredisClient, { enableOfflineQueue: false });
    const subscriber = createIoRedisSubscriber(ioredisClient, '[WorkflowControl] subscriber');
    return createWorkflowControllerStore({
      publisher,
      subscriber,
      channel: `${prefix}workflow:control`,
      disconnectOnClose: true,
      ...(durableStore != null ? { durableStore } : {}),
    });
  }
  return createWorkflowControllerStore(durableStore != null ? { durableStore } : undefined);
}

const controllerStore = buildControllerStore();

/** Starts a detached run and returns its handle for cancellation. */
async function startDetachedRun({ runId, workflowId, userId, variables, metadata, resume }) {
  const handle = getEngine().start({
    runId,
    workflowId,
    userId,
    variables,
    metadata,
    ...(resume != null ? { resume } : {}),
  });
  await controllerStore.register(userId, runId, handle.controller);
  const release = () => {
    void controllerStore.release(userId, runId);
  };
  handle.completion.then(release, release);
  return handle;
}

async function pauseDetachedRun(userId, runId) {
  const ownedLocally = controllerStore.hasLocal?.(userId, runId) === true;
  const paused = await controllerStore.pause(userId, runId);
  if (paused && !ownedLocally) {
    try {
      await markWorkflowRunPaused(userId, runId);
      await controllerStore.saveState(userId, runId, { state: 'paused' });
    } catch (error) {
      logger.warn('[workflows] Failed to persist cross-replica pause', error);
    }
  }
  return paused;
}

async function resumeDetachedRun(userId, runId) {
  const ownedLocally = controllerStore.hasLocal?.(userId, runId) === true;
  const resumed = await controllerStore.resume(userId, runId);
  if (resumed && !ownedLocally) {
    try {
      await markWorkflowRunRunning(userId, runId);
      await controllerStore.saveState(userId, runId, { state: 'running' });
    } catch (error) {
      logger.warn('[workflows] Failed to persist cross-replica resume', error);
    }
  }
  return resumed;
}

async function cancelDetachedRun(userId, runId, reason) {
  const ownedLocally = controllerStore.hasLocal?.(userId, runId) === true;
  const cancelled = await controllerStore.cancel(userId, runId, reason);
  if (cancelled && !ownedLocally) {
    try {
      await completeWorkflowRun(userId, runId, {
        status: 'cancelled',
        error: reason,
      });
      await controllerStore.saveState(userId, runId, { state: 'cancelled', requestedAction: null });
    } catch (error) {
      logger.warn('[workflows] Failed to persist cross-replica cancel', error);
    }
  }
  return cancelled;
}

function approvalStepResult(stepId, approved, reason, at) {
  return {
    stepId,
    status: approved ? 'succeeded' : 'failed',
    ...(approved
      ? { output: { approved: true, stepId } }
      : { error: `approval_rejected: ${reason ?? 'rejected'}` }),
    attempts: 1,
    startedAt: at,
    finishedAt: at,
    durationMs: 0,
  };
}

async function recordRecoveryAudit({ userId, runId, workflowId, stepId, decision, reason, at }) {
  if (typeof recordWorkflowApprovalAudit !== 'function' || !stepId) {
    return;
  }
  try {
    await recordWorkflowApprovalAudit({
      user: userId,
      runId,
      ...(workflowId != null ? { workflowId } : {}),
      stepId,
      decision,
      ...(reason !== undefined ? { reason } : {}),
      at,
    });
  } catch (error) {
    logger.warn('[workflows] Failed to record recovery approval audit', error);
  }
}

async function markRecoveryRequired(userId, runId, { action, error, preserveApproval = false }) {
  const at = new Date().toISOString();
  if (typeof markWorkflowRunRecoveryRequired === 'function') {
    await markWorkflowRunRecoveryRequired(userId, runId, { action, error, at });
  } else if (typeof markWorkflowRunPaused === 'function') {
    await markWorkflowRunPaused(userId, runId);
  }
  await controllerStore.saveState(userId, runId, {
    state: preserveApproval ? 'awaiting_approval' : 'paused',
    ...(preserveApproval ? {} : { pendingApproval: null }),
    requestedAction: null,
  });
}

async function recoverApprovalDecision(userId, runId, record, approved, requested) {
  const pending = record.pendingApproval;
  if (pending == null) {
    return false;
  }
  const at = new Date().toISOString();
  const reason = requested.reason;
  const run = typeof getWorkflowRun === 'function' ? await getWorkflowRun(userId, runId) : null;
  const workflowId =
    run?.workflowId?.toString?.() ??
    (pending.workflowId != null ? String(pending.workflowId) : undefined);
  const stepId = pending.stepId || record.checkpoint?.nextStepId || run?.nextStepId || '';
  await recordRecoveryAudit({
    userId,
    runId,
    workflowId,
    stepId,
    decision: approved ? 'approved' : 'rejected',
    ...(approved ? {} : { reason: reason ?? 'rejected' }),
    at,
  });

  if (run == null) {
    await markRecoveryRequired(userId, runId, {
      action: approved ? 'approve' : 'reject',
      error: `recovery_required: run record missing for approval step "${stepId}"`,
    });
    return true;
  }

  if (run.status === 'succeeded' || run.status === 'failed' || run.status === 'cancelled') {
    const settledState =
      run.status === 'succeeded' ? 'completed' : run.status === 'failed' ? 'failed' : 'cancelled';
    await controllerStore.saveState(userId, runId, {
      state: settledState,
      pendingApproval: null,
      requestedAction: null,
    });
    return true;
  }

  const steps = { ...(record.checkpoint?.steps ?? run.steps ?? {}) };
  if (!approved) {
    const error = `approval_rejected: ${reason ?? 'rejected'}`;
    if (stepId) {
      steps[stepId] = approvalStepResult(stepId, false, reason, at);
    }
    await completeWorkflowRun(userId, runId, { status: 'failed', error, steps });
    await controllerStore.saveState(userId, runId, {
      state: 'failed',
      pendingApproval: null,
      requestedAction: null,
    });
    return true;
  }

  const workflow = typeof getWorkflow === 'function' ? await getWorkflow(workflowId) : null;
  let definition = null;
  if (workflow?.definition != null && typeof parseWorkflowDefinition === 'function') {
    try {
      definition = parseWorkflowDefinition(workflow.definition);
    } catch (error) {
      logger.warn('[workflows] Failed to parse workflow during approval recovery', error);
    }
  }
  if (definition == null) {
    await markRecoveryRequired(userId, runId, {
      action: 'approve',
      error: `recovery_required: approval approved for step "${stepId}" but the workflow definition is unavailable`,
      preserveApproval: true,
    });
    return true;
  }
  const index = definition.steps.findIndex((step) => step.id === stepId);
  if (index < 0) {
    await markRecoveryRequired(userId, runId, {
      action: 'approve',
      error: `recovery_required: approval step "${stepId}" not found in workflow definition`,
      preserveApproval: true,
    });
    return true;
  }
  const approvalStep = definition.steps[index];
  const nextStepId = approvalStep.next ?? definition.steps[index + 1]?.id ?? null;
  if (stepId) {
    steps[stepId] = approvalStepResult(stepId, true, undefined, at);
  }
  if (nextStepId == null) {
    await completeWorkflowRun(userId, runId, { status: 'succeeded', steps });
    await controllerStore.saveState(userId, runId, {
      state: 'completed',
      pendingApproval: null,
      requestedAction: null,
    });
    return true;
  }
  try {
    const variables = pending.variables ?? record.checkpoint?.variables ?? run.variables;
    const originalMetadata = isPlainRecord(pending.runMetadata)
      ? pending.runMetadata
      : isPlainRecord(run.metadata)
        ? run.metadata
        : {};
    await controllerStore.saveState(userId, runId, {
      state: 'running',
      pendingApproval: null,
      requestedAction: null,
    });
    await startDetachedRun({
      runId,
      workflowId,
      userId,
      variables,
      resume: { startAtStepId: nextStepId, steps, variables },
      metadata: {
        ...originalMetadata,
        triggeredBy: 'recovery',
        ...(originalMetadata.triggeredBy
          ? { originalTriggeredBy: originalMetadata.triggeredBy }
          : {}),
        recoveredFromApprovalStep: stepId,
        ...(pending.stepInput !== undefined ? { approvalInput: pending.stepInput } : {}),
      },
    });
    return true;
  } catch (error) {
    await markRecoveryRequired(userId, runId, {
      action: 'approve',
      error: `recovery_required: failed to relaunch run after approval: ${
        error?.message ?? String(error)
      }`,
      preserveApproval: true,
    });
    return true;
  }
}

/**
 * Parks an awaiting-approval run whose owner replica disappeared with
 * `metadata.recoveryRequired` while keeping `pendingApproval` on the durable
 * control record, so the user can still approve/reject and recovery can retry.
 */
async function parkAwaitingApproval(userId, runId, record) {
  if (typeof controllerStore.hasLocal === 'function' && controllerStore.hasLocal(userId, runId)) {
    return false;
  }
  let run = null;
  try {
    run = typeof getWorkflowRun === 'function' ? await getWorkflowRun(userId, runId) : null;
  } catch (error) {
    logger.warn('[workflows] Failed to read run while parking awaiting approval', error);
  }
  if (run?.metadata?.recoveryRequired != null) {
    return false;
  }
  const pending = record.pendingApproval;
  const stepId = pending?.stepId || record.checkpoint?.nextStepId || run?.nextStepId || '';
  const error = pending
    ? `recovery_required: run is awaiting approval for step "${stepId}" with no live owner`
    : `recovery_required: run is awaiting approval for step "${stepId}" but its pending approval context is missing`;
  await markRecoveryRequired(userId, runId, {
    action: 'awaiting_approval',
    error,
    preserveApproval: pending != null,
  });
  return true;
}

/**
 * Applies a durable control request recorded while no owner replica was live
 * (e.g. after the owning replica crashed and its liveness key expired). The
 * request is claimed atomically first so concurrent recovery workers apply it
 * exactly once. Awaiting-approval records with no requested action are parked
 * with recoveryRequired while staying recoverable.
 */
async function recoverDetachedRun(userId, runId) {
  let record = await controllerStore.getState(userId, runId);
  const requested = record?.requestedAction;
  if (record == null) {
    return false;
  }
  if (requested == null) {
    if (record.state === 'awaiting_approval') {
      return await parkAwaitingApproval(userId, runId, record);
    }
    return false;
  }
  if (typeof controllerStore.claimRequestedAction === 'function') {
    const claimed = await controllerStore.claimRequestedAction(userId, runId, requested.at);
    if (claimed == null) {
      return false;
    }
    record = claimed;
  }
  if (requested.action === 'cancel') {
    await completeWorkflowRun(userId, runId, {
      status: 'cancelled',
      error: requested.reason,
    });
    await controllerStore.saveState(userId, runId, {
      state: 'cancelled',
      requestedAction: null,
      pendingApproval: null,
    });
    return true;
  }
  if (requested.action === 'pause') {
    await markWorkflowRunPaused(userId, runId);
    await controllerStore.saveState(userId, runId, { state: 'paused', requestedAction: null });
    return true;
  }
  if (requested.action === 'resume') {
    if (record.pendingApproval != null) {
      // A resume must not bypass a pending approval gate.
      await controllerStore.saveState(userId, runId, {
        state: 'awaiting_approval',
        requestedAction: null,
      });
      return true;
    }
    await markWorkflowRunRunning(userId, runId);
    await controllerStore.saveState(userId, runId, { state: 'running', requestedAction: null });
    return true;
  }
  if (requested.action === 'approve') {
    return recoverApprovalDecision(userId, runId, record, true, requested);
  }
  if (requested.action === 'reject') {
    return recoverApprovalDecision(userId, runId, record, false, requested);
  }
  return false;
}

function approveDetachedRun(userId, runId) {
  return controllerStore.approve(userId, runId);
}

function rejectDetachedRun(userId, runId, reason) {
  return controllerStore.reject(userId, runId, reason);
}

function newRunId(workflowId) {
  return `${workflowId}-${randomUUID()}`;
}

module.exports = {
  getEngine,
  startDetachedRun,
  pauseDetachedRun,
  resumeDetachedRun,
  cancelDetachedRun,
  approveDetachedRun,
  rejectDetachedRun,
  recoverDetachedRun,
  newRunId,
  controllerStore,
};
