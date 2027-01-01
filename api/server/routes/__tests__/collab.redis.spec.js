const mockCreateCollabStreamHub = jest.fn(() => ({ close: jest.fn() }));
const mockCreateCollabRedisBridge = jest.fn((options) => ({ options }));
const mockDuplicateIoRedisClient = jest.fn((client, options) => ({ role: 'publisher', options }));
const mockCreateIoRedisSubscriber = jest.fn(() => ({ role: 'subscriber' }));
const mockRegisterShutdownTask = jest.fn();
let mockCacheConfig = { USE_REDIS: false, REDIS_KEY_PREFIX: '' };
let mockIoRedisClient = null;

const handlerNames = [
  'listRooms',
  'createRoom',
  'streamEvents',
  'listComments',
  'addComment',
  'resolveComment',
  'deleteComment',
  'getDraft',
  'updateDraft',
  'listActivity',
  'postActivity',
  'updatePresence',
  'leaveRoom',
  'inviteMember',
  'removeMember',
  'getRoom',
  'updateRoom',
  'deleteRoom',
];

jest.mock('@librechat/api', () => ({
  get cacheConfig() {
    return mockCacheConfig;
  },
  get ioredisClient() {
    return mockIoRedisClient;
  },
  registerShutdownTask: (...args) => mockRegisterShutdownTask(...args),
  createCollabHandlers: jest.fn(() =>
    Object.fromEntries(handlerNames.map((name) => [name, jest.fn()])),
  ),
  createCollabStreamHub: (...args) => mockCreateCollabStreamHub(...args),
  createCollabRedisBridge: (...args) => mockCreateCollabRedisBridge(...args),
  createIoRedisSubscriber: (...args) => mockCreateIoRedisSubscriber(...args),
  duplicateIoRedisClient: (...args) => mockDuplicateIoRedisClient(...args),
  createWorkspaceAccessAssert: jest.fn(() => jest.fn()),
}));

jest.mock('~/server/middleware/requireJwtAuth', () => jest.fn());
jest.mock('~/server/middleware/limiters/projectsLimiter', () => ({
  projectsLimiter: jest.fn(),
}));
jest.mock('~/models', () => ({}));

describe('collab route stream hub wiring', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.resetModules();
  });

  it('uses the in-process hub when Redis is not enabled', () => {
    mockCacheConfig = { USE_REDIS: false, REDIS_KEY_PREFIX: 'tenant' };
    mockIoRedisClient = { duplicate: jest.fn() };
    require('../collab');

    expect(mockCreateCollabStreamHub).toHaveBeenCalledWith();
    expect(mockCreateCollabRedisBridge).not.toHaveBeenCalled();
    expect(mockDuplicateIoRedisClient).not.toHaveBeenCalled();
    expect(mockRegisterShutdownTask).toHaveBeenCalledWith(
      'collab stream hub',
      expect.any(Function),
      { priority: 80 },
    );
  });

  it('wires a prefixed Redis bridge when Redis is enabled', () => {
    mockCacheConfig = { USE_REDIS: true, REDIS_KEY_PREFIX: 'tenant' };
    mockIoRedisClient = { duplicate: jest.fn() };
    require('../collab');

    expect(mockDuplicateIoRedisClient).toHaveBeenCalledWith(mockIoRedisClient, {
      enableOfflineQueue: false,
    });
    expect(mockCreateIoRedisSubscriber).toHaveBeenCalledWith(
      mockIoRedisClient,
      '[CollabStream] subscriber',
    );
    expect(mockCreateCollabRedisBridge).toHaveBeenCalledWith({
      publisher: { role: 'publisher', options: { enableOfflineQueue: false } },
      subscriber: { role: 'subscriber' },
      channel: 'tenant:collab:stream',
      disconnectOnClose: true,
    });
    expect(mockCreateCollabStreamHub).toHaveBeenCalledWith({
      bridge: { options: expect.any(Object) },
    });
  });
});
