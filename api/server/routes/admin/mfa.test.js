const express = require('express');
const request = require('supertest');

let mockUser = { id: 'admin-1', role: 'ADMIN', twoFactorEnabled: false };

jest.mock('@librechat/data-schemas', () => ({
  SystemCapabilities: {
    ACCESS_ADMIN: 'access:admin',
    READ_AUDIT_LOG: 'read:audit_log',
  },
}));

jest.mock('@librechat/api', () => {
  const ok = (req, res) => res.status(200).json({ ok: true });
  return {
    createAdminAuditLogHandlers: jest.fn(() => ({
      listAuditLog: ok,
      getAuditLogEntry: ok,
      verifyAuditLog: ok,
      exportAuditLogCsv: ok,
      exportAuditLogJson: ok,
    })),
  };
});

jest.mock('~/server/middleware/roles/capabilities', () => ({
  requireCapability: jest.fn(() => (req, res, next) => next()),
}));

jest.mock('~/server/middleware', () => ({
  requireJwtAuth: (req, res, next) => {
    req.user = mockUser;
    next();
  },
  requireAdminMfa: jest.requireActual('../../middleware/requireAdminMfa'),
}));

jest.mock('~/models', () => ({
  listAuditLogPage: jest.fn(),
  findAuditLogEntry: jest.fn(),
  streamAuditLogEntries: jest.fn(),
  verifyAuditChain: jest.fn(),
}));

function createApp() {
  delete require.cache[require.resolve('./audit')];
  const router = require('./audit');
  const app = express();
  app.use('/api/admin/audit-log', router);
  return app;
}

describe('admin routes MFA enforcement', () => {
  const original = process.env.ADMIN_MFA_REQUIRED;

  beforeEach(() => {
    delete process.env.ADMIN_MFA_REQUIRED;
    mockUser = { id: 'admin-1', role: 'ADMIN', twoFactorEnabled: false };
  });

  afterEach(() => {
    if (original === undefined) {
      delete process.env.ADMIN_MFA_REQUIRED;
    } else {
      process.env.ADMIN_MFA_REQUIRED = original;
    }
  });

  it('returns 403 mfa_required for an admin session without 2FA', async () => {
    const response = await request(createApp()).get('/api/admin/audit-log').expect(403);
    expect(response.body).toMatchObject({ error: 'MFA required', code: 'mfa_required' });
  });

  it('allows an admin session with 2FA enabled', async () => {
    mockUser = { id: 'admin-1', role: 'ADMIN', twoFactorEnabled: true };
    const response = await request(createApp()).get('/api/admin/audit-log');
    expect(response.status).toBe(200);
  });

  it('allows the break-glass env override', async () => {
    process.env.ADMIN_MFA_REQUIRED = 'false';
    const response = await request(createApp()).get('/api/admin/audit-log');
    expect(response.status).toBe(200);
  });
});
