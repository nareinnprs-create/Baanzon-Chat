const { randomUUID } = require('crypto');
const {
  createWorkflowEngine,
  createLocalWorkflowExecutor,
  createWorkflowMcpToolHandler,
  createWorkflowControllerStore,
  cacheConfig,
  ioredisClient,
  duplicateIoRedisClient,
  createIoRedisSubscriber,
} = require('@librechat/api');
const { logger } = require('@librechat/data-schemas');
const { createWorkflowMcpRuntime } = require('./mcpRuntime');
const {
  getWorkflow,
  startWorkflowRun,
  getWorkflowRun,
  markWorkflowRunRunning,
  markWorkflowRunPaused,
  completeWorkflowRun,
  recordWorkflowRunStep,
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
      },
    },
    executor: createLocalWorkflowExecutor({
      mcpTool: createWorkflowMcpToolHandler(createWorkflowMcpRuntime()),
    }),
    logger,
  });
}

function getEngine() {
  if (engineInstance == null) {
    engineInstance = buildEngine();
  }
  return engineInstance;
}

function buildControllerStore() {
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
    });
  }
  return createWorkflowControllerStore();
}

const controllerStore = buildControllerStore();

/** Starts a detached run and returns its handle for cancellation. */
async function startDetachedRun({ runId, workflowId, userId, variables, metadata }) {
  const handle = getEngine().start({
    runId,
    workflowId,
    userId,
    variables,
    metadata,
  });
  await controllerStore.register(userId, runId, handle.controller);
  const release = () => {
    void controllerStore.release(userId, runId);
  };
  handle.completion.then(release, release);
  return handle;
}

function pauseDetachedRun(userId, runId) {
  return controllerStore.pause(userId, runId);
}

function resumeDetachedRun(userId, runId) {
  return controllerStore.resume(userId, runId);
}

function cancelDetachedRun(userId, runId, reason) {
  return controllerStore.cancel(userId, runId, reason);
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
  newRunId,
  controllerStore,
};
