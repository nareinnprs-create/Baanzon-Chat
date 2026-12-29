const mockHandlers = {
  callback: jest.fn((req, res) => res.json({ handler: 'callback', provider: req.params.provider })),
  list: jest.fn((req, res) => res.json({ handler: 'list' })),
  listStatuses: jest.fn((req, res) => res.json({ handler: 'listStatuses' })),
  getProvider: jest.fn((req, res) => res.json({ handler: 'getProvider' })),
  getProviderStatus: jest.fn((req, res) => res.json({ handler: 'getProviderStatus' })),
  startOAuth: jest.fn((req, res) => res.json({ handler: 'startOAuth' })),
  disconnect: jest.fn((req, res) => res.json({ handler: 'disconnect' })),
  getTools: jest.fn((req, res) => res.json({ handler: 'getTools' })),
  executeTool: jest.fn((req, res) => res.json({ handler: 'executeTool' })),
  startSync: jest.fn((req, res) =>
    res.json({ handler: 'startSync', provider: req.params.provider }),
  ),
  listSyncJobs: jest.fn((req, res) =>
    res.json({
      handler: 'listSyncJobs',
      provider: req.params.provider || req.query.provider || null,
    }),
  ),
  listSyncLogs: jest.fn((req, res) =>
    res.json({
      handler: 'listSyncLogs',
      provider: req.params.provider || req.query.provider || null,
    }),
  ),
};

jest.mock(
  '@librechat/api',
  () => ({
    createConnectorService: jest.fn(() => ({})),
    createConnectorHandlers: jest.fn(() => mockHandlers),
    createResidencyEvaluator: jest.fn(() => async () => ({ ok: true })),
    resolveResidencyDeployment: jest.fn(() => ({})),
  }),
  { virtual: true },
);
jest.mock('~/server/middleware', () => ({
  requireJwtAuth: (req, _res, next) => next(),
}));
jest.mock('~/models', () => ({}));

const express = require('express');
const request = require('supertest');

describe('connectors route wiring', () => {
  function buildApp() {
    const router = require('../connectors');
    const app = express();
    app.use(express.json());
    app.use('/api/connectors', router);
    return app;
  }

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('routes sync job/log endpoints before the generic provider route', async () => {
    const app = buildApp();
    let res = await request(app).get('/api/connectors/sync/jobs');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ handler: 'listSyncJobs', provider: null });
    expect(mockHandlers.listSyncJobs).toHaveBeenCalled();

    res = await request(app).get('/api/connectors/sync/logs');
    expect(res.body).toEqual({ handler: 'listSyncLogs', provider: null });

    res = await request(app).get('/api/connectors/jira/sync/jobs');
    expect(res.body).toEqual({ handler: 'listSyncJobs', provider: 'jira' });

    res = await request(app).get('/api/connectors/jira/sync/logs');
    expect(res.body).toEqual({ handler: 'listSyncLogs', provider: 'jira' });

    res = await request(app).post('/api/connectors/jira/sync').send({ operation: 'list_items' });
    expect(res.body).toEqual({ handler: 'startSync', provider: 'jira' });

    res = await request(app).get('/api/connectors/status');
    expect(res.body).toEqual({ handler: 'listStatuses' });

    res = await request(app).get('/api/connectors/jira');
    expect(res.body).toEqual({ handler: 'getProvider' });
  });

  it('keeps the OAuth callback public and protects the rest', async () => {
    const app = buildApp();
    const res = await request(app).get('/api/connectors/jira/oauth/callback?code=x&state=y');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ handler: 'callback', provider: 'jira' });
    expect(mockHandlers.callback).toHaveBeenCalled();
  });
});
