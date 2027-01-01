const express = require('express');
const request = require('supertest');

jest.mock('@librechat/api', () => {
  const actual = jest.requireActual('@librechat/api');
  return {
    ...actual,
    createRouteAudit: jest.fn(() => (req, res, next) => next()),
    createSetBalanceConfig: jest.fn(() => (req, res, next) => next()),
    forceRefreshCloudFrontAuthCookies: jest.fn(),
  };
});

jest.mock('~/server/controllers/AuthController', () => ({
  refreshController: jest.fn((req, res) => res.status(204).end()),
  registrationController: jest.fn((req, res) => res.status(204).end()),
  resetPasswordController: jest.fn((req, res) => res.status(204).end()),
  resetPasswordRequestController: jest.fn((req, res) => res.status(204).end()),
  graphTokenController: jest.fn((req, res) => res.status(204).end()),
}));
jest.mock('~/server/controllers/TwoFactorController', () => ({
  enable2FA: jest.fn((req, res) => res.status(204).end()),
  verify2FA: jest.fn((req, res) => res.status(204).end()),
  confirm2FA: jest.fn((req, res) => res.status(204).end()),
  disable2FA: jest.fn((req, res) => res.status(204).end()),
  regenerateBackupCodes: jest.fn((req, res) => res.status(204).end()),
}));
jest.mock('~/server/controllers/auth/TwoFactorAuthController', () => ({
  verify2FAWithTempToken: jest.fn((req, res) => res.status(204).end()),
}));
jest.mock('~/server/controllers/auth/LogoutController', () => ({
  logoutController: jest.fn((req, res) => res.status(204).end()),
}));
jest.mock('~/server/controllers/auth/LoginController', () => ({
  loginController: jest.fn((req, res) => res.status(204).end()),
}));
jest.mock('~/models', () => ({
  recordAuditEntry: jest.fn(),
  findBalanceByUser: jest.fn(),
  upsertBalanceFields: jest.fn(),
}));
jest.mock('~/server/services/Config', () => ({ getAppConfig: jest.fn() }));
jest.mock('~/server/middleware', () => {
  const pass = (req, res, next) => next();
  return {
    logHeaders: pass,
    loginLimiter: pass,
    setTwoFactorTempUser: pass,
    twoFactorTempLimiter: pass,
    checkBan: pass,
    validateEmailLogin: pass,
    requireLocalAuth: pass,
    requireLdapAuth: pass,
    registerLimiter: pass,
    checkInviteUser: pass,
    validateRegistration: pass,
    resetPasswordLimiter: pass,
    resetPasswordSubmissionLimiter: pass,
    validatePasswordReset: pass,
    requireJwtAuth: (req, res, next) => {
      if (req.headers.authorization !== 'Bearer ok') {
        return res.status(401).json({ message: 'Unauthorized' });
      }
      req.user = { id: 'user-1' };
      next();
    },
  };
});

const authRouter = require('./auth');

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/auth', authRouter);
  return app;
}

describe('passkey routes fail closed', () => {
  it('reports passkeys unavailable from the status endpoint', async () => {
    const response = await request(buildApp()).get('/api/auth/passkeys/status').expect(200);
    expect(response.body).toMatchObject({
      available: false,
      enabled: false,
      requiredDependency: '@simplewebauthn/server',
    });
    expect(['webauthn_dependency_missing', 'passkeys_not_configured']).toContain(
      response.body.reason,
    );
  });

  it('requires auth for registration and never succeeds', async () => {
    await request(buildApp()).post('/api/auth/passkeys/register/options').send({}).expect(401);
    const response = await request(buildApp())
      .post('/api/auth/passkeys/register/options')
      .set('Authorization', 'Bearer ok')
      .send({})
      .expect(501);
    expect(response.body.code).toBe('PASSKEYS_UNAVAILABLE');
    expect(response.body).not.toHaveProperty('challenge');
  });

  it('fails closed on passkey login endpoints without issuing a token', async () => {
    const options = await request(buildApp())
      .post('/api/auth/passkeys/login/options')
      .send({ email: 'a@b.co' })
      .expect(501);
    expect(options.body).not.toHaveProperty('challenge');
    const verify = await request(buildApp())
      .post('/api/auth/passkeys/login/verify')
      .send({ credential: {} })
      .expect(501);
    expect(verify.body).not.toHaveProperty('token');
    expect(verify.body).not.toHaveProperty('user');
  });
});
