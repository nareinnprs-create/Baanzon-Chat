const express = require('express');
const request = require('supertest');

const mockAdminModerate = jest.fn((_req, res) => res.status(200).json({ ok: true }));
const mockAdminUpdate = jest.fn((_req, res) => res.status(200).json({ ok: true }));
const mockAdminList = jest.fn((_req, res) => res.status(200).json({ feedback: [] }));
const mockRequireAdminAccess = jest.fn((req, res, next) => {
  if (req.headers['x-admin'] === 'true') {
    return next();
  }
  return res.status(403).json({ error: 'Forbidden' });
});

jest.mock('~/server/middleware', () => ({
  requireJwtAuth: (req, _res, next) => {
    req.user = { id: 'admin-1', twoFactorEnabled: req.headers['x-mfa'] !== 'off' };
    next();
  },
  requireAdminMfa: jest.requireActual('../../middleware/requireAdminMfa'),
}));
jest.mock('~/server/middleware/config/app', () => (_req, _res, next) => next());
jest.mock('~/server/middleware/roles/capabilities', () => ({
  requireCapability: jest.fn(() => mockRequireAdminAccess),
}));
jest.mock('~/server/services/Feedback/handlers', () => ({
  handlers: {
    adminList: (...args) => mockAdminList(...args),
    adminUpdate: (...args) => mockAdminUpdate(...args),
    adminModerate: (...args) => mockAdminModerate(...args),
    list: jest.fn(),
    get: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
  },
}));

const feedbackRouter = require('../feedback');

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/feedback', feedbackRouter);
  return app;
}

const REPORT_ID = '507f1f77bcf86cd799439011';

describe('feedback admin routes', () => {
  beforeEach(() => {
    mockAdminModerate.mockClear();
    mockAdminUpdate.mockClear();
    mockAdminList.mockClear();
    mockRequireAdminAccess.mockClear();
  });

  it('gates admin moderation behind ACCESS_ADMIN', async () => {
    const app = buildApp();

    const forbidden = await request(app)
      .post(`/api/feedback/admin/${REPORT_ID}/moderate`)
      .send({ action: 'dismiss' });
    expect(forbidden.status).toBe(403);
    expect(mockAdminModerate).not.toHaveBeenCalled();

    const allowed = await request(app)
      .post(`/api/feedback/admin/${REPORT_ID}/moderate`)
      .set('x-admin', 'true')
      .send({ action: 'dismiss' });
    expect(allowed.status).toBe(200);
    expect(mockAdminModerate).toHaveBeenCalledTimes(1);
  });

  it('gates admin list and update routes behind ACCESS_ADMIN', async () => {
    const app = buildApp();

    expect((await request(app).get('/api/feedback/admin')).status).toBe(403);
    expect(mockAdminList).not.toHaveBeenCalled();

    expect(
      (await request(app).patch(`/api/feedback/admin/${REPORT_ID}`).send({ status: 'closed' }))
        .status,
    ).toBe(403);
    expect(mockAdminUpdate).not.toHaveBeenCalled();
  });

  it('requires MFA on feedback admin routes', async () => {
    const app = buildApp();
    const res = await request(app)
      .get('/api/feedback/admin')
      .set('x-admin', 'true')
      .set('x-mfa', 'off');
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ error: 'MFA required', code: 'mfa_required' });
    expect(mockAdminList).not.toHaveBeenCalled();
  });
});
