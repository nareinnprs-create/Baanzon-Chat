const mockDrain = jest.fn();

jest.mock(
  '@librechat/api',
  () => ({
    drainAccountingSyncJobs: (...args) => mockDrain(...args),
  }),
  { virtual: true },
);

jest.mock('@librechat/data-schemas', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

jest.mock('mongoose', () => ({
  connection: { db: { collection: jest.fn(() => ({ __collection: true })) }, readyState: 1 },
  Types: {
    ObjectId: class FakeObjectId {
      constructor(value) {
        this.value = value;
      }
      toString() {
        return this.value;
      }
    },
  },
}));

const worker = require('./accountingSyncWorker');

const CONFIGURED_ENV = {
  ACCOUNTING_SYNC_PROVIDER: 'tally',
  TALLY_SYNC_URL: 'https://tally.example/sync',
};

describe('accounting sync worker service', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDrain.mockResolvedValue({ claimed: 1, synced: 1, deadLettered: 0 });
  });

  it('gates on env configuration and interval', () => {
    expect(worker.isAccountingSyncWorkerEnabled({})).toBe(false);
    expect(worker.isAccountingSyncWorkerEnabled(CONFIGURED_ENV)).toBe(true);
    expect(
      worker.isAccountingSyncWorkerEnabled({
        ...CONFIGURED_ENV,
        ACCOUNTING_SYNC_WORKER_ENABLED: 'false',
      }),
    ).toBe(false);
    expect(
      worker.isAccountingSyncWorkerEnabled({
        ...CONFIGURED_ENV,
        ACCOUNTING_SYNC_WORKER_INTERVAL_MS: '0',
      }),
    ).toBe(false);
    expect(
      worker.isAccountingSyncWorkerEnabled({
        ACCOUNTING_SYNC_PROVIDER: 'zoho',
        ZOHO_BOOKS_API_URL: 'https://zoho.example',
      }),
    ).toBe(false);
    expect(worker.startAccountingSyncWorker({ env: {} })).toBeNull();
  });

  it('does not touch the collection when disabled', async () => {
    const summary = await worker.runAccountingSyncDrain({ env: {} });
    expect(summary).toMatchObject({ skipped: 'disabled', claimed: 0 });
    expect(mockDrain).not.toHaveBeenCalled();
  });

  it('passes the indiarecords collection, lease and ObjectId parser to the shared drain', async () => {
    const summary = await worker.runAccountingSyncDrain({
      env: { ...CONFIGURED_ENV, ACCOUNTING_SYNC_WORKER_INTERVAL_MS: '60000' },
      ownerId: 'worker-test',
      leaseMs: 45000,
      maxJobs: 3,
    });
    expect(summary).toMatchObject({ claimed: 1, synced: 1 });
    expect(mockDrain).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: { __collection: true },
        ownerId: 'worker-test',
        leaseMs: 45000,
        maxJobs: 3,
      }),
    );
    const args = mockDrain.mock.calls[0][0];
    expect(String(args.parseId('507f1f77bcf86cd799439011'))).toBe('507f1f77bcf86cd799439011');
    expect(args.parseId('not-an-object-id')).toBe('not-an-object-id');
  });

  it('starts a leader-guarded timer only when configured', () => {
    const timer = worker.startAccountingSyncWorker({
      env: { ...CONFIGURED_ENV, ACCOUNTING_SYNC_WORKER_INTERVAL_MS: '60000' },
      isLeader: async () => false,
      runOnStart: false,
    });
    expect(timer).not.toBeNull();
    expect(timer.isRunning()).toBe(true);
    timer.stop();
  });
});
