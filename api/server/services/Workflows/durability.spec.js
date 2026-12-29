const mockControllerStore = {
  register: jest.fn(),
  release: jest.fn(),
  saveState: jest.fn(),
  saveCheckpoint: jest.fn(),
  getState: jest.fn(),
  claimRequestedAction: jest.fn(),
  pause: jest.fn(),
  resume: jest.fn(),
  cancel: jest.fn(),
  approve: jest.fn(),
  reject: jest.fn(),
  hasLocal: jest.fn(() => false),
};
const mockCreateWorkflowControllerStore = jest.fn((options) => {
  mockCreateWorkflowControllerStore.lastOptions = options;
  return mockControllerStore;
});
const mockEngineStart = jest.fn();
const mockCreateWorkflowEngine = jest.fn((deps) => {
  mockCreateWorkflowEngine.lastDeps = deps;
  return { start: mockEngineStart };
});
const mockParseWorkflowDefinition = jest.fn((raw) => raw);

jest.mock('@librechat/api', () => ({
  createWorkflowEngine: (...args) => mockCreateWorkflowEngine(...args),
  createLocalWorkflowExecutor: jest.fn(() => ({})),
  createWorkflowMcpToolHandler: jest.fn(() => ({})),
  createWorkflowControllerStore: (...args) => mockCreateWorkflowControllerStore(...args),
  parseWorkflowDefinition: (...args) => mockParseWorkflowDefinition(...args),
  cacheConfig: { USE_REDIS: false, REDIS_KEY_PREFIX: '' },
  ioredisClient: null,
  duplicateIoRedisClient: jest.fn(),
  createIoRedisSubscriber: jest.fn(),
}));

jest.mock('./mcpRuntime', () => ({
  createWorkflowMcpRuntime: jest.fn(() => ({})),
}));

jest.mock('~/models', () => ({
  getWorkflow: jest.fn(),
  startWorkflowRun: jest.fn(),
  getWorkflowRun: jest.fn(),
  markWorkflowRunRunning: jest.fn(),
  markWorkflowRunPaused: jest.fn(),
  completeWorkflowRun: jest.fn(),
  recordWorkflowRunStep: jest.fn(),
  recordWorkflowApprovalAudit: jest.fn(),
  markWorkflowRunRecoveryRequired: jest.fn(),
  saveWorkflowControlRecord: jest.fn(),
  getWorkflowControlRecord: jest.fn(),
  claimWorkflowControlAction: jest.fn(),
  deleteWorkflowControlRecord: jest.fn(),
}));

const models = require('~/models');
const { getEngine, startDetachedRun, recoverDetachedRun, controllerStore } = require('./engine');

const userId = '507f1f77bcf86cd799439011';
const workflowId = '507f1f77bcf86cd799439012';

function makeRecord(overrides = {}) {
  return {
    userId,
    runId: 'run-1',
    state: 'awaiting_approval',
    updatedAt: '2026-01-01T00:00:00.000Z',
    requestedAction: { action: 'approve', at: '2026-01-01T00:00:02.000Z' },
    pendingApproval: { stepId: 'gate', prompt: 'Ship?', requestedAt: '2026-01-01T00:00:01.000Z' },
    checkpoint: {
      steps: { a: { stepId: 'a', status: 'succeeded', attempts: 1 } },
      variables: { x: 1 },
      nextStepId: 'gate',
    },
    ...overrides,
  };
}

describe('workflow engine durability wiring', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    controllerStore.getState.mockResolvedValue(null);
    controllerStore.claimRequestedAction.mockResolvedValue(null);
    controllerStore.register.mockResolvedValue(undefined);
    controllerStore.release.mockResolvedValue(undefined);
    controllerStore.saveState.mockResolvedValue(undefined);
    controllerStore.saveCheckpoint.mockResolvedValue(undefined);
    mockEngineStart.mockReturnValue({
      runId: 'run-1',
      controller: { pause() {}, resume() {}, cancel() {} },
      completion: Promise.resolve({ state: 'completed' }),
    });
    models.getWorkflowRun.mockResolvedValue({
      runId: 'run-1',
      workflowId: { toString: () => workflowId },
      status: 'paused',
      steps: {},
      nextStepId: 'gate',
    });
    models.getWorkflow.mockResolvedValue({
      _id: workflowId,
      enabled: true,
      definition: {
        steps: [
          { id: 'a', type: 'transform' },
          { id: 'gate', type: 'approval' },
          { id: 'after', type: 'transform' },
        ],
      },
    });
  });

  it('builds a Mongo-backed durable store when Redis is absent', async () => {
    const options = mockCreateWorkflowControllerStore.lastOptions;
    expect(options).toBeDefined();
    expect(options.durableStore).toEqual(
      expect.objectContaining({
        save: expect.any(Function),
        get: expect.any(Function),
        claimAction: expect.any(Function),
        delete: expect.any(Function),
      }),
    );
    const durable = options.durableStore;
    const record = makeRecord();
    await durable.save(record);
    expect(models.saveWorkflowControlRecord).toHaveBeenCalledWith({
      userId,
      runId: 'run-1',
      state: 'awaiting_approval',
      updatedAt: '2026-01-01T00:00:00.000Z',
      requestedAction: record.requestedAction,
      pendingApproval: record.pendingApproval,
      checkpoint: record.checkpoint,
    });

    models.getWorkflowControlRecord.mockResolvedValueOnce({
      user: userId,
      runId: 'run-1',
      state: 'awaiting_approval',
      updatedAt: new Date('2026-01-01T00:00:03.000Z'),
      requestedAction: record.requestedAction,
      pendingApproval: record.pendingApproval,
      checkpoint: record.checkpoint,
    });
    const loaded = await durable.get(userId, 'run-1');
    expect(loaded).toMatchObject({
      userId,
      runId: 'run-1',
      state: 'awaiting_approval',
      updatedAt: '2026-01-01T00:00:03.000Z',
      requestedAction: record.requestedAction,
    });

    models.claimWorkflowControlAction.mockResolvedValueOnce({
      user: userId,
      runId: 'run-1',
      state: 'awaiting_approval',
      updatedAt: '2026-01-01T00:00:03.000Z',
      requestedAction: record.requestedAction,
    });
    const claimed = await durable.claimAction(userId, 'run-1', record.requestedAction.at);
    expect(claimed?.requestedAction).toEqual(record.requestedAction);
    expect(models.claimWorkflowControlAction).toHaveBeenCalledWith(
      userId,
      'run-1',
      record.requestedAction.at,
    );
    await durable.delete(userId, 'run-1');
    expect(models.deleteWorkflowControlRecord).toHaveBeenCalledWith(userId, 'run-1');
  });

  it('relaunches an approved crashed-owner run from its persisted checkpoint', async () => {
    const record = makeRecord();
    controllerStore.getState.mockResolvedValueOnce(record);
    controllerStore.claimRequestedAction.mockResolvedValueOnce(record);

    await expect(recoverDetachedRun(userId, 'run-1')).resolves.toBe(true);
    expect(controllerStore.claimRequestedAction).toHaveBeenCalledWith(
      userId,
      'run-1',
      record.requestedAction.at,
    );
    expect(models.recordWorkflowApprovalAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        user: userId,
        runId: 'run-1',
        workflowId,
        stepId: 'gate',
        decision: 'approved',
      }),
    );
    expect(controllerStore.saveState).toHaveBeenCalledWith(userId, 'run-1', {
      state: 'running',
      pendingApproval: null,
      requestedAction: null,
    });
    expect(mockEngineStart).toHaveBeenCalledWith(
      expect.objectContaining({
        runId: 'run-1',
        workflowId,
        userId,
        variables: { x: 1 },
        resume: {
          startAtStepId: 'after',
          variables: { x: 1 },
          steps: expect.objectContaining({
            a: expect.objectContaining({ status: 'succeeded' }),
            gate: expect.objectContaining({
              status: 'succeeded',
              output: { approved: true, stepId: 'gate' },
            }),
          }),
        },
        metadata: expect.objectContaining({ triggeredBy: 'recovery' }),
      }),
    );
    expect(controllerStore.register).toHaveBeenCalledWith(userId, 'run-1', expect.any(Object));
  });

  it('completes the run when the approved gate was the last step', async () => {
    const record = makeRecord();
    controllerStore.getState.mockResolvedValueOnce(record);
    controllerStore.claimRequestedAction.mockResolvedValueOnce(record);
    models.getWorkflow.mockResolvedValueOnce({
      _id: workflowId,
      enabled: true,
      definition: { steps: [{ id: 'gate', type: 'approval' }] },
    });

    await expect(recoverDetachedRun(userId, 'run-1')).resolves.toBe(true);
    expect(models.completeWorkflowRun).toHaveBeenCalledWith(
      userId,
      'run-1',
      expect.objectContaining({
        status: 'succeeded',
        steps: expect.objectContaining({
          gate: expect.objectContaining({ status: 'succeeded' }),
        }),
      }),
    );
    expect(controllerStore.saveState).toHaveBeenCalledWith(userId, 'run-1', {
      state: 'completed',
      pendingApproval: null,
      requestedAction: null,
    });
    expect(mockEngineStart).not.toHaveBeenCalled();
  });

  it('marks recovery required and audits when approval cannot be relaunched', async () => {
    const record = makeRecord();
    controllerStore.getState.mockResolvedValueOnce(record);
    controllerStore.claimRequestedAction.mockResolvedValueOnce(record);
    models.getWorkflow.mockResolvedValueOnce(null);

    await expect(recoverDetachedRun(userId, 'run-1')).resolves.toBe(true);
    expect(models.markWorkflowRunRecoveryRequired).toHaveBeenCalledWith(
      userId,
      'run-1',
      expect.objectContaining({
        action: 'approve',
        error: expect.stringContaining('recovery_required'),
      }),
    );
    expect(controllerStore.saveState).toHaveBeenCalledWith(userId, 'run-1', {
      state: 'awaiting_approval',
      requestedAction: null,
    });
    expect(models.recordWorkflowApprovalAudit).toHaveBeenCalledWith(
      expect.objectContaining({ decision: 'approved' }),
    );
  });

  it('persists approval request context (step input, metadata, variables) on the control record', async () => {
    getEngine();
    const deps = mockCreateWorkflowEngine.lastDeps;
    models.getWorkflowRun.mockResolvedValueOnce({
      runId: 'run-1',
      workflowId: { toString: () => workflowId },
      metadata: { triggeredBy: 'manual', source: 'api' },
      variables: { fromRun: true },
    });
    controllerStore.getState.mockResolvedValueOnce({
      userId,
      runId: 'run-1',
      state: 'running',
      checkpoint: { variables: { x: 1 } },
    });

    deps.onEvent({
      type: 'run.approval_requested',
      runId: 'run-1',
      workflowId,
      userId,
      state: 'paused',
      at: '2026-01-01T00:00:01.000Z',
      stepId: 'gate',
      message: 'Ship?',
      data: { stepId: 'gate', stepInput: { prompt: 'Ship?', action: 'deploy' } },
    });
    await new Promise((resolve) => setImmediate(resolve));

    expect(controllerStore.saveState).toHaveBeenCalledWith(userId, 'run-1', {
      state: 'awaiting_approval',
      pendingApproval: expect.objectContaining({
        stepId: 'gate',
        prompt: 'Ship?',
        requestedAt: '2026-01-01T00:00:01.000Z',
        workflowId,
        stepInput: { prompt: 'Ship?', action: 'deploy' },
        runMetadata: { triggeredBy: 'manual', source: 'api' },
        variables: { x: 1 },
      }),
    });
  });

  it('restores persisted approval context and action payload when relaunching', async () => {
    const record = makeRecord({
      pendingApproval: {
        stepId: 'gate',
        prompt: 'Ship?',
        requestedAt: '2026-01-01T00:00:01.000Z',
        workflowId,
        stepInput: { action: 'deploy' },
        runMetadata: { triggeredBy: 'manual', source: 'api' },
        variables: { y: 2 },
      },
    });
    controllerStore.getState.mockResolvedValueOnce(record);
    controllerStore.claimRequestedAction.mockResolvedValueOnce(record);

    await expect(recoverDetachedRun(userId, 'run-1')).resolves.toBe(true);
    expect(mockEngineStart).toHaveBeenCalledWith(
      expect.objectContaining({
        variables: { y: 2 },
        resume: expect.objectContaining({ variables: { y: 2 } }),
        metadata: expect.objectContaining({
          triggeredBy: 'recovery',
          originalTriggeredBy: 'manual',
          source: 'api',
          recoveredFromApprovalStep: 'gate',
          approvalInput: { action: 'deploy' },
        }),
      }),
    );
  });

  it('parks awaiting-approval records without a requested action but keeps them recoverable', async () => {
    const record = makeRecord({
      requestedAction: undefined,
      state: 'awaiting_approval',
    });
    controllerStore.getState.mockResolvedValueOnce(record);
    await expect(recoverDetachedRun(userId, 'run-1')).resolves.toBe(true);
    expect(models.markWorkflowRunRecoveryRequired).toHaveBeenCalledWith(
      userId,
      'run-1',
      expect.objectContaining({
        action: 'awaiting_approval',
        error: expect.stringContaining('recovery_required'),
      }),
    );
    expect(controllerStore.saveState).toHaveBeenCalledWith(userId, 'run-1', {
      state: 'awaiting_approval',
      requestedAction: null,
    });
    expect(models.completeWorkflowRun).not.toHaveBeenCalled();
    expect(controllerStore.claimRequestedAction).not.toHaveBeenCalled();

    // Already parked: no duplicate write on the next recovery tick.
    controllerStore.saveState.mockClear();
    controllerStore.getState.mockResolvedValueOnce(record);
    models.getWorkflowRun.mockResolvedValueOnce({
      runId: 'run-1',
      workflowId,
      status: 'paused',
      metadata: { recoveryRequired: { action: 'awaiting_approval' } },
    });
    await expect(recoverDetachedRun(userId, 'run-1')).resolves.toBe(false);
    expect(controllerStore.saveState).not.toHaveBeenCalled();

    // A live local owner is not parked.
    controllerStore.getState.mockResolvedValueOnce(record);
    controllerStore.hasLocal.mockReturnValueOnce(true);
    await expect(recoverDetachedRun(userId, 'run-1')).resolves.toBe(false);
    expect(controllerStore.saveState).not.toHaveBeenCalled();
  });

  it('applies a rejected approval decision with reason, failure state and audit', async () => {
    const record = makeRecord({
      requestedAction: { action: 'reject', reason: 'not ready', at: '2026-01-01T00:00:04.000Z' },
    });
    controllerStore.getState.mockResolvedValueOnce(record);
    controllerStore.claimRequestedAction.mockResolvedValueOnce(record);

    await expect(recoverDetachedRun(userId, 'run-1')).resolves.toBe(true);
    expect(models.completeWorkflowRun).toHaveBeenCalledWith(
      userId,
      'run-1',
      expect.objectContaining({
        status: 'failed',
        error: 'approval_rejected: not ready',
        steps: expect.objectContaining({
          gate: expect.objectContaining({
            status: 'failed',
            error: 'approval_rejected: not ready',
          }),
        }),
      }),
    );
    expect(models.recordWorkflowApprovalAudit).toHaveBeenCalledWith(
      expect.objectContaining({ decision: 'rejected', reason: 'not ready' }),
    );
    expect(controllerStore.saveState).toHaveBeenCalledWith(userId, 'run-1', {
      state: 'failed',
      pendingApproval: null,
      requestedAction: null,
    });
  });

  it('returns false when the action was already claimed or none is pending', async () => {
    const record = makeRecord();
    controllerStore.getState.mockResolvedValueOnce(record);
    controllerStore.claimRequestedAction.mockResolvedValueOnce(null);
    await expect(recoverDetachedRun(userId, 'run-1')).resolves.toBe(false);
    expect(models.completeWorkflowRun).not.toHaveBeenCalled();

    controllerStore.getState.mockResolvedValueOnce(null);
    await expect(recoverDetachedRun(userId, 'run-1')).resolves.toBe(false);
  });

  it('applies cancel/pause/resume control requests', async () => {
    const cancelRecord = makeRecord({
      state: 'running',
      pendingApproval: undefined,
      requestedAction: { action: 'cancel', reason: 'stop', at: 't1' },
    });
    controllerStore.getState.mockResolvedValueOnce(cancelRecord);
    controllerStore.claimRequestedAction.mockResolvedValueOnce(cancelRecord);
    await expect(recoverDetachedRun(userId, 'run-1')).resolves.toBe(true);
    expect(models.completeWorkflowRun).toHaveBeenCalledWith(userId, 'run-1', {
      status: 'cancelled',
      error: 'stop',
    });
    expect(controllerStore.saveState).toHaveBeenCalledWith(userId, 'run-1', {
      state: 'cancelled',
      requestedAction: null,
      pendingApproval: null,
    });

    const pauseRecord = makeRecord({
      state: 'running',
      pendingApproval: undefined,
      requestedAction: { action: 'pause', at: 't2' },
    });
    controllerStore.getState.mockResolvedValueOnce(pauseRecord);
    controllerStore.claimRequestedAction.mockResolvedValueOnce(pauseRecord);
    await expect(recoverDetachedRun(userId, 'run-1')).resolves.toBe(true);
    expect(models.markWorkflowRunPaused).toHaveBeenCalledWith(userId, 'run-1');

    const resumeRecord = makeRecord({
      state: 'paused',
      pendingApproval: undefined,
      requestedAction: { action: 'resume', at: 't3' },
    });
    controllerStore.getState.mockResolvedValueOnce(resumeRecord);
    controllerStore.claimRequestedAction.mockResolvedValueOnce(resumeRecord);
    await expect(recoverDetachedRun(userId, 'run-1')).resolves.toBe(true);
    expect(models.markWorkflowRunRunning).toHaveBeenCalledWith(userId, 'run-1');

    // Resume must not bypass a pending approval gate.
    const gateRecord = makeRecord({
      state: 'awaiting_approval',
      requestedAction: { action: 'resume', at: 't4' },
    });
    controllerStore.getState.mockResolvedValueOnce(gateRecord);
    controllerStore.claimRequestedAction.mockResolvedValueOnce(gateRecord);
    models.markWorkflowRunRunning.mockClear();
    await expect(recoverDetachedRun(userId, 'run-1')).resolves.toBe(true);
    expect(models.markWorkflowRunRunning).not.toHaveBeenCalled();
    expect(controllerStore.saveState).toHaveBeenCalledWith(userId, 'run-1', {
      state: 'awaiting_approval',
      requestedAction: null,
    });
  });

  it('passes resume state through startDetachedRun', async () => {
    await startDetachedRun({
      runId: 'run-resume',
      workflowId,
      userId,
      resume: { startAtStepId: 'after', steps: {}, variables: {} },
    });
    expect(mockEngineStart).toHaveBeenCalledWith(
      expect.objectContaining({
        runId: 'run-resume',
        resume: { startAtStepId: 'after', steps: {}, variables: {} },
      }),
    );
    expect(getEngine()).toBeDefined();
  });
});
