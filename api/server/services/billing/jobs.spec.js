const mockCleanupImages = jest.fn(async () => 0);
const mockSendExpiryReminder = jest.fn(async () => {});
const mockLoadModelAssignments = jest.fn(async () => {});

jest.mock('./student', () => ({
  cleanupImages: mockCleanupImages,
  sendExpiryReminder: mockSendExpiryReminder,
}));

jest.mock('./modelRouter', () => ({
  loadModelAssignments: mockLoadModelAssignments,
}));

jest.mock('@librechat/data-schemas', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

jest.mock('mongoose', () => ({
  connection: { db: null, readyState: 0 },
}));

const jobs = require('./jobs');

describe('billing jobs leader wiring', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockCleanupImages.mockClear();
    mockLoadModelAssignments.mockClear();
    jobs.stopBillingJobs();
  });

  afterEach(() => {
    jobs.stopBillingJobs();
    jest.useRealTimers();
  });

  it('does not run housekeeping on a follower replica', async () => {
    const run = jest.fn(async () => {});
    const { startLeaderTimer } = require('~/server/services/leader');
    const timer = startLeaderTimer({
      name: 'billing-test',
      intervalMs: 1000,
      run,
      isLeader: async () => false,
      runOnStart: false,
    });
    await jest.advanceTimersByTimeAsync(3000);
    expect(run).not.toHaveBeenCalled();
    timer.stop();
  });

  it('starts leader-guarded timers and still refreshes model assignments on every replica', async () => {
    jobs.startBillingJobs({ isLeader: async () => false });
    expect(mockLoadModelAssignments).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(60 * 1000);
    expect(mockLoadModelAssignments).toHaveBeenCalledTimes(2);
    expect(mockCleanupImages).not.toHaveBeenCalled();
    expect(mockSendExpiryReminder).not.toHaveBeenCalled();
  });
});

describe('India recurring renewal job', () => {
  it('scans due users, runs renewals and notifies dunning/suspension failures', async () => {
    const notified = [];
    const runRenewals = jest.fn(async ({ userId }) =>
      userId === 'u2'
        ? {
            processed: 1,
            renewedCount: 0,
            failedCount: 1,
            failed: [
              {
                attempts: 3,
                suspended: true,
                reason: 'declined',
                subscription: { id: 's2', planId: 'sme-monthly', planName: 'SME Monthly Growth' },
              },
            ],
          }
        : { processed: 1, renewedCount: 1, failedCount: 0, failed: [] },
    );
    const summary = await jobs.processIndiaRenewals({
      now: new Date('2027-01-03T00:00:00.000Z'),
      deps: {
        listDueUsers: async () => ['u1', 'u2'],
        runRenewals,
        notify: async (notification) => notified.push(notification),
      },
    });
    expect(summary).toEqual({ users: 2, processed: 2, renewed: 1, failed: 1, notified: 1 });
    expect(runRenewals).toHaveBeenCalledTimes(2);
    expect(notified[0]).toMatchObject({
      userId: 'u2',
      type: 'system',
      data: {
        kind: 'india_renewal_suspended',
        subscriptionId: 's2',
        attempts: 3,
      },
    });
  });

  it('applies pending plan changes only when due', async () => {
    const apply = jest.fn(async (userId) => ({ tier: 'lite', userId }));
    const summary = await jobs.processPendingPlanChanges({
      now: new Date('2027-01-10T00:00:00.000Z'),
      listUsers: async () => ['u1', 'u2'],
      apply,
    });
    expect(summary).toEqual({ checked: 2, applied: 2 });
    expect(apply).toHaveBeenCalledWith('u1', { now: new Date('2027-01-10T00:00:00.000Z') });
  });
});
