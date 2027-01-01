const mockCreateDeepResearchHandlers = jest.fn();
const mockCreateDeepResearchRunner = jest.fn();
const mockCreateDeepResearchSearchProvider = jest.fn();
const mockCreateDeepResearchLlm = jest.fn();
const mockCreateDeepResearchPageReader = jest.fn();
const mockResolveModelChain = jest.fn();

jest.mock('@librechat/api', () => ({
  createDeepResearchHandlers: (...args) => mockCreateDeepResearchHandlers(...args),
  createDeepResearchRunner: (...args) => mockCreateDeepResearchRunner(...args),
  createDeepResearchSearchProvider: (...args) => mockCreateDeepResearchSearchProvider(...args),
  createDeepResearchLlm: (...args) => mockCreateDeepResearchLlm(...args),
  createDeepResearchPageReader: (...args) => mockCreateDeepResearchPageReader(...args),
}));

jest.mock('~/server/middleware/requireJwtAuth', () => (req, _res, next) => next());
jest.mock('~/server/middleware/limiters', () => ({
  projectsLimiter: (req, _res, next) => next(),
}));
jest.mock('~/server/services/billing/modelRouter', () => ({
  resolveModelChain: (...args) => mockResolveModelChain(...args),
}));

describe('deepResearch route wiring', () => {
  const envKeys = [
    'SEARXNG_INSTANCE_URL',
    'OPRAIZ_BASEURL',
    'OPRAIZ_API_KEY',
    'DEEP_RESEARCH_MODEL',
  ];
  const originalEnv = {};

  beforeEach(() => {
    jest.resetModules();
    mockCreateDeepResearchHandlers.mockReset().mockReturnValue({
      createPlan: jest.fn(),
      runStep: jest.fn(),
      buildReport: jest.fn(),
      askReport: jest.fn(),
      exportReport: jest.fn((_req, res) => res.status(200).json({ exported: true })),
      saveRun: jest.fn((_req, res) => res.status(201).json({ run: {} })),
      updateRun: jest.fn((_req, res) => res.status(200).json({ run: {} })),
      listRuns: jest.fn((_req, res) => res.json({ runs: [] })),
      getRun: jest.fn((_req, res) => res.json({ run: {} })),
      deleteRun: jest.fn((_req, res) => res.json({ deleted: true })),
      exportRun: jest.fn((_req, res) => res.json({ exported: true })),
    });
    mockCreateDeepResearchRunner.mockReset().mockReturnValue({ runner: true });
    mockCreateDeepResearchSearchProvider.mockReset().mockReturnValue({ provider: true });
    mockCreateDeepResearchLlm.mockReset().mockReturnValue({ llm: true });
    mockCreateDeepResearchPageReader.mockReset().mockReturnValue({ pageReader: true });
    mockResolveModelChain.mockReset().mockReturnValue(['chain-model']);
    for (const key of envKeys) {
      originalEnv[key] = process.env[key];
      delete process.env[key];
    }
  });

  afterEach(() => {
    for (const key of envKeys) {
      if (originalEnv[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = originalEnv[key];
      }
    }
  });

  it('wires SearXNG and the Opraiz gateway from env', () => {
    process.env.SEARXNG_INSTANCE_URL = 'http://127.0.0.1:8888/search?q=<query>';
    process.env.OPRAIZ_BASEURL = 'https://gateway.example/v1';
    process.env.OPRAIZ_API_KEY = 'key';
    process.env.DEEP_RESEARCH_MODEL = 'custom-model';

    require('./deepResearch');

    expect(mockCreateDeepResearchSearchProvider).toHaveBeenCalledWith({
      instanceUrl: 'http://127.0.0.1:8888/search?q=<query>',
    });
    expect(mockCreateDeepResearchLlm).toHaveBeenCalledWith({
      baseUrl: 'https://gateway.example/v1',
      apiKey: 'key',
      model: 'custom-model',
    });
    expect(mockCreateDeepResearchRunner).toHaveBeenCalledWith({
      searchProvider: { provider: true },
      llm: { llm: true },
      pageReader: { pageReader: true },
    });
    expect(mockCreateDeepResearchHandlers).toHaveBeenCalledWith({
      runner: { runner: true },
      runStore: expect.any(Object),
    });
  });

  it('resolves the Baanzon Intelligence chain when no model override is set', () => {
    process.env.OPRAIZ_BASEURL = 'https://gateway.example/v1';
    process.env.OPRAIZ_API_KEY = 'key';

    require('./deepResearch');

    expect(mockResolveModelChain).toHaveBeenCalledWith('lite', 'baanzon-intelligence');
    expect(mockCreateDeepResearchLlm).toHaveBeenCalledWith(
      expect.objectContaining({ model: 'chain-model' }),
    );
  });

  it('omits the LLM when gateway credentials are absent instead of crashing', () => {
    require('./deepResearch');

    expect(mockCreateDeepResearchLlm).not.toHaveBeenCalled();
    expect(mockCreateDeepResearchRunner).toHaveBeenCalledWith({
      searchProvider: { provider: true },
      llm: undefined,
      pageReader: { pageReader: true },
    });
  });

  it('registers the report export endpoint', async () => {
    const express = require('express');
    const request = require('supertest');
    const router = require('./deepResearch');
    const app = express();
    app.use(express.json());
    app.use('/api/deep-research', router);

    const response = await request(app).post('/api/deep-research/report/export').send({});

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ exported: true });
  });
});
