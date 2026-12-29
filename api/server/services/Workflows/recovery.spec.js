jest.mock('~/models', () => ({
  listWorkflowControlRecords: jest.fn(),
}));

jest.mock('./engine', () => ({
  recoverDetachedRun: jest.fn(),
}));

const models = require('~/models');
const { recoverDetachedRun } = require('./engine');
const {
  startWorkflowRecovery,
  stopWorkflowRecovery,
  runWorkflowRecoveryTick,
} = require('./recovery');

const userId = '507f1f77bcf86cd799439011';

describe('workflow recovery runtime', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    stopWorkflowRecovery();
    recoverDetachedRun.mockResolvedValue(true);
  });

  afterEach(() => {
    stopWorkflowRecovery();
  });

  it('applies persisted control requests and counts successes/failures', async () => {
    models.listWorkflowControlRecords.mockResolvedValue([
      {
        user: { toString: () => userId },
        runId: 'run-1',
        requestedAction: { action: 'cancel', at: 'x' },
      },
      { user: userId, runId: 'run-2', requestedAction: { action: 'approve', at: 'y' } },
      { user: userId, runId: 'run-3', requestedAction: { action: 'pause', at: 'z' } },
      { runId: 'missing-user', requestedAction: { action: 'pause', at: 'w' } },
    ]);
    recoverDetachedRun
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false)
      .mockRejectedValueOnce(new Error('boom'));

    const result = await runWorkflowRecoveryTick();
    expect(models.listWorkflowControlRecords).toHaveBeenCalledWith({
      recoverableOnly: true,
      limit: 50,
    });
    expect(recoverDetachedRun).toHaveBeenNthCalledWith(1, userId, 'run-1');
    expect(recoverDetachedRun).toHaveBeenNthCalledWith(2, userId, 'run-2');
    expect(recoverDetachedRun).toHaveBeenNthCalledWith(3, userId, 'run-3');
    expect(result).toEqual({ scanned: 4, recovered: 1, failed: 1 });
  });

  it('fails soft when listing records throws', async () => {
    models.listWorkflowControlRecords.mockRejectedValueOnce(new Error('mongo down'));
    expect(await runWorkflowRecoveryTick()).toEqual({ scanned: 0, recovered: 0, failed: 1 });
  });

  it('supports injected overrides and returns zeros when no list method exists', async () => {
    const recover = jest.fn(async () => true);
    const listRecoverable = jest.fn(async () => [{ userId, runId: 'run-9' }]);
    expect(await runWorkflowRecoveryTick({ listRecoverable, recover, limit: 5 })).toEqual({
      scanned: 1,
      recovered: 1,
      failed: 0,
    });
    expect(recover).toHaveBeenCalledWith(userId, 'run-9');

    const original = models.listWorkflowControlRecords;
    models.listWorkflowControlRecords = undefined;
    expect(await runWorkflowRecoveryTick()).toEqual({ scanned: 0, recovered: 0, failed: 0 });
    models.listWorkflowControlRecords = original;
  });

  it('guards against duplicate recovery loops and stops cleanly', async () => {
    const deps = { listRecoverable: jest.fn(async () => []), recover: jest.fn() };
    const first = startWorkflowRecovery({ intervalMs: 60_000, runOnStart: false, deps });
    const second = startWorkflowRecovery({ intervalMs: 60_000, runOnStart: false, deps });
    expect(second).toBe(first);
    expect(first.isRunning()).toBe(true);
    expect(await first.runNow()).toEqual({ scanned: 0, recovered: 0, failed: 0 });
    first.stop();
    expect(first.isRunning()).toBe(false);
    expect(await first.runNow()).toEqual({ scanned: 0, recovered: 0, failed: 0 });
    const third = startWorkflowRecovery({ intervalMs: 60_000, runOnStart: false, deps });
    expect(third).not.toBe(first);
    third.stop();
  });

  it('runs once immediately by default', async () => {
    models.listWorkflowControlRecords.mockResolvedValue([]);
    const handle = startWorkflowRecovery({ intervalMs: 60_000 });
    await handle.runNow();
    expect(models.listWorkflowControlRecords).toHaveBeenCalled();
    handle.stop();
  });

  it('runs tenant-stamped records inside their tenant context', async () => {
    const { getTenantId } = require('@librechat/data-schemas');
    let observedTenant;
    const recover = jest.fn(async () => {
      observedTenant = getTenantId();
      return true;
    });
    const listRecoverable = jest.fn(async () => [
      { userId, runId: 'run-tenant', tenantId: 'tenant-a' },
    ]);
    expect(await runWorkflowRecoveryTick({ listRecoverable, recover })).toEqual({
      scanned: 1,
      recovered: 1,
      failed: 0,
    });
    expect(observedTenant).toBe('tenant-a');
  });
});
