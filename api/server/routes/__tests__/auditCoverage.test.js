const express = require('express');
const request = require('supertest');

const mockRecordAuditEntry = jest.fn(async () => null);

jest.mock('@librechat/api', () => {
  const actual = jest.requireActual('@librechat/api');
  return {
    ...actual,
    createSetBalanceConfig: jest.fn(() => (req, res, next) => next()),
    forceRefreshCloudFrontAuthCookies: jest.fn(),
    createAdminGroupsHandlers: jest.fn(() => ({
      listGroups: (req, res) => res.status(200).json({ groups: [] }),
      createGroup: (req, res) => res.status(201).json({ group: { id: 'g1', name: 'Team' } }),
      getGroup: (req, res) => res.status(200).json({ group: { id: req.params.id } }),
      updateGroup: (req, res) =>
        res.status(200).json({ group: { id: req.params.id, name: 'Renamed' } }),
      deleteGroup: (req, res) => res.status(200).json({ deleted: true }),
      getGroupMembers: (req, res) => res.status(200).json({ members: [] }),
      addGroupMember: (req, res) => res.status(200).json({ added: true }),
      removeGroupMember: (req, res) => res.status(200).json({ removed: true }),
    })),
  };
});

jest.mock('~/server/controllers/AuthController', () => ({
  refreshController: jest.fn((req, res) => res.status(204).end()),
  registrationController: jest.fn((req, res) => res.status(204).end()),
  resetPasswordController: jest.fn((req, res) => res.status(200).json({ message: 'reset ok' })),
  resetPasswordRequestController: jest.fn((req, res) =>
    res.status(200).json({ message: 'requested' }),
  ),
  graphTokenController: jest.fn((req, res) => res.status(204).end()),
}));

jest.mock('~/server/controllers/TwoFactorController', () => ({
  enable2FA: jest.fn((req, res) => res.status(200).json({ ok: true })),
  verify2FA: jest.fn((req, res) => res.status(200).end()),
  confirm2FA: jest.fn((req, res) => res.status(200).end()),
  disable2FA: jest.fn((req, res) => res.status(200).end()),
  regenerateBackupCodes: jest.fn((req, res) => res.status(200).json({ backupCodes: [] })),
}));

jest.mock('~/server/controllers/auth/TwoFactorAuthController', () => ({
  verify2FAWithTempToken: jest.fn((req, res) => res.status(200).json({ token: 'ok' })),
}));

jest.mock('~/server/controllers/auth/LogoutController', () => ({
  logoutController: jest.fn((req, res) => res.status(200).json({ message: 'Logout successful' })),
}));

jest.mock('~/server/controllers/auth/LoginController', () => ({
  loginController: jest.fn((req, res) => res.status(200).json({ token: 'jwt', user: req.user })),
}));

jest.mock('~/models', () => ({
  findBalanceByUser: jest.fn(),
  upsertBalanceFields: jest.fn(),
  recordAuditEntry: (...args) => mockRecordAuditEntry(...args),
}));

jest.mock('~/server/services/Config', () => ({
  getAppConfig: jest.fn(),
}));

jest.mock('~/server/middleware/roles/capabilities', () => ({
  requireCapability: jest.fn(() => (req, res, next) => next()),
}));

const mockUser = {
  id: 'user-1',
  _id: 'user-1',
  email: 'user@example.com',
  username: 'user1',
  role: 'USER',
  tenantId: 'tenant-a',
};

jest.mock('~/server/middleware', () => {
  const pass = (req, res, next) => next();
  return {
    requireAdminMfa: pass,
    logHeaders: pass,
    loginLimiter: pass,
    checkBan: pass,
    validateEmailLogin: pass,
    requireLocalAuth: (req, res, next) => {
      req.user = { ...mockUser };
      next();
    },
    requireLdapAuth: pass,
    registerLimiter: pass,
    checkInviteUser: pass,
    validateRegistration: pass,
    resetPasswordLimiter: pass,
    resetPasswordSubmissionLimiter: pass,
    validatePasswordReset: pass,
    requireJwtAuth: (req, res, next) => {
      req.user = { ...mockUser };
      next();
    },
    setTwoFactorTempUser: pass,
    twoFactorTempLimiter: pass,
  };
});

const authRouter = require('../auth');
const adminGroupsRouter = require('../admin/groups');

function createApp(mountPath, router) {
  const app = express();
  app.use(express.json());
  app.use(mountPath, router);
  return app;
}

describe('route audit coverage', () => {
  beforeEach(() => {
    mockRecordAuditEntry.mockClear();
  });

  it('records successful login, logout, 2FA disable and password reset without secrets', async () => {
    const app = express();
    app.use(express.json());
    app.use('/api/auth', authRouter);

    await request(app)
      .post('/api/auth/login')
      .send({ email: 'user@example.com', password: 'super-secret-password' })
      .expect(200);
    expect(mockRecordAuditEntry).toHaveBeenLastCalledWith(
      expect.objectContaining({
        action: 'auth.login',
        outcome: 'success',
        actor: expect.objectContaining({ type: 'user', id: 'user-1' }),
        target: expect.objectContaining({ type: 'user', id: 'user-1' }),
        tenantId: 'tenant-a',
      }),
    );

    await request(app).post('/api/auth/logout').expect(200);
    expect(mockRecordAuditEntry).toHaveBeenLastCalledWith(
      expect.objectContaining({ action: 'auth.logout', outcome: 'success' }),
    );

    await request(app).post('/api/auth/2fa/disable').send({ token: '123456' }).expect(200);
    expect(mockRecordAuditEntry).toHaveBeenLastCalledWith(
      expect.objectContaining({ action: 'auth.2fa_disabled', outcome: 'success' }),
    );

    await request(app)
      .post('/api/auth/resetPassword')
      .send({ userId: 'user-1', token: 'reset-token-secret', password: 'new-secret-password' })
      .expect(200);
    const resetCall = mockRecordAuditEntry.mock.calls.at(-1)[0];
    expect(resetCall).toMatchObject({
      action: 'auth.password_reset_completed',
      outcome: 'success',
      target: expect.objectContaining({ type: 'user', id: 'user-1' }),
    });
    expect(JSON.stringify(resetCall)).not.toContain('reset-token-secret');
    expect(JSON.stringify(resetCall)).not.toContain('new-secret-password');
    expect(JSON.stringify(mockRecordAuditEntry.mock.calls[0][0])).not.toContain(
      'super-secret-password',
    );
  });

  it('records admin group create/update/delete/member mutations', async () => {
    const app = createApp('/api/admin/groups', adminGroupsRouter);

    await request(app).post('/api/admin/groups').send({ name: 'Team' }).expect(201);
    expect(mockRecordAuditEntry).toHaveBeenLastCalledWith(
      expect.objectContaining({
        action: 'admin.group_created',
        outcome: 'success',
        actor: expect.objectContaining({ type: 'user', id: 'user-1' }),
        target: expect.objectContaining({ type: 'group', id: 'g1', name: 'Team' }),
        tenantId: 'tenant-a',
      }),
    );

    await request(app).patch('/api/admin/groups/g1').send({ name: 'Renamed' }).expect(200);
    expect(mockRecordAuditEntry).toHaveBeenLastCalledWith(
      expect.objectContaining({
        action: 'admin.group_updated',
        target: expect.objectContaining({ type: 'group', id: 'g1', name: 'Renamed' }),
      }),
    );

    await request(app)
      .post('/api/admin/groups/g1/members')
      .send({ userId: 'user-2' })
      .expect(200);
    expect(mockRecordAuditEntry).toHaveBeenLastCalledWith(
      expect.objectContaining({
        action: 'admin.group_member_added',
        metadata: expect.objectContaining({ userId: 'user-2' }),
      }),
    );

    await request(app).delete('/api/admin/groups/g1/members/user-2').expect(200);
    expect(mockRecordAuditEntry).toHaveBeenLastCalledWith(
      expect.objectContaining({
        action: 'admin.group_member_removed',
        metadata: expect.objectContaining({ userId: 'user-2' }),
      }),
    );

    await request(app).delete('/api/admin/groups/g1').expect(200);
    expect(mockRecordAuditEntry).toHaveBeenLastCalledWith(
      expect.objectContaining({ action: 'admin.group_deleted', outcome: 'success' }),
    );
  });
});
