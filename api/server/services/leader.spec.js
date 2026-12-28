const { startLeaderTimer, runIfLeader, defaultIsLeader } = require('./leader');

const flush = () => new Promise((resolve) => setImmediate(resolve));

describe('leader helper', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('falls back to single-process leadership when @librechat/api is mocked without isLeader', async () => {
    await expect(defaultIsLeader()).resolves.toBe(true);
  });

  it('runs a tick only when isLeader resolves true', async () => {
    const run = jest.fn(async () => {});
    let leader = false;
    const timer = startLeaderTimer({
      name: 'test-job',
      intervalMs: 60_000,
      run,
      isLeader: async () => leader,
      runOnStart: false,
    });
    try {
      await timer.tick();
      expect(run).not.toHaveBeenCalled();
      leader = true;
      await timer.tick();
      expect(run).toHaveBeenCalledTimes(1);
    } finally {
      timer.stop();
    }
  });

  it('re-checks leadership on every interval so a demoted replica stops running', async () => {
    jest.useFakeTimers();
    const run = jest.fn(async () => {});
    let leader = true;
    const timer = startLeaderTimer({
      name: 'interval-job',
      intervalMs: 1000,
      run,
      isLeader: async () => leader,
      runOnStart: false,
    });
    try {
      await jest.advanceTimersByTimeAsync(1000);
      expect(run).toHaveBeenCalledTimes(1);
      leader = false;
      await jest.advanceTimersByTimeAsync(1000);
      expect(run).toHaveBeenCalledTimes(1);
      leader = true;
      await jest.advanceTimersByTimeAsync(1000);
      expect(run).toHaveBeenCalledTimes(2);
    } finally {
      timer.stop();
    }
  });

  it('skips overlapping ticks while a run is in flight', async () => {
    let release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    const run = jest.fn(async () => gate);
    const timer = startLeaderTimer({
      name: 'overlap-job',
      intervalMs: 60_000,
      run,
      isLeader: async () => true,
      runOnStart: false,
    });
    try {
      const first = timer.tick();
      await timer.tick();
      expect(run).toHaveBeenCalledTimes(1);
      release();
      await first;
      await timer.tick();
      expect(run).toHaveBeenCalledTimes(2);
    } finally {
      timer.stop();
    }
  });

  it('swallows run errors and keeps the timer alive', async () => {
    const logger = { warn: jest.fn() };
    const run = jest
      .fn()
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce(undefined);
    const timer = startLeaderTimer({
      name: 'flaky-job',
      intervalMs: 60_000,
      run,
      isLeader: async () => true,
      runOnStart: false,
      logger,
    });
    try {
      await timer.tick();
      await timer.tick();
      expect(run).toHaveBeenCalledTimes(2);
      expect(logger.warn).toHaveBeenCalledWith(
        '[leader] flaky-job tick failed',
        expect.objectContaining({ error: 'boom' }),
      );
    } finally {
      timer.stop();
    }
  });

  it('rejects a non-positive interval', () => {
    expect(() =>
      startLeaderTimer({ name: 'bad', intervalMs: 0, run: () => {}, isLeader: async () => true }),
    ).toThrow(/intervalMs must be positive/);
  });

  it('runIfLeader returns false for followers and true after running for leaders', async () => {
    const run = jest.fn(async () => {});
    await expect(runIfLeader('job', run, { isLeader: async () => false })).resolves.toBe(false);
    expect(run).not.toHaveBeenCalled();
    await expect(runIfLeader('job', run, { isLeader: async () => true })).resolves.toBe(true);
    expect(run).toHaveBeenCalledTimes(1);
    await flush();
  });
});
