const express = require('express');
const request = require('supertest');

const SESSION_ID = '507f1f77bcf86cd799439011';
const DEVICE_ID = '507f1f77bcf86cd799439012';

const mockModels = {
  updateUserStatefulCodeEnvironment: jest.fn(),
  getUserById: jest.fn(),
  setUserLoginAlerts: jest.fn(),
  listActiveSessions: jest.fn(),
  deleteSessionForUser: jest.fn(),
  deleteAllUserSessions: jest.fn(),
  bumpPasswordVersion: jest.fn(),
  recordAuditEntry: jest.fn(async () => null),
  createDevice: jest.fn(),
  getDevice: jest.fn(),
  listDevices: jest.fn(),
  updateDevice: jest.fn(),
  deleteDevice: jest.fn(),
  revokeSessionsForDevice: jest.fn(async () => ({ deletedCount: 1 })),
};

jest.mock('@librechat/api', () => {
  const actual = jest.requireActual('@librechat/api');
  return { ...actual };
});

jest.mock('~/server/controllers/UserController', () => {
  const pass = (req, res) => res.status(204).end();
  return {
    updateUserPluginsController: pass,
    resendVerificationController: pass,
    getTermsStatusController: pass,
    acceptTermsController: pass,
    getTrainingConsentController: pass,
    updateTrainingConsentController: pass,
    getTelemetryOptOutController: pass,
    updateTelemetryOptOutController: pass,
    updatePhoneController: pass,
    verifyEmailController: pass,
    deleteUserController: pass,
    getUserController: pass,
    exportUserDataController: pass,
  };
});

jest.mock('~/server/middleware', () => {
  const pass = (req, res, next) => next();
  return {
    verifyEmailLimiter: pass,
    verifyEmailSubmissionLimiter: pass,
    configMiddleware: pass,
    canDeleteAccount: pass,
    requireJwtAuth: (req, res, next) => {
      req.user = { id: 'user-1', _id: 'user-1', tenantId: 'tenant-a' };
      next();
    },
  };
});

jest.mock('~/server/middleware/config/app', () => (req, res, next) => next());
jest.mock('./../settings', () => {
  const express = require('express');
  return express.Router();
});
jest.mock('~/models', () => mockModels);

const userRouter = require('../user');
const devicesRouter = require('../devices');

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/user', userRouter);
  app.use('/api/devices', devicesRouter);
  return app;
}

describe('user session and device management routes', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('GET /api/user/sessions lists the caller active sessions', async () => {
    mockModels.listActiveSessions.mockResolvedValue([
      {
        _id: SESSION_ID,
        expiration: new Date('2026-12-31T00:00:00.000Z'),
        createdAt: new Date('2026-12-01T00:00:00.000Z'),
        lastSeenAt: new Date('2026-12-27T00:00:00.000Z'),
      },
    ]);
    const response = await request(buildApp()).get('/api/user/sessions').expect(200);
    expect(mockModels.listActiveSessions).toHaveBeenCalledWith('user-1');
    expect(response.body.sessions).toEqual([
      expect.objectContaining({ id: SESSION_ID, expiresAt: '2026-12-31T00:00:00.000Z' }),
    ]);
  });

  it('DELETE /api/user/sessions/:id revokes an owned session and audits it', async () => {
    mockModels.deleteSessionForUser.mockResolvedValue(true);
    const response = await request(buildApp())
      .delete(`/api/user/sessions/${SESSION_ID}`)
      .expect(200);
    expect(mockModels.deleteSessionForUser).toHaveBeenCalledWith('user-1', SESSION_ID);
    expect(response.body).toEqual({ revoked: true });
    expect(mockModels.recordAuditEntry).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'auth.session_revoked',
        target: expect.objectContaining({ type: 'session', id: SESSION_ID }),
      }),
    );
  });

  it('DELETE /api/user/sessions/:id returns 404 for a foreign or unknown session', async () => {
    mockModels.deleteSessionForUser.mockResolvedValue(false);
    const response = await request(buildApp()).delete(`/api/user/sessions/${SESSION_ID}`);
    expect(response.status).toBe(404);
  });

  it('DELETE /api/user/sessions revokes all sessions of the caller', async () => {
    mockModels.deleteAllUserSessions.mockResolvedValue({ deletedCount: 2 });
    mockModels.bumpPasswordVersion.mockResolvedValue({ _id: 'user-1', passwordVersion: 2 });
    const response = await request(buildApp()).delete('/api/user/sessions').expect(200);
    expect(mockModels.deleteAllUserSessions).toHaveBeenCalledWith('user-1');
    expect(mockModels.bumpPasswordVersion).toHaveBeenCalledWith('user-1');
    expect(response.body).toEqual({ revoked: 2 });
    expect(mockModels.recordAuditEntry).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'auth.session_revoked_all' }),
    );
  });

  it('POST /api/devices/:id/revoke marks an owned device inactive, revokes its sessions and audits it', async () => {
    mockModels.getDevice.mockResolvedValue({
      _id: DEVICE_ID,
      userId: 'user-1',
      deviceId: 'device-1',
      deviceName: 'Laptop',
      isActive: true,
    });
    mockModels.updateDevice.mockResolvedValue({
      _id: DEVICE_ID,
      userId: 'user-1',
      deviceId: 'device-1',
      deviceName: 'Laptop',
      isActive: false,
    });
    const response = await request(buildApp()).post(`/api/devices/${DEVICE_ID}/revoke`).expect(200);
    expect(mockModels.updateDevice).toHaveBeenCalledWith(DEVICE_ID, { isActive: false });
    expect(mockModels.revokeSessionsForDevice).toHaveBeenCalledWith('user-1', 'device-1');
    expect(response.body).toMatchObject({ id: DEVICE_ID, isActive: false });
    expect(mockModels.recordAuditEntry).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'auth.device_revoked',
        target: expect.objectContaining({ type: 'device', id: DEVICE_ID }),
      }),
    );
  });

  it('POST /api/devices/:id/revoke refuses a device owned by another user', async () => {
    mockModels.getDevice.mockResolvedValue({
      _id: DEVICE_ID,
      userId: 'user-2',
      isActive: true,
    });
    await request(buildApp()).post(`/api/devices/${DEVICE_ID}/revoke`).expect(404);
    expect(mockModels.updateDevice).not.toHaveBeenCalled();
  });

  it('GET /api/user/security/login-alerts returns the server preference (default enabled)', async () => {
    mockModels.getUserById.mockResolvedValue({ loginAlerts: undefined });
    const response = await request(buildApp()).get('/api/user/security/login-alerts').expect(200);
    expect(mockModels.getUserById).toHaveBeenCalledWith('user-1', 'loginAlerts');
    expect(response.body).toEqual({ loginAlerts: true });
  });

  it('PATCH /api/user/security/login-alerts persists a boolean and rejects invalid input', async () => {
    mockModels.setUserLoginAlerts.mockResolvedValue({ loginAlerts: false });
    const saved = await request(buildApp())
      .patch('/api/user/security/login-alerts')
      .send({ loginAlerts: false })
      .expect(200);
    expect(mockModels.setUserLoginAlerts).toHaveBeenCalledWith('user-1', false);
    expect(saved.body).toEqual({ loginAlerts: false });

    await request(buildApp())
      .patch('/api/user/security/login-alerts')
      .send({ loginAlerts: 'no' })
      .expect(400);
  });
});
