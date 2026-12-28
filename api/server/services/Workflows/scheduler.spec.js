/* eslint-disable no-nested-ternary */
jest.mock('@librechat/api', () => {
  const runDueWorkflowTriggers = jest.fn(async (deps) => {
    const now = deps.clock();
    const due = await deps.listDueTriggers(now);
    const result = { scanned: due.length, claimed: 0, started: 0, skipped: 0, failed: 0 };
    for (const record of due) {
      if (record.enabled === false) {
        result.skipped += 1;
        continue;
      }
      const trigger =
        record.type === 'once'
          ? { type: 'once', at: new Date(record.at).toISOString() }
          : record.type === 'interval'
            ? {
                type: 'interval',
                everyMs: record.everyMs,
                anchor: new Date(record.anchor).toISOString(),
              }
            : null;
      if (trigger == null) {
        result.skipped += 1;
        continue;
      }
      const nextRunAt = record.type === 'once' ? null : new Date(now.getTime() + record.everyMs);
      const runId = deps.createRunId(record.workflowId, record.id);
      const claimed = await deps.claimTrigger({
        triggerId: record.id,
        runId,
        now,
        nextRunAt,
      });
      if (!claimed) {
        result.skipped += 1;
        continue;
      }
      result.claimed += 1;
      try {
        await deps.startRun({ runId, triggerId: record.id, workflowId: record.workflowId });
        result.started += 1;
      } catch (error) {
        result.failed += 1;
        await deps.markTriggerError?.(record.id, error.message);
      }
    }
    return result;
  });
  return {
    runDueWorkflowTriggers,
    createWorkflowTriggerLoop: jest.fn((deps) => {
      let stopped = false;
      return {
        stop() {
          stopped = true;
        },
        runNow() {
          if (stopped) {
            return Promise.resolve({ scanned: 0, claimed: 0, started: 0, skipped: 0, failed: 0 });
          }
          return runDueWorkflowTriggers(deps);
        },
        isRunning() {
          return !stopped;
        },
      };
    }),
    nextCronOccurrence: jest.fn((_expression, after) => new Date(after.getTime() + 3_600_000)),
  };
});

jest.mock('~/models', () => ({
  listDueWorkflowTriggers: jest.fn(),
  claimWorkflowTrigger: jest.fn(),
  recordWorkflowTriggerResult: jest.fn(),
  getWorkflow: jest.fn(),
  getUserById: jest.fn(),
}));

jest.mock('./engine', () => ({
  startDetachedRun: jest.fn(),
  newRunId: jest.fn(),
}));

jest.mock('~/server/services/billing/entitlements', () => ({
  enforcer: { check: jest.fn(), record: jest.fn() },
  configForRequest: jest.fn(() => ({})),
}));

const models = require('~/models');
const { startDetachedRun, newRunId } = require('./engine');
const { enforcer, configForRequest } = require('~/server/services/billing/entitlements');
const {
  startWorkflowScheduler,
  stopWorkflowScheduler,
  runWorkflowTriggerTick,
  buildRunnerDeps,
} = require('./scheduler');

const userId = '507f1f77bcf86cd799439011';

describe('workflow trigger scheduler runtime', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    stopWorkflowScheduler();
    newRunId.mockReturnValue('run-1');
    startDetachedRun.mockResolvedValue(undefined);
    enforcer.check.mockResolvedValue({ allowed: true, limit: -1, used: 0, remaining: -1 });
    enforcer.record.mockResolvedValue(undefined);
    configForRequest.mockReturnValue({});
    models.getUserById.mockResolvedValue({ subscriptionTier: 'pro' });
  });

  afterEach(() => {
    stopWorkflowScheduler();
  });

  it('claims due triggers and starts a detached run with schedule metadata', async () => {
    const now = new Date('2026-01-01T01:00:00.000Z');
    models.listDueWorkflowTriggers.mockResolvedValue([
      {
        _id: 't1',
        workflowId: 'wf-1',
        type: 'interval',
        enabled: true,
        everyMs: 60_000,
        anchor: new Date('2026-01-01T00:00:00.000Z'),
      },
    ]);
    models.claimWorkflowTrigger.mockResolvedValue({ _id: 't1' });
    models.getWorkflow.mockResolvedValue({
      _id: 'wf-1',
      enabled: true,
      createdBy: { toString: () => userId },
    });

    const result = await runWorkflowTriggerTick({ clock: () => now });
    expect(result).toEqual({ scanned: 1, claimed: 1, started: 1, skipped: 0, failed: 0 });
    expect(models.claimWorkflowTrigger).toHaveBeenCalledWith('t1', {
      now,
      runId: 'run-1',
      nextRunAt: new Date('2026-01-01T01:01:00.000Z'),
    });
    expect(startDetachedRun).toHaveBeenCalledWith({
      runId: 'run-1',
      workflowId: 'wf-1',
      userId,
      metadata: { triggeredBy: 'schedule', triggerId: 't1' },
    });
    expect(enforcer.check).toHaveBeenCalledWith({
      userId,
      plan: 'pro',
      resource: 'workflowExecutions',
      window: 'month',
      config: {},
    });
    expect(enforcer.record).toHaveBeenCalledWith({
      userId,
      resource: 'workflowExecutions',
      value: 1,
      unit: 'run',
      metadata: { workflowId: 'wf-1', runId: 'run-1', triggerId: 't1' },
    });
  });

  it('records lastError when the workflow is disabled or missing and skips lost claims', async () => {
    const now = new Date('2026-01-01T01:00:00.000Z');
    models.listDueWorkflowTriggers.mockResolvedValue([
      { _id: 't1', workflowId: 'wf-1', type: 'once', at: new Date('2026-01-01T00:30:00.000Z') },
      {
        _id: 't2',
        workflowId: 'wf-2',
        type: 'interval',
        everyMs: 60_000,
        anchor: new Date('2026-01-01T00:00:00.000Z'),
      },
    ]);
    models.claimWorkflowTrigger.mockResolvedValueOnce({ _id: 't1' }).mockResolvedValueOnce(null);
    models.getWorkflow.mockResolvedValueOnce({ _id: 'wf-1', enabled: false, createdBy: userId });

    const result = await runWorkflowTriggerTick({ clock: () => now });
    expect(result).toEqual({ scanned: 2, claimed: 1, started: 0, skipped: 1, failed: 1 });
    expect(startDetachedRun).not.toHaveBeenCalled();
    expect(models.recordWorkflowTriggerResult).toHaveBeenCalledWith('t1', {
      error: 'workflow_disabled',
    });
  });

  it('enforces the workflow execution cap and fails open on entitlement errors', async () => {
    const now = new Date('2026-01-01T01:00:00.000Z');
    models.listDueWorkflowTriggers.mockResolvedValue([
      { _id: 't1', workflowId: 'wf-1', type: 'once', at: new Date('2026-01-01T00:30:00.000Z') },
      { _id: 't2', workflowId: 'wf-2', type: 'once', at: new Date('2026-01-01T00:30:00.000Z') },
    ]);
    models.claimWorkflowTrigger.mockResolvedValue({ _id: 't' });
    models.getWorkflow.mockResolvedValue({ _id: 'wf-1', enabled: true, createdBy: userId });
    enforcer.check
      .mockResolvedValueOnce({ allowed: false, limit: 5, used: 5, remaining: 0 })
      .mockRejectedValueOnce(new Error('billing down'));

    const result = await runWorkflowTriggerTick({ clock: () => now });
    expect(result).toEqual({ scanned: 2, claimed: 2, started: 1, skipped: 0, failed: 1 });
    expect(models.recordWorkflowTriggerResult).toHaveBeenCalledWith('t1', {
      error: 'workflow_run_cap_reached',
    });
    expect(startDetachedRun).toHaveBeenCalledTimes(1);
  });

  it('maps Mongo trigger rows into runner records', async () => {
    const deps = buildRunnerDeps({
      clock: () => new Date('2026-01-01T00:00:00.000Z'),
      listDueTriggers: undefined,
      claimTrigger: undefined,
      startRun: undefined,
      createRunId: undefined,
    });
    models.listDueWorkflowTriggers.mockResolvedValueOnce([
      {
        _id: { toString: () => 't1' },
        workflowId: { toString: () => 'wf-1' },
        type: 'cron',
        enabled: true,
        expression: '0 9 * * *',
        timezone: 'UTC',
      },
    ]);
    expect(await deps.listDueTriggers(new Date('2026-01-01T00:00:00.000Z'))).toEqual([
      {
        id: 't1',
        workflowId: 'wf-1',
        type: 'cron',
        enabled: true,
        at: undefined,
        everyMs: undefined,
        anchor: undefined,
        expression: '0 9 * * *',
        timezone: 'UTC',
      },
    ]);
  });

  it('guards against duplicate loops in one process', () => {
    const deps = {
      listDueTriggers: jest.fn(async () => []),
      claimTrigger: jest.fn(async () => false),
      startRun: jest.fn(),
      createRunId: jest.fn(() => 'run-x'),
    };
    const first = startWorkflowScheduler({ intervalMs: 60_000, runOnStart: false, deps });
    const second = startWorkflowScheduler({ intervalMs: 60_000, runOnStart: false, deps });
    expect(second).toBe(first);
    expect(first.isRunning()).toBe(true);
    first.stop();
    expect(first.isRunning()).toBe(false);
    const third = startWorkflowScheduler({ intervalMs: 60_000, runOnStart: false, deps });
    expect(third).not.toBe(first);
    third.stop();
  });
});
