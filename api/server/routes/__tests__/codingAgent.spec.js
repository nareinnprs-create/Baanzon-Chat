const express = require('express');
const request = require('supertest');

const mockRequireJwtAuth = jest.fn((req, res, next) => {
  if (req.headers.authorization === 'Bearer valid') {
    req.user = { id: 'user-1', role: 'USER' };
    return next();
  }
  return res.status(401).json({ message: 'Unauthorized' });
});
const mockGetAppConfig = jest.fn(async () => ({
  endpoints: { agents: { statefulCodeSessions: { environments: [] } } },
}));
const mockGetCodeApiAuthHeaders = jest.fn(async () => ({ Authorization: 'Bearer code-token' }));
const mockCreateStatefulBridgeFromConfig = jest.fn(() => null);
const mockResolveCodingAgentSettings = jest.fn(() => ({
  enabled: true,
  workspaceDir: 'C:/workspace',
  maxSteps: 25,
}));
const mockService = { marker: 'service' };
const mockCreateCodingAgentService = jest.fn(() => mockService);
const mockHandlers = {
  getStatus: jest.fn((req, res) => res.status(200).json({ route: 'status', user: req.user.id })),
  listTools: jest.fn((req, res) => res.status(200).json({ route: 'tools' })),
  executeTool: jest.fn((req, res) =>
    res.status(200).json({ route: 'executeTool', body: req.body }),
  ),
  runTask: jest.fn((req, res) => res.status(200).json({ route: 'runTask', body: req.body })),
};
const mockCreateHandlers = jest.fn(() => mockHandlers);

jest.mock('@librechat/api', () => ({
  createCodingAgentHttpHandlers: (...args) => mockCreateHandlers(...args),
  createCodingAgentService: (...args) => mockCreateCodingAgentService(...args),
  createStatefulBridgeFromConfig: (...args) => mockCreateStatefulBridgeFromConfig(...args),
  getCodeApiAuthHeaders: (...args) => mockGetCodeApiAuthHeaders(...args),
  limiterCache: jest.fn(() => undefined),
  resolveCodingAgentSettings: (...args) => mockResolveCodingAgentSettings(...args),
}));
jest.mock(
  '~/server/middleware/requireJwtAuth',
  () =>
    (...args) =>
      mockRequireJwtAuth(...args),
);
jest.mock('~/server/services/Config', () => ({
  getAppConfig: (...args) => mockGetAppConfig(...args),
}));

function loadApp(env = {}) {
  const previous = {};
  for (const [key, value] of Object.entries(env)) {
    previous[key] = process.env[key];
    process.env[key] = value;
  }
  let router;
  jest.isolateModules(() => {
    router = require('../codingAgent');
  });
  for (const [key, value] of Object.entries(previous)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  const app = express();
  app.use(express.json());
  app.use('/api/coding-agent', router);
  return app;
}

describe('coding agent route', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('requires JWT authentication', async () => {
    const res = await request(loadApp()).get('/api/coding-agent/status');
    expect(res.status).toBe(401);
    expect(mockCreateCodingAgentService).not.toHaveBeenCalled();
  });

  it('wires status, tools, execute and run endpoints with per-request services', async () => {
    const app = loadApp();
    const status = await request(app)
      .get('/api/coding-agent/status')
      .set('Authorization', 'Bearer valid');
    expect(status.status).toBe(200);
    expect(status.body).toEqual({ route: 'status', user: 'user-1' });

    const tools = await request(app)
      .get('/api/coding-agent/tools')
      .set('Authorization', 'Bearer valid');
    expect(tools.body).toEqual({ route: 'tools' });

    const execute = await request(app)
      .post('/api/coding-agent/tools/execute')
      .set('Authorization', 'Bearer valid')
      .send({ tool: 'coding_read_file', input: { path: 'a.txt' } });
    expect(execute.body).toEqual({
      route: 'executeTool',
      body: { tool: 'coding_read_file', input: { path: 'a.txt' } },
    });

    const run = await request(app)
      .post('/api/coding-agent/run')
      .set('Authorization', 'Bearer valid')
      .send({ steps: [{ tool: 'coding_list_files' }], conversationId: 'convo-1' });
    expect(run.body).toEqual({
      route: 'runTask',
      body: { steps: [{ tool: 'coding_list_files' }], conversationId: 'convo-1' },
    });

    expect(mockCreateCodingAgentService).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceDir: 'C:/workspace',
        maxSteps: 25,
        bridgeFactory: expect.any(Function),
      }),
    );
    expect(mockCreateHandlers).toHaveBeenCalledWith({ service: mockService });
    expect(mockHandlers.getStatus).toHaveBeenCalledTimes(1);
    expect(mockHandlers.listTools).toHaveBeenCalledTimes(1);
    expect(mockHandlers.executeTool).toHaveBeenCalledTimes(1);
    expect(mockHandlers.runTask).toHaveBeenCalledTimes(1);
  });

  it('builds a stateful bridge factory using app config and Code API auth headers', async () => {
    const app = loadApp();
    await request(app)
      .post('/api/coding-agent/run')
      .set('Authorization', 'Bearer valid')
      .send({
        steps: [{ tool: 'coding_run_command', input: { command: 'ls' } }],
        conversationId: 'c1',
      });
    const serviceOptions = mockCreateCodingAgentService.mock.calls[0][0];
    const bridge = await serviceOptions.bridgeFactory();
    expect(bridge).toBeNull();
    expect(mockGetAppConfig).toHaveBeenCalledWith({ baseOnly: true });
    expect(mockCreateStatefulBridgeFromConfig).toHaveBeenCalledWith(
      expect.objectContaining({
        appConfig: expect.any(Object),
        userId: 'user-1',
        conversationId: 'c1',
        environmentId: null,
        authHeaders: expect.any(Function),
      }),
    );
    const bridgeArgs = mockCreateStatefulBridgeFromConfig.mock.calls[0][0];
    await expect(bridgeArgs.authHeaders()).resolves.toEqual({
      Authorization: 'Bearer code-token',
    });
    expect(mockGetCodeApiAuthHeaders).toHaveBeenCalledWith(
      expect.objectContaining({ user: expect.objectContaining({ id: 'user-1' }) }),
    );
  });

  it('keys unauthenticated fallbacks by normalized IPv6 subnet, not raw address', () => {
    const { codingAgentKeyGenerator } = require('../codingAgent');
    const a = codingAgentKeyGenerator({
      user: {},
      ip: '2001:db8:1::1',
    });
    const b = codingAgentKeyGenerator({
      user: {},
      ip: '2001:db8:1::2',
    });
    expect(a).toBe('2001:db8:1::/56');
    expect(b).toBe(a);
    expect(codingAgentKeyGenerator({ user: { id: 'user-1' }, ip: '2001:db8:1::1' })).toBe('user-1');
  });

  it('rate-limits authenticated requests per user', async () => {
    const app = loadApp({ CODING_AGENT_RATE_LIMIT: '2' });
    await request(app)
      .get('/api/coding-agent/status')
      .set('Authorization', 'Bearer valid')
      .expect(200);
    await request(app)
      .get('/api/coding-agent/status')
      .set('Authorization', 'Bearer valid')
      .expect(200);
    const limited = await request(app)
      .get('/api/coding-agent/status')
      .set('Authorization', 'Bearer valid');
    expect(limited.status).toBe(429);
    expect(limited.body).toMatchObject({ ok: false, code: 'rate_limited' });
  });

  it('forwards handler errors to the error middleware', async () => {
    mockHandlers.getStatus.mockImplementationOnce(() => {
      throw new Error('boom');
    });
    const app = loadApp();
    app.use((error, _req, res, _next) => res.status(500).json({ error: error.message }));
    const res = await request(app)
      .get('/api/coding-agent/status')
      .set('Authorization', 'Bearer valid');
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'boom' });
  });
});
