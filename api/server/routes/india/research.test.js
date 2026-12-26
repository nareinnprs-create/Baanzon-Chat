const express = require('express');
const request = require('supertest');

const middlewareCalls = [];
const mockRequireJwtAuth = jest.fn((req, _res, next) => {
  middlewareCalls.push('jwt');
  req.user = { id: '68b2f0c498f24c1e78fa0001', role: 'USER' };
  next();
});

const handlerNames = [
  'listPapers',
  'createPaper',
  'updatePaper',
  'deletePaper',
  'getMatrix',
  'importPapers',
  'exportPapers',
  'listChapters',
  'createChapter',
  'updateChapter',
  'deleteChapter',
  'addComment',
  'checkOriginality',
  'formatThesis',
  'validateIdea',
  'createBusinessPlan',
  'matchSchemes',
  'listSchemes',
  'lookupCitation',
  'checkOriginalityExternal',
  'listBankDprTemplates',
  'generateBankDpr',
  'exportFinancialModel',
];

const mockHandlers = {};
for (const name of handlerNames) {
  mockHandlers[name] = jest.fn((_req, res) => res.status(200).json({ handler: name }));
}

const mockCreateIndiaResearchHandlers = jest.fn(() => mockHandlers);
const mockCreateDeepResearchLlm = jest.fn(() => ({ llm: true }));
const mockDb = {
  createIndiaRecord: jest.fn(),
  listIndiaRecords: jest.fn(),
  getIndiaRecord: jest.fn(),
  updateIndiaRecord: jest.fn(),
  deleteIndiaRecord: jest.fn(),
};

jest.mock(
  '@librechat/api',
  () => ({
    createIndiaResearchHandlers: (...args) => mockCreateIndiaResearchHandlers(...args),
    createDeepResearchLlm: (...args) => mockCreateDeepResearchLlm(...args),
    createIndiaCreditEnforcement: jest.fn(() => ({})),
    runIndiaCreditedAction: jest.fn(async ({ execute }) => execute()),
  }),
  { virtual: true },
);
jest.mock('~/server/middleware/requireJwtAuth', () => mockRequireJwtAuth);
jest.mock('~/server/middleware/config/app', () => (req, _res, next) => {
  req.config = {};
  next();
});
jest.mock('~/models', () => mockDb);

const envKeys = ['OPRAIZ_BASEURL', 'OPRAIZ_API_KEY', 'INDIA_RESEARCH_MODEL', 'DEEP_RESEARCH_MODEL'];
const originalEnv = {};

function createApp() {
  jest.resetModules();
  const router = require('./research');
  const app = express();
  app.use(express.json());
  app.use('/api/india', router);
  return app;
}

describe('india research route wiring', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    middlewareCalls.length = 0;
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

  it('wires all research and founder routes through jwt auth and handlers', async () => {
    const app = createApp();
    const routes = [
      ['get', '/api/india/research/papers', 'listPapers'],
      ['post', '/api/india/research/papers', 'createPaper'],
      ['post', '/api/india/research/papers/import', 'importPapers'],
      ['get', '/api/india/research/papers/export?format=bibtex', 'exportPapers'],
      ['patch', '/api/india/research/papers/abc', 'updatePaper'],
      ['delete', '/api/india/research/papers/abc', 'deletePaper'],
      ['get', '/api/india/research/matrix', 'getMatrix'],
      ['get', '/api/india/research/thesis/chapters', 'listChapters'],
      ['post', '/api/india/research/thesis/chapters', 'createChapter'],
      ['patch', '/api/india/research/thesis/chapters/abc', 'updateChapter'],
      ['delete', '/api/india/research/thesis/chapters/abc', 'deleteChapter'],
      ['post', '/api/india/research/thesis/chapters/abc/comments', 'addComment'],
      ['post', '/api/india/research/thesis/originality', 'checkOriginality'],
      ['post', '/api/india/research/thesis/format', 'formatThesis'],
      ['post', '/api/india/founder/validate', 'validateIdea'],
      ['post', '/api/india/founder/business-plan', 'createBusinessPlan'],
      ['post', '/api/india/founder/schemes/match', 'matchSchemes'],
      ['get', '/api/india/founder/schemes', 'listSchemes'],
      ['post', '/api/india/research/citations/lookup', 'lookupCitation'],
      ['post', '/api/india/research/thesis/originality/provider', 'checkOriginalityExternal'],
      ['get', '/api/india/founder/dpr/templates', 'listBankDprTemplates'],
      ['post', '/api/india/founder/dpr', 'generateBankDpr'],
      ['post', '/api/india/founder/financials/export', 'exportFinancialModel'],
    ];

    for (const [method, path, handler] of routes) {
      const res = await request(app)[method](path).send({});
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ handler });
      expect(mockHandlers[handler]).toHaveBeenCalledTimes(1);
    }
    expect(mockRequireJwtAuth).toHaveBeenCalledTimes(routes.length);
    expect(middlewareCalls).toHaveLength(routes.length);
  });

  it('passes db and no LLM when Opraiz env is absent', () => {
    createApp();
    expect(mockCreateIndiaResearchHandlers).toHaveBeenCalledWith({ db: mockDb, llm: undefined });
    expect(mockCreateDeepResearchLlm).not.toHaveBeenCalled();
  });

  it('builds the optional LLM from Opraiz env', () => {
    process.env.OPRAIZ_BASEURL = 'https://gateway.example/v1';
    process.env.OPRAIZ_API_KEY = 'key';
    process.env.INDIA_RESEARCH_MODEL = 'research-model';
    createApp();
    expect(mockCreateDeepResearchLlm).toHaveBeenCalledWith({
      baseUrl: 'https://gateway.example/v1',
      apiKey: 'key',
      model: 'research-model',
    });
    expect(mockCreateIndiaResearchHandlers).toHaveBeenCalledWith({
      db: mockDb,
      llm: { llm: true },
    });
  });

  it('falls back to DEEP_RESEARCH_MODEL and survives LLM init failure', () => {
    process.env.OPRAIZ_BASEURL = 'https://gateway.example/v1';
    process.env.OPRAIZ_API_KEY = 'key';
    process.env.DEEP_RESEARCH_MODEL = 'deep-model';
    mockCreateDeepResearchLlm.mockImplementationOnce(() => {
      throw new Error('bad config');
    });
    createApp();
    expect(mockCreateDeepResearchLlm).toHaveBeenCalledWith({
      baseUrl: 'https://gateway.example/v1',
      apiKey: 'key',
      model: 'deep-model',
    });
    expect(mockCreateIndiaResearchHandlers).toHaveBeenCalledWith({ db: mockDb, llm: undefined });
  });
});
