jest.mock('mongoose', () => {
  const { EventEmitter } = require('events');
  const connection = new EventEmitter();
  connection.readyState = 0;
  connection.db = null;
  return {
    connection,
    Types: { ObjectId: class ObjectId {} },
  };
});

const mockQueue = {
  resumePending: jest.fn().mockResolvedValue(2),
  startSweeper: jest.fn(() => ({ stop: jest.fn() })),
};
const mockSweeper = { stop: jest.fn() };

jest.mock('@librechat/api', () => ({
  createUserExportQueue: jest.fn((options) => {
    mockQueue.options = options;
    return mockQueue;
  }),
  createMongoUserExportStore: jest.fn(() => ({ store: true })),
  createFileUserExportStorage: jest.fn((dir) => ({ kind: 'file', dir })),
  createS3UserExportStorage: jest.fn((options) => ({ kind: 's3', ...options })),
  createMongoUserExportCollector: jest.fn(() => jest.fn()),
  createUserExportHandlers: jest.fn(() => ({ create: jest.fn() })),
  registerShutdownTask: jest.fn(),
}));

jest.mock('@librechat/data-schemas', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

const mongoose = require('mongoose');
const api = require('@librechat/api');
const { logger } = require('@librechat/data-schemas');
const { getUserExportHandlers, resetUserExportWiring, resumeUserExports } = require('./index');

function flush() {
  return new Promise((resolve) => setImmediate(resolve));
}

describe('UserExport service wiring', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockQueue.startSweeper.mockImplementation(() => mockSweeper);
    mockQueue.resumePending.mockResolvedValue(2);
    resetUserExportWiring();
    delete process.env.USER_EXPORT_S3_BUCKET;
    delete process.env.USER_EXPORT_DIR;
    mongoose.connection.readyState = 0;
    mongoose.connection.db = null;
  });

  afterAll(() => {
    delete process.env.USER_EXPORT_S3_BUCKET;
    delete process.env.USER_EXPORT_DIR;
  });

  it('wires the queue, starts the sweeper and resumes pending exports on Mongo connect', async () => {
    const db = { db: 'primary' };
    mongoose.connection.db = db;
    mongoose.connection.emit('connected');
    await flush();

    expect(api.createUserExportQueue).toHaveBeenCalledTimes(1);
    expect(mockQueue.options.storage).toMatchObject({ kind: 'file' });
    expect(mockQueue.startSweeper).toHaveBeenCalledTimes(1);
    expect(mockQueue.resumePending).toHaveBeenCalledTimes(1);
    expect(logger.info).toHaveBeenCalledWith(expect.stringContaining('resumed 2 pending'));
    expect(api.registerShutdownTask).toHaveBeenCalledWith(
      'user export sweeper',
      expect.any(Function),
      { priority: 40 },
    );

    const handlers = getUserExportHandlers();
    expect(handlers).toBeTruthy();
    expect(getUserExportHandlers()).toBe(handlers);

    // A duplicate connect event does not resume the same DB twice.
    mongoose.connection.emit('connected');
    await flush();
    expect(mockQueue.resumePending).toHaveBeenCalledTimes(1);

    resetUserExportWiring();
    expect(mockSweeper.stop).toHaveBeenCalled();
  });

  it('uses object storage when USER_EXPORT_S3_BUCKET is configured', async () => {
    process.env.USER_EXPORT_S3_BUCKET = 'exports-bucket';
    process.env.USER_EXPORT_S3_PREFIX = 'tenant/exports';
    mongoose.connection.db = { db: 's3' };

    await resumeUserExports();

    expect(api.createS3UserExportStorage).toHaveBeenCalledWith(
      expect.objectContaining({ bucket: 'exports-bucket', prefix: 'tenant/exports' }),
    );
    expect(mockQueue.options.storage).toMatchObject({
      kind: 's3',
      bucket: 'exports-bucket',
      prefix: 'tenant/exports',
    });
  });

  it('logs and swallows resume failures', async () => {
    mockQueue.resumePending.mockRejectedValueOnce(new Error('mongo down'));
    mongoose.connection.db = { db: 'failing' };
    await expect(resumeUserExports()).resolves.toBe(0);
    expect(logger.error).toHaveBeenCalledWith(
      '[user-export] resumePending failed:',
      expect.any(Error),
    );
  });

  it('returns null handlers when Mongo is not connected', () => {
    expect(getUserExportHandlers()).toBeNull();
    expect(api.createUserExportQueue).not.toHaveBeenCalled();
  });
});
