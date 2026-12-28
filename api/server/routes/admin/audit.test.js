const express = require('express');
const request = require('supertest');

const middlewareCalls = [];
const mockRequireJwtAuth = jest.fn((req, _res, next) => {
  middlewareCalls.push('jwt');
  req.user = {
    id: 'admin-1',
    role: 'DELEGATED_ADMIN',
    tenantId: 'tenant-a',
    capabilities: ['access:admin', 'read:audit_log'],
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

const handlerNames = [
  'listAuditLog',
  'getAuditLogEntry',
  'verifyAuditLog',
  'exportAuditLogCsv',
  'exportAuditLogJson',
];
const mockHandlers = Object.fromEntries(
  handlerNames.map((name) => [
    name,
    jest.fn((req, res) => res.status(200).json({ handler: name, id: req.params?.id ?? null })),
  ]),
);
const mockDb = {
  listAuditLogPage: jest.fn(),
  findAuditLogEntry: jest.fn(),
  streamAuditLogEntries: jest.fn(),
  verifyAuditChain: jest.fn(),
};

jest.mock('@librechat/data-schemas', () => ({
  SystemCapabilities: {
    ACCESS_ADMIN: 'access:admin',
    READ_AUDIT_LOG: 'read:audit_log',
  },
}));

jest.mock('@librechat/api', () => ({
  createAdminAuditLogHandlers: jest.fn(() => ({ ...mockHandlers })),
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
  delete require.cache[require.resolve('./audit')];
  const router = require('./audit');
  const app = express();
  app.use(express.json());
  app.use('/api/admin/audit-log', router);
  return app;
}

describe('admin audit log routes', () => {
  beforeEach(() => {
    middlewareCalls.length = 0;
    Object.values(mockHandlers).forEach((handler) => handler.mockClear());
  });

  it('wires handlers to database methods', () => {
    createApp();
    const api = require('@librechat/api');
    expect(api.createAdminAuditLogHandlers).toHaveBeenCalledWith({
      listAuditLogPage: mockDb.listAuditLogPage,
      findAuditLogEntry: mockDb.findAuditLogEntry,
      streamAuditLogEntries: mockDb.streamAuditLogEntries,
      verifyAuditChain: mockDb.verifyAuditChain,
    });
  });

  it.each([
    ['get', '/api/admin/audit-log', 'listAuditLog', null],
    ['get', '/api/admin/audit-log/export.csv', 'exportAuditLogCsv', null],
    ['get', '/api/admin/audit-log/export.json', 'exportAuditLogJson', null],
    ['get', '/api/admin/audit-log/verify', 'verifyAuditLog', null],
    [
      'get',
      '/api/admin/audit-log/507f1f77bcf86cd799439011',
      'getAuditLogEntry',
      '507f1f77bcf86cd799439011',
    ],
  ])('protects and delegates %s %s to %s', async (method, path, handler, id) => {
    const app = createApp();
    const response = await request(app)[method](path).expect(200);
    expect(response.body).toEqual({ handler, id });
    expect(middlewareCalls).toEqual(['jwt', 'access:admin', 'read:audit_log']);
    expect(mockHandlers[handler]).toHaveBeenCalledTimes(1);
  });

  it('denies access without the admin capability', async () => {
    mockRequireJwtAuth.mockImplementationOnce((req, _res, next) => {
      middlewareCalls.push('jwt');
      req.user = { id: 'u1', role: 'USER', capabilities: ['read:audit_log'] };
      next();
    });
    const app = createApp();
    const response = await request(app).get('/api/admin/audit-log').expect(403);
    expect(response.body).toEqual({ error: 'Forbidden' });
    expect(middlewareCalls).toEqual(['jwt', 'access:admin']);
    expect(mockHandlers.listAuditLog).not.toHaveBeenCalled();
  });

  it('denies a delegated admin without read:audit_log', async () => {
    mockRequireJwtAuth.mockImplementationOnce((req, _res, next) => {
      middlewareCalls.push('jwt');
      req.user = { id: 'u2', role: 'DELEGATED_ADMIN', capabilities: ['access:admin'] };
      next();
    });
    const app = createApp();
    const response = await request(app).get('/api/admin/audit-log/export.json').expect(403);
    expect(response.body).toEqual({ error: 'Forbidden' });
    expect(middlewareCalls).toEqual(['jwt', 'access:admin', 'read:audit_log']);
    expect(mockHandlers.exportAuditLogJson).not.toHaveBeenCalled();
  });
});
