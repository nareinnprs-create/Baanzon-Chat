const express = require('express');
const request = require('supertest');

const middlewareCalls = [];
const mockRequireJwtAuth = jest.fn((req, _res, next) => {
  middlewareCalls.push('jwt');
  req.user = {
    id: 'admin-1',
    role: 'DELEGATED_ADMIN',
    tenantId: 'tenant-a',
    capabilities: ['access:admin', 'read:usage'],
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
const mockGetUsageRollup = jest.fn((_req, res) =>
  res.status(200).json({ usage: [], totalRecords: 0 }),
);
const mockDb = { summarizeUsageRecords: jest.fn() };

jest.mock('@librechat/data-schemas', () => ({
  SystemCapabilities: {
    ACCESS_ADMIN: 'access:admin',
    READ_USAGE: 'read:usage',
  },
}));

jest.mock('@librechat/api', () => ({
  createAdminUsageHandlers: jest.fn(() => ({ getUsageRollup: mockGetUsageRollup })),
}));

jest.mock('~/server/middleware/roles/capabilities', () => ({
  requireCapability: mockRequireCapability,
}));

jest.mock('~/server/middleware', () => ({
  requireAdminMfa: (req, res, next) => next(),
  requireJwtAuth: mockRequireJwtAuth,
}));

jest.mock('~/models', () => mockDb);

function createApp() {
  delete require.cache[require.resolve('./usage')];
  const router = require('./usage');
  const app = express();
  app.use(express.json());
  app.use('/api/admin/usage', router);
  return app;
}

describe('admin usage routes', () => {
  beforeEach(() => {
    middlewareCalls.length = 0;
    mockGetUsageRollup.mockClear();
  });

  it('wires the rollup handler to the usage summary database method', () => {
    createApp();
    const api = require('@librechat/api');
    expect(api.createAdminUsageHandlers).toHaveBeenCalledWith({
      summarizeUsageRecords: mockDb.summarizeUsageRecords,
    });
  });

  it('protects and delegates GET /api/admin/usage', async () => {
    const app = createApp();
    const response = await request(app).get('/api/admin/usage').expect(200);
    expect(response.body).toEqual({ usage: [], totalRecords: 0 });
    expect(middlewareCalls).toEqual(['jwt', 'access:admin', 'read:usage']);
    expect(mockGetUsageRollup).toHaveBeenCalledTimes(1);
  });

  it('denies access without the admin capability', async () => {
    mockRequireJwtAuth.mockImplementationOnce((req, _res, next) => {
      middlewareCalls.push('jwt');
      req.user = { id: 'u1', role: 'USER', capabilities: ['read:usage'] };
      next();
    });
    const app = createApp();
    const response = await request(app).get('/api/admin/usage').expect(403);
    expect(response.body).toEqual({ error: 'Forbidden' });
    expect(middlewareCalls).toEqual(['jwt', 'access:admin']);
    expect(mockGetUsageRollup).not.toHaveBeenCalled();
  });

  it('denies a delegated admin without read:usage', async () => {
    mockRequireJwtAuth.mockImplementationOnce((req, _res, next) => {
      middlewareCalls.push('jwt');
      req.user = { id: 'u2', role: 'DELEGATED_ADMIN', capabilities: ['access:admin'] };
      next();
    });
    const app = createApp();
    const response = await request(app).get('/api/admin/usage').expect(403);
    expect(response.body).toEqual({ error: 'Forbidden' });
    expect(middlewareCalls).toEqual(['jwt', 'access:admin', 'read:usage']);
    expect(mockGetUsageRollup).not.toHaveBeenCalled();
  });
});
