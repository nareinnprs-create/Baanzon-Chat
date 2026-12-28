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
