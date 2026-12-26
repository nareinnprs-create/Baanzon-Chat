const express = require('express');
const request = require('supertest');

process.env.RAG_EMBEDDING_API_URL = 'https://embed.example/v1';
process.env.RAG_EMBEDDING_API_KEY = 'test-key';
process.env.RAG_EMBEDDING_MODEL = 'embed-small';

jest.mock('@librechat/api', () => ({
  ...jest.requireActual('@librechat/api'),
  Tokenizer: { getTokenCount: jest.fn().mockReturnValue(5) },
  generateCheckAccess: jest.fn(() => (req, res, next) => next()),
}));

const mockGetAllUserMemories = jest.fn();
jest.mock('~/models', () => ({
  getAllUserMemories: (...args) => mockGetAllUserMemories(...args),
  getUserMemories: jest.fn(),
  toggleUserMemories: jest.fn(),
  getRoleByName: jest.fn(),
  createMemory: jest.fn(),
  deleteMemory: jest.fn(),
  setMemory: jest.fn(),
  setMemoryById: jest.fn(),
  deleteMemoryById: jest.fn(),
  getAgent: jest.fn(),
  getAgents: jest.fn(),
}));

jest.mock('~/server/services/PermissionService', () => ({
  checkPermission: jest.fn(),
  findAccessibleResources: jest.fn().mockResolvedValue([]),
}));
jest.mock('~/server/middleware/roles/capabilities', () => ({ hasCapability: jest.fn() }));
jest.mock('~/server/middleware', () => ({
  requireJwtAuth: (req, res, next) => next(),
  configMiddleware: (req, res, next) => next(),
}));

// The provider captures fetch when the router module loads, so install the mock first.
const originalFetch = global.fetch;
const mockFetch = jest.fn();
global.fetch = mockFetch;
const memoriesRouter = require('../memories');

describe('GET /api/memories/recall with configured embeddings', () => {
  let app;

  beforeAll(() => {
    app = express();
    app.use(express.json());
    app.use((req, res, next) => {
      req.user = { id: 'user-1', role: 'USER' };
      next();
    });
    app.use('/api/memories', memoriesRouter);
  });

  beforeEach(() => {
    mockGetAllUserMemories.mockReset();
    mockFetch.mockReset();
    mockFetch.mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init.body));
      return {
        ok: true,
        status: 200,
        statusText: 'OK',
        json: async () => ({
          data: body.input.map((text, index) => ({
            index,
            embedding: text === 'where do i live' || text.includes('Pune') ? [1, 0] : [0, 1],
          })),
        }),
      };
    });
  });

  afterAll(() => {
    global.fetch = originalFetch;
    delete process.env.RAG_EMBEDDING_API_URL;
    delete process.env.RAG_EMBEDDING_API_KEY;
    delete process.env.RAG_EMBEDDING_MODEL;
  });

  it('reranks memories through the configured OpenAI-compatible embedding endpoint', async () => {
    mockGetAllUserMemories.mockResolvedValue([
      { key: 'city', value: 'Pune', tokenCount: 1, updated_at: '2026-12-20T00:00:00.000Z' },
      { key: 'drink', value: 'masala chai', tokenCount: 2, updated_at: '2026-12-20T00:00:00.000Z' },
    ]);

    const response = await request(app).get('/api/memories/recall?q=where%20do%20i%20live');

    expect(response.status).toBe(200);
    expect(mockFetch).toHaveBeenCalledWith(
      'https://embed.example/v1/embeddings',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: 'Bearer test-key' }),
      }),
    );
    expect(response.body.mode).toBe('vector');
    expect(response.body.fallback).toBe(false);
    expect(response.body.memories.map((memory) => memory.key)).toEqual(['city']);
  });

  it('falls back deterministically when the embedding endpoint fails', async () => {
    mockFetch.mockImplementation(async () => ({
      ok: false,
      status: 503,
      statusText: 'Service Unavailable',
      text: async () => 'down',
    }));
    mockGetAllUserMemories.mockResolvedValue([
      { key: 'city', value: 'Pune', tokenCount: 1, updated_at: '2026-12-20T00:00:00.000Z' },
    ]);

    const response = await request(app).get('/api/memories/recall?q=city');

    expect(response.status).toBe(200);
    expect(response.body.mode).toBe('deterministic');
    expect(response.body.fallback).toBe(true);
    expect(response.body.fallbackReason).toBe('vector_unavailable');
    expect(response.body.memories.map((memory) => memory.key)).toEqual(['city']);
  });
});
