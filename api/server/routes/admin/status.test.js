const express = require('express');
const request = require('supertest');

const middlewareCalls = [];
const mockRequireJwtAuth = jest.fn((req, _res, next) => {
  middlewareCalls.push('jwt');
  req.user = {
    id: 'admin-1',
    role: 'DELEGATED_ADMIN',
    tenantId: 'tenant-a',
    capabilities: ['access:admin', 'read:configs'],
  };
  next();
});
const mockRequireCapability = jest.fn((capability) => (req, res, next) => {
  middlewareCalls.push(capability);
  if (!req.user?.capabilities?.includes(capability)) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  next();
});
const mockGetStatus = jest.fn((_req, res) =>
  res.status(200).json({ status: 'ok', dependencies: { database: 'ok' } }),
);
const mockGetSsoStatus = jest.fn((_req, res) =>
  res.status(200).json({ sso: { providers: [{ id: 'google', enabled: false }] } }),
);
const mockGetAppConfig = jest.fn(async () => ({ registration: { registrationEnabled: true } }));
const mockPing = jest.fn(async () => ({ ok: 1 }));
const mockMongoose = {
  connection: { db: { admin: () => ({ ping: mockPing }) } },
};

jest.mock('@librechat/data-schemas', () => ({
  SystemCapabilities: {
    ACCESS_ADMIN: 'access:admin',
    READ_CONFIGS: 'read:configs',
  },
}));

jest.mock('@librechat/api', () => ({
  createAdminStatusHandlers: jest.fn(() => ({
    getStatus: mockGetStatus,
    getSsoStatus: mockGetSsoStatus,
  })),
}));

jest.mock('~/server/middleware/roles/capabilities', () => ({
  requireCapability: mockRequireCapability,
}));

jest.mock('~/server/middleware', () => ({
  requireAdminMfa: (req, res, next) => next(),
  requireJwtAuth: mockRequireJwtAuth,
}));

jest.mock('~/server/services/Config', () => ({
  getAppConfig: mockGetAppConfig,
}));

jest.mock('mongoose', () => mockMongoose);

function createApp() {
  delete require.cache[require.resolve('./status')];
  const router = require('./status');
  const app = express();
  app.use(express.json());
  app.use('/api/admin/status', router);
  return app;
}

describe('admin status routes', () => {
  beforeEach(() => {
    middlewareCalls.length = 0;
    mockGetStatus.mockClear();
    mockGetAppConfig.mockClear();
    mockPing.mockClear();
  });

  it('wires the status handler with database ping and base config readers', async () => {
    createApp();
    const api = require('@librechat/api');
    expect(api.createAdminStatusHandlers).toHaveBeenCalledWith({
      pingDatabase: expect.any(Function),
      getConfig: expect.any(Function),
    });
    const deps = api.createAdminStatusHandlers.mock.calls[0][0];
    await expect(deps.pingDatabase()).resolves.toBe(true);
    await expect(deps.getConfig()).resolves.toEqual({
      registration: { registrationEnabled: true },
    });
    expect(mockGetAppConfig).toHaveBeenCalledWith({ baseOnly: true });
  });

  it('protects and delegates GET /api/admin/status/sso', async () => {
    const app = createApp();
    const response = await request(app).get('/api/admin/status/sso').expect(200);
    expect(response.body).toEqual({ sso: { providers: [{ id: 'google', enabled: false }] } });
    expect(middlewareCalls).toEqual(['jwt', 'access:admin', 'read:configs']);
    expect(mockGetSsoStatus).toHaveBeenCalledTimes(1);
  });

  it('protects and delegates GET /api/admin/status', async () => {
    const app = createApp();
    const response = await request(app).get('/api/admin/status').expect(200);
    expect(response.body).toEqual({ status: 'ok', dependencies: { database: 'ok' } });
    expect(middlewareCalls).toEqual(['jwt', 'access:admin', 'read:configs']);
    expect(mockGetStatus).toHaveBeenCalledTimes(1);
  });

  it('denies access without the admin capability', async () => {
    mockRequireJwtAuth.mockImplementationOnce((req, _res, next) => {
      middlewareCalls.push('jwt');
      req.user = { id: 'u1', role: 'USER', capabilities: ['read:configs'] };
      next();
    });
    const app = createApp();
    const response = await request(app).get('/api/admin/status').expect(403);
    expect(response.body).toEqual({ error: 'Forbidden' });
    expect(middlewareCalls).toEqual(['jwt', 'access:admin']);
    expect(mockGetStatus).not.toHaveBeenCalled();
  });

  it('denies a delegated admin without read:configs', async () => {
    mockRequireJwtAuth.mockImplementationOnce((req, _res, next) => {
      middlewareCalls.push('jwt');
      req.user = { id: 'u2', role: 'DELEGATED_ADMIN', capabilities: ['access:admin'] };
      next();
    });
    const app = createApp();
    const response = await request(app).get('/api/admin/status').expect(403);
    expect(response.body).toEqual({ error: 'Forbidden' });
    expect(middlewareCalls).toEqual(['jwt', 'access:admin', 'read:configs']);
    expect(mockGetStatus).not.toHaveBeenCalled();
  });
});
