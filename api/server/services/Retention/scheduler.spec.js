const mockRunPurge = jest.fn();
const mockLogger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() };

jest.mock('@librechat/data-schemas', () => ({ logger: mockLogger }));
jest.mock('~/models', () => ({ runRetentionPurge: mockRunPurge }));

const {
  startRetentionScheduler,
  stopRetentionScheduler,
  runScheduledRetentionPurge,
  getRetentionIntervalMs,
} = require('./scheduler');

describe('retention scheduler', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockRunPurge.mockReset();
    mockLogger.info.mockClear();
    mockLogger.warn.mockClear();
    stopRetentionScheduler();
    delete process.env.RETENTION_SCHEDULER_INTERVAL_MS;
  });

  afterEach(() => {
    stopRetentionScheduler();
    jest.useRealTimers();
  });

  it('runs every enabled policy with extended retention fields and aggregates counts', async () => {
    const listEnabledPolicies = jest.fn(async () => [
      {
        tenantId: 'tenant-a',
        scope: 'user',
        targetId: 'u1',
        conversationDays: 30,
        uploadDays: 60,
        auditDays: 365,
        memoryDays: 90,
        artifactDays: 45,
        workflowDays: 120,
        indiaRecordDays: 180,
      },
      { scope: 'workspace', targetId: 'ws-1', conversationDays: 7 },
    ]);
    mockRunPurge
      .mockResolvedValueOnce({
        counts: {
          conversations: 2,
          messages: 5,
          memories: 1,
          artifacts: 2,
          workflows: 1,
          indiaRecords: 3,
          meiliDocuments: 4,
        },
      })
      .mockResolvedValueOnce({ counts: { conversations: 1 } });

    const now = new Date('2026-12-27T00:00:00.000Z');
    const meiliDelete = jest.fn(async () => 0);
    const summary = await runScheduledRetentionPurge({
      listEnabledPolicies,
      runPurge: mockRunPurge,
      meiliDelete,
      now,
    });

    expect(summary).toMatchObject({ policies: 2, purged: 2, failed: 0 });
    expect(summary.counts).toMatchObject({
      conversations: 3,
      messages: 5,
      memories: 1,
      artifacts: 2,
      workflows: 1,
      indiaRecords: 3,
      meiliDocuments: 4,
    });
    expect(mockRunPurge).toHaveBeenCalledTimes(2);
    expect(mockRunPurge).toHaveBeenNthCalledWith(
      1,
      'tenant-a',
      expect.objectContaining({
        scope: 'user',
        targetId: 'u1',
        conversationDays: 30,
        memoryDays: 90,
        artifactDays: 45,
        workflowDays: 120,
        indiaRecordDays: 180,
        dryRun: false,
        now,
        meiliDelete,
      }),
    );
    expect(mockRunPurge).toHaveBeenNthCalledWith(
      2,
      undefined,
      expect.not.objectContaining({ memoryDays: expect.anything() }),
    );
  });

  it('isolates a failing policy and continues with the rest', async () => {
    const listEnabledPolicies = jest.fn(async () => [
      { scope: 'user', targetId: 'bad', conversationDays: 1 },
      { scope: 'user', targetId: 'good', conversationDays: 1 },
    ]);
    mockRunPurge
      .mockRejectedValueOnce(new Error('mongo timeout'))
      .mockResolvedValueOnce({ counts: { conversations: 1 } });

    const summary = await runScheduledRetentionPurge({
      listEnabledPolicies,
      runPurge: mockRunPurge,
    });

    expect(summary).toMatchObject({ policies: 2, purged: 1, failed: 1 });
    expect(mockLogger.warn).toHaveBeenCalledWith(
      '[retention] scheduled purge failed',
      expect.objectContaining({ targetId: 'bad', error: 'mongo timeout' }),
    );
  });

  it('requires a runPurge implementation', async () => {
    await expect(runScheduledRetentionPurge()).rejects.toThrow(/runPurge is required/);
  });

  it('honors RETENTION_SCHEDULER_INTERVAL_MS including 0 to disable', () => {
    expect(getRetentionIntervalMs()).toBe(6 * 60 * 60 * 1000);
    process.env.RETENTION_SCHEDULER_INTERVAL_MS = '60000';
    expect(getRetentionIntervalMs()).toBe(60000);
    process.env.RETENTION_SCHEDULER_INTERVAL_MS = '0';
    expect(getRetentionIntervalMs()).toBe(0);
    expect(startRetentionScheduler()).toBeNull();
  });

  it('only runs on the leader replica and skips follower ticks', async () => {
    process.env.RETENTION_SCHEDULER_INTERVAL_MS = '1000';
    let leader = false;
    const handle = startRetentionScheduler({
      intervalMs: 1000,
      isLeader: async () => leader,
      listEnabledPolicies: async () => [{ scope: 'user', targetId: 'u1', conversationDays: 7 }],
      runPurge: mockRunPurge,
    });
    await jest.advanceTimersByTimeAsync(3000);
    expect(mockRunPurge).not.toHaveBeenCalled();

    leader = true;
    mockRunPurge.mockResolvedValueOnce({ counts: { conversations: 1 } });
    await jest.advanceTimersByTimeAsync(1000);
    expect(mockRunPurge).toHaveBeenCalledTimes(1);
    handle.stop();
  });
});
