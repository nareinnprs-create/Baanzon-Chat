const mockCreateHandlers = jest.fn();
const mockCreateService = jest.fn();
const mockCreateEngine = jest.fn();
const mockCreateArtifacts = jest.fn();
const mockResolveSettings = jest.fn();

jest.mock('@librechat/api', () => ({
  createBrowserAgentHandlers: (...args) => mockCreateHandlers(...args),
  createBrowserAgentService: (...args) => mockCreateService(...args),
  createPlaywrightBrowserEngine: (...args) => mockCreateEngine(...args),
  createDiskBrowserArtifactStore: (...args) => mockCreateArtifacts(...args),
  resolveBrowserAgentSettings: (...args) => mockResolveSettings(...args),
}));
jest.mock('~/server/middleware/requireJwtAuth', () => (req, _res, next) => {
  req.user = { id: 'user-1', role: 'USER' };
  next();
});
jest.mock('~/server/middleware/limiters', () => ({
  projectsLimiter: (_req, _res, next) => next(),
}));
jest.mock('~/models', () => ({
  createBrowserRun: jest.fn(),
  getBrowserRun: jest.fn(),
  listBrowserRuns: jest.fn(),
  markBrowserRunRunning: jest.fn(),
  approveBrowserRun: jest.fn(),
  rejectBrowserRun: jest.fn(),
  cancelBrowserRun: jest.fn(),
  updateBrowserRunStep: jest.fn(),
  completeBrowserRun: jest.fn(),
}));

const captured = {};

mockResolveSettings.mockReturnValue({ screenshotDir: '/tmp/browser-agent' });
mockCreateEngine.mockImplementation(() => {
  captured.engine = { name: 'playwright' };
  return captured.engine;
});
mockCreateArtifacts.mockImplementation(() => {
  captured.artifacts = { saveScreenshot: jest.fn(), readScreenshot: jest.fn() };
  return captured.artifacts;
});
mockCreateService.mockImplementation((deps) => {
  captured.serviceDeps = deps;
  captured.service = { service: true };
  return captured.service;
});
mockCreateHandlers.mockImplementation((deps) => {
  captured.handlersDeps = deps;
  return {
    getStatus: (req, res) => res.status(200).json({ status: true }),
    createRun: (req, res) => res.status(201).json({ route: 'createRun', body: req.body }),
    listRuns: (req, res) => res.status(200).json({ route: 'listRuns' }),
    getRun: (req, res) => res.status(200).json({ route: 'getRun', id: req.params.id }),
    approveRun: (req, res) => res.status(200).json({ route: 'approveRun', id: req.params.id }),
    rejectRun: (req, res) => res.status(200).json({ route: 'rejectRun', id: req.params.id }),
    cancelRun: (req, res) => res.status(200).json({ route: 'cancelRun', id: req.params.id }),
    executeStep: (req, res) =>
      res.status(200).json({
        route: 'executeStep',
        id: req.params.id,
        stepId: req.params.stepId,
      }),
    getScreenshot: (req, res) =>
      res
        .status(200)
        .json({ route: 'getScreenshot', id: req.params.id, stepId: req.params.stepId }),
  };
});

const express = require('express');
const request = require('supertest');
const router = require('../browserAgent');

function app() {
  const instance = express();
  instance.use(express.json());
  instance.use('/', router);
  return instance;
}

describe('browser agent route wiring', () => {
  it('wires the service store, engine, artifact store and handlers', () => {
    const deps = captured.serviceDeps;
    expect(deps).toBeDefined();
    expect(typeof deps.store.createBrowserRun).toBe('function');
    expect(typeof deps.store.getBrowserRun).toBe('function');
    expect(typeof deps.store.listBrowserRuns).toBe('function');
    expect(typeof deps.store.markBrowserRunRunning).toBe('function');
    expect(typeof deps.store.approveBrowserRun).toBe('function');
    expect(typeof deps.store.rejectBrowserRun).toBe('function');
    expect(typeof deps.store.cancelBrowserRun).toBe('function');
    expect(typeof deps.store.updateBrowserRunStep).toBe('function');
    expect(typeof deps.store.completeBrowserRun).toBe('function');
    expect(deps.engine).toBe(captured.engine);
    expect(deps.artifacts).toBe(captured.artifacts);
    expect(captured.handlersDeps).toEqual({ service: captured.service });
  });

  it('registers every browser agent endpoint under the router', async () => {
    const instance = app();
    expect((await request(instance).get('/status')).status).toBe(200);
    expect((await request(instance).post('/runs').send({ goal: 'x' })).body).toEqual({
      route: 'createRun',
      body: { goal: 'x' },
    });
    expect((await request(instance).get('/runs')).body.route).toBe('listRuns');
    expect((await request(instance).get('/runs/run-1')).body).toEqual({
      route: 'getRun',
      id: 'run-1',
    });
    expect((await request(instance).post('/runs/run-1/approve').send({})).body.route).toBe(
      'approveRun',
    );
    expect((await request(instance).post('/runs/run-1/reject').send({})).body.route).toBe(
      'rejectRun',
    );
    expect((await request(instance).post('/runs/run-1/cancel').send({})).body.route).toBe(
      'cancelRun',
    );
    expect(
      (await request(instance).post('/runs/run-1/steps/step-1/execute').send({})).body,
    ).toEqual({ route: 'executeStep', id: 'run-1', stepId: 'step-1' });
    expect((await request(instance).get('/runs/run-1/steps/step-1/screenshot')).body).toEqual({
      route: 'getScreenshot',
      id: 'run-1',
      stepId: 'step-1',
    });
  });
});
