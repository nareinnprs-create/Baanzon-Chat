/**
 * Wiring test for the notifications seam: the process-wide service must carry
 * the fire-and-forget push hook exactly when web push is configured, so every
 * notification creator (REST handler or background producer) fans out to push
 * through the single onCreated seam.
 */
const emailConfig = { configured: false, preview: false };

const redisWiring = { client: null };
const mockDbLockWiring = { acquire: jest.fn(), release: jest.fn() };

jest.mock('@librechat/api', () => ({
  createNotificationsService: jest.fn(() => ({ create: jest.fn() })),
  createDatabaseDigestLock: jest.fn(({ store } = {}) =>
    store
      ? {
          acquire: async (key, ttlMs) => {
            const owner = 'db-lock-token';
            const ok = await store.acquireDigestLock({ key, owner, ttlMs });
            return ok ? owner : null;
          },
          release: async (key, token) => {
            await store.releaseDigestLock({ key, owner: token });
          },
        }
      : null,
  ),
  createNotificationStreamHub: jest.fn(() => ({
    subscribe: jest.fn(),
    publish: jest.fn(),
  })),
  createNotificationsHandlers: jest.fn(() => ({ list: jest.fn() })),
  createDigestDelivery: jest.fn(() => ({
    deliverDueDigest: jest.fn(),
    runDueDigests: jest.fn(),
  })),
  getDigestLocaleStrings: jest.fn((locale) => ({
    locale: locale || 'en',
    greeting: 'Hi',
    open: 'Open Baanzon Chat',
    settingsHint: 'Settings',
    footer: '- Baanzon Chat',
  })),
  get ioredisClient() {
    return redisWiring.client;
  },
  checkEmailConfig: jest.fn(() => emailConfig.configured),
  isPreviewMode: jest.fn(() => emailConfig.preview),
}));

jest.mock('@librechat/data-schemas', () => ({
  logger: { error: jest.fn(), warn: jest.fn() },
}));

jest.mock('~/models', () => ({
  createNotification: jest.fn(),
  listNotifications: jest.fn(),
  countUnreadNotifications: jest.fn(),
  markNotificationRead: jest.fn(),
  markAllNotificationsRead: jest.fn(),
  deleteNotification: jest.fn(),
  findUsers: jest.fn(),
  getUserById: jest.fn(),
  getUserNotificationPrefs: jest.fn(),
  markNotificationDigestSent: jest.fn(),
  get acquireDigestLock() {
    return mockDbLockWiring.acquire;
  },
  get releaseDigestLock() {
    return mockDbLockWiring.release;
  },
}));

jest.mock('~/server/utils/sendEmail', () => jest.fn());

const pushWiring = { dispatcher: null, configured: false };

jest.mock('~/server/services/Push/handlers', () => ({
  get dispatcher() {
    return pushWiring.dispatcher;
  },
  get configured() {
    return pushWiring.configured;
  },
}));

function loadWired() {
  jest.resetModules();
  return {
    api: require('@librechat/api'),
    logger: require('@librechat/data-schemas').logger,
    handlers: require('~/server/services/Notifications/handlers'),
  };
}

describe('Notifications handlers push seam', () => {
  const ORIGINAL_ENV = { ...process.env };
  const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

  beforeEach(() => {
    process.env.VAPID_PUBLIC_KEY = 'pub-key';
    process.env.VAPID_PRIVATE_KEY = 'priv-key';
    emailConfig.configured = false;
    emailConfig.preview = false;
    redisWiring.client = null;
    mockDbLockWiring.acquire = jest.fn().mockResolvedValue(true);
    mockDbLockWiring.release = jest.fn().mockResolvedValue(true);
  });

  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
  });

  it('wires an onCreated hook that dispatches push fire-and-forget', async () => {
    pushWiring.configured = true;
    pushWiring.dispatcher = { dispatch: jest.fn().mockResolvedValue(1) };

    const { api } = loadWired();

    expect(api.createNotificationsService).toHaveBeenCalledWith(
      expect.objectContaining({ onCreated: expect.any(Function) }),
    );
    const { onCreated } = api.createNotificationsService.mock.calls[0][0];

    onCreated('user-1', { title: 'Done', body: 'Run finished', link: '/c/abc' });
    await flush();

    expect(pushWiring.dispatcher.dispatch).toHaveBeenCalledWith('user-1', {
      title: 'Done',
      body: 'Run finished',
      link: '/c/abc',
    });
  });

  it('survives a rejecting dispatch without propagating the error', async () => {
    pushWiring.configured = true;
    pushWiring.dispatcher = { dispatch: jest.fn().mockRejectedValue(new Error('boom')) };

    const { api, logger } = loadWired();
    const { onCreated } = api.createNotificationsService.mock.calls[0][0];

    expect(() => onCreated('user-1', { title: 'x' })).not.toThrow();
    await flush();

    expect(logger.error).toHaveBeenCalledWith('[push] Dispatch error:', expect.any(Error));
  });

  it('omits the onCreated hook when push is not configured', () => {
    pushWiring.configured = false;
    pushWiring.dispatcher = null;

    const { api } = loadWired();

    expect(api.createNotificationsService).toHaveBeenCalledWith(
      expect.objectContaining({ onCreated: undefined }),
    );
  });

  it('wires a Redis SET NX PX digest lock when ioredisClient is available', async () => {
    redisWiring.client = {
      set: jest.fn().mockResolvedValue('OK'),
      eval: jest.fn().mockResolvedValue(1),
    };

    const { api } = loadWired();
    const call = api.createDigestDelivery.mock.calls.at(-1)[0];
    expect(call.lock).toEqual(
      expect.objectContaining({ acquire: expect.any(Function), release: expect.any(Function) }),
    );
    expect(call.lockKey).toBe('notifications:digest:lock');

    const token = await call.lock.acquire('notifications:digest:lock', 60000);
    expect(token).toEqual(expect.any(String));
    expect(redisWiring.client.set).toHaveBeenCalledWith(
      'notifications:digest:lock',
      token,
      'PX',
      60000,
      'NX',
    );
    await call.lock.release('notifications:digest:lock', token);
    expect(redisWiring.client.eval).toHaveBeenCalledWith(
      expect.stringContaining("redis.call('GET', KEYS[1]) == ARGV[1]"),
      1,
      'notifications:digest:lock',
      token,
    );

    redisWiring.client.set.mockResolvedValueOnce(null);
    expect(await call.lock.acquire('notifications:digest:lock', 60000)).toBeNull();
  });

  it('wires a DB-backed digest lock when Redis is absent', async () => {
    redisWiring.client = null;
    const { api } = loadWired();
    const call = api.createDigestDelivery.mock.calls.at(-1)[0];
    expect(call.lock).toEqual(
      expect.objectContaining({ acquire: expect.any(Function), release: expect.any(Function) }),
    );

    const token = await call.lock.acquire('notifications:digest:lock', 60000);
    expect(token).toBe('db-lock-token');
    expect(mockDbLockWiring.acquire).toHaveBeenCalledWith({
      key: 'notifications:digest:lock',
      owner: 'db-lock-token',
      ttlMs: 60000,
    });
    await call.lock.release('notifications:digest:lock', token);
    expect(mockDbLockWiring.release).toHaveBeenCalledWith({
      key: 'notifications:digest:lock',
      owner: 'db-lock-token',
    });

    mockDbLockWiring.acquire.mockResolvedValueOnce(false);
    expect(await call.lock.acquire('notifications:digest:lock', 60000)).toBeNull();
  });

  it('passes a null lock so the in-process fallback runs when Redis and DB are unavailable', () => {
    redisWiring.client = null;
    mockDbLockWiring.acquire = null;
    mockDbLockWiring.release = null;
    const { api } = loadWired();
    const call = api.createDigestDelivery.mock.calls.at(-1)[0];
    expect(call.lock).toBeNull();
  });

  it('wires a digest sender only when email or push is configured and not preview', () => {
    pushWiring.configured = false;
    pushWiring.dispatcher = null;
    emailConfig.configured = false;

    const withoutEmail = loadWired();
    expect(withoutEmail.api.createDigestDelivery).toHaveBeenCalledWith(
      expect.objectContaining({ sender: null }),
    );

    emailConfig.configured = true;
    emailConfig.preview = true;
    const preview = loadWired();
    expect(preview.api.createDigestDelivery).toHaveBeenCalledWith(
      expect.objectContaining({ sender: null }),
    );

    emailConfig.preview = false;
    const configured = loadWired();
    expect(configured.api.createDigestDelivery).toHaveBeenCalledWith(
      expect.objectContaining({
        sender: expect.objectContaining({ channel: 'email', send: expect.any(Function) }),
      }),
    );
  });

  it('wires a push digest sender when only web push is configured', async () => {
    emailConfig.configured = false;
    emailConfig.preview = false;
    pushWiring.configured = true;
    pushWiring.dispatcher = { dispatch: jest.fn().mockResolvedValue(1) };

    const { api } = loadWired();
    const call = api.createDigestDelivery.mock.calls.at(-1)[0];
    expect(call.sender).toEqual(
      expect.objectContaining({ channel: 'push', send: expect.any(Function) }),
    );

    const ok = await call.sender.send({
      userId: 'user-1',
      digest: { title: 'You have 1 unread notification', body: '1 system' },
    });
    expect(ok).toBe(true);
    expect(pushWiring.dispatcher.dispatch).toHaveBeenCalledWith('user-1', {
      title: 'You have 1 unread notification',
      body: '1 system',
    });
  });

  it('reports push as not delivered when no device is subscribed', async () => {
    emailConfig.configured = false;
    emailConfig.preview = false;
    pushWiring.configured = true;
    pushWiring.dispatcher = { dispatch: jest.fn().mockResolvedValue(0) };

    const { api } = loadWired();
    const call = api.createDigestDelivery.mock.calls.at(-1)[0];
    const ok = await call.sender.send({
      userId: 'user-1',
      digest: { title: 'Digest', body: 'Body' },
    });
    expect(ok).toBe(false);
  });

  it('combines email and push digest senders when both are configured', async () => {
    emailConfig.configured = true;
    emailConfig.preview = false;
    pushWiring.configured = true;
    pushWiring.dispatcher = { dispatch: jest.fn().mockResolvedValue(1) };

    const { api } = loadWired();
    const call = api.createDigestDelivery.mock.calls.at(-1)[0];
    expect(call.sender.channel).toBe('email+push');

    const ok = await call.sender.send({
      userId: 'user-1',
      digest: { title: 'Digest', body: 'Body' },
    });
    expect(ok).toBe(true);
    expect(pushWiring.dispatcher.dispatch).toHaveBeenCalledWith('user-1', {
      title: 'Digest',
      body: 'Body',
    });
  });
});
