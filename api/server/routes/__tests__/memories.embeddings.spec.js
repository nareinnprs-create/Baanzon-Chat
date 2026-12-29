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
const mockGetMemoriesWithVectors = jest.fn();
const mockGetMemoriesMissingEmbeddings = jest.fn();
const mockSetMemoryEmbedding = jest.fn();
const mockListIndiaRecords = jest.fn();
const mockCreateIndiaRecord = jest.fn();
const mockUpdateIndiaRecord = jest.fn();
const mockToggleUserMemories = jest.fn();

jest.mock('~/models', () => ({
  getAllUserMemories: (...args) => mockGetAllUserMemories(...args),
  getUserMemories: jest.fn(),
  toggleUserMemories: (...args) => mockToggleUserMemories(...args),
  getRoleByName: jest.fn(),
  createMemory: jest.fn(),
  deleteMemory: jest.fn(),
  setMemory: jest.fn(),
  setMemoryById: jest.fn(),
  deleteMemoryById: jest.fn(),
  getAgent: jest.fn(),
  getAgents: jest.fn(),
  getMemoriesWithVectors: (...args) => mockGetMemoriesWithVectors(...args),
  getMemoriesMissingEmbeddings: (...args) => mockGetMemoriesMissingEmbeddings(...args),
  setMemoryEmbedding: (...args) => mockSetMemoryEmbedding(...args),
  listIndiaRecords: (...args) => mockListIndiaRecords(...args),
  createIndiaRecord: (...args) => mockCreateIndiaRecord(...args),
  updateIndiaRecord: (...args) => mockUpdateIndiaRecord(...args),
}));

jest.mock('~/server/services/PermissionService', () => ({
  checkPermission: jest.fn(),
  findAccessibleResources: jest.fn().mockResolvedValue([]),
}));
jest.mock('~/server/middleware/roles/capabilities', () => ({ hasCapability: jest.fn() }));
jest.mock('~/server/middleware', () => ({
  requireJwtAuth: (req, res, next) => next(),
  configMiddleware: (req, res, next) => {
    req.config = {};
    next();
  },
}));

const originalFetch = global.fetch;
const mockFetch = jest.fn();
global.fetch = mockFetch;
const memoriesRouter = require('../memories');

describe('memory persistent vector index, backfill and temporary exclusion', () => {
  let app;

  beforeAll(() => {
    app = express();
    app.use(express.json());
    app.use((req, res, next) => {
      req.user = { id: 'user-1', role: 'USER', personalization: { memories: true } };
      next();
    });
    app.use('/api/memories', memoriesRouter);
  });

  beforeEach(() => {
    mockGetAllUserMemories.mockReset();
    mockGetMemoriesWithVectors.mockReset();
    mockGetMemoriesMissingEmbeddings.mockReset();
    mockSetMemoryEmbedding.mockReset();
    mockListIndiaRecords.mockReset().mockResolvedValue([]);
    mockCreateIndiaRecord.mockReset().mockResolvedValue({ id: 'pref-1' });
    mockUpdateIndiaRecord.mockReset().mockResolvedValue({ id: 'pref-1' });
    mockToggleUserMemories.mockReset();
    mockFetch.mockReset().mockImplementation(async (_url, init) => {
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

  it('recalls from persisted memory vectors with a single query embedding call', async () => {
    mockGetAllUserMemories.mockResolvedValue([
      { key: 'city', value: 'Pune', tokenCount: 1, updated_at: '2026-12-20T00:00:00.000Z' },
      { key: 'drink', value: 'masala chai', tokenCount: 2, updated_at: '2026-12-20T00:00:00.000Z' },
    ]);
    mockGetMemoriesWithVectors.mockResolvedValue([
      {
        _id: 'm1',
        key: 'city',
        value: 'Pune',
        tokenCount: 1,
        updated_at: '2026-12-20T00:00:00.000Z',
        embeddingVector: [1, 0],
      },
      {
        _id: 'm2',
        key: 'drink',
        value: 'masala chai',
        tokenCount: 2,
        updated_at: '2026-12-20T00:00:00.000Z',
        embeddingVector: [0, 1],
      },
    ]);

    const response = await request(app).get('/api/memories/recall?q=where%20do%20i%20live');

    expect(response.status).toBe(200);
    expect(response.body.mode).toBe('vector');
    expect(response.body.fallback).toBe(false);
    expect(response.body.memories.map((memory) => memory.key)).toEqual(['city']);
    expect(mockGetMemoriesWithVectors).toHaveBeenCalled();
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const sentBody = JSON.parse(String(mockFetch.mock.calls[0][1].body));
    expect(sentBody.input).toEqual(['where do i live']);
  });

  it('excludes memories from temporary chats by default and honors the stored preference', async () => {
    mockGetAllUserMemories.mockResolvedValue([]);
    const excluded = await request(app).get('/api/memories/recall?q=city&temporary=1');
    expect(excluded.status).toBe(200);
    expect(excluded.body).toMatchObject({ memories: [], excluded: 'temporary_chat' });
    expect(mockFetch).not.toHaveBeenCalled();

    mockListIndiaRecords.mockResolvedValueOnce([
      { id: 'pref-1', data: { excludeTemporaryChats: false } },
    ]);
    mockGetAllUserMemories.mockResolvedValue([
      { key: 'city', value: 'Pune', tokenCount: 1, updated_at: '2026-12-20T00:00:00.000Z' },
    ]);
    mockGetMemoriesWithVectors.mockResolvedValue([
      {
        _id: 'm1',
        key: 'city',
        value: 'Pune',
        tokenCount: 1,
        updated_at: '2026-12-20T00:00:00.000Z',
        embeddingVector: [1, 0],
      },
    ]);
    const included = await request(app).get(
      '/api/memories/recall?q=where%20do%20i%20live&temporary=1',
    );
    expect(included.body.excluded).toBeUndefined();
    expect(included.body.memories.map((memory) => memory.key)).toEqual(['city']);
  });

  it('fails closed on temporary recall when the preference lookup fails', async () => {
    mockListIndiaRecords.mockRejectedValueOnce(new Error('preference store unavailable'));
    mockGetAllUserMemories.mockResolvedValue([
      { key: 'city', value: 'Pune', tokenCount: 1, updated_at: '2026-12-20T00:00:00.000Z' },
    ]);
    const excluded = await request(app).get('/api/memories/recall?q=city&isTemporary=true');
    expect(excluded.status).toBe(200);
    expect(excluded.body).toMatchObject({ memories: [], excluded: 'temporary_chat' });
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('persists excludeTemporaryChats through PATCH /preferences and returns it on GET /', async () => {
    const patch = await request(app)
      .patch('/api/memories/preferences')
      .send({ excludeTemporaryChats: false });
    expect(patch.status).toBe(200);
    expect(patch.body.preferences).toMatchObject({ memories: true, excludeTemporaryChats: false });
    expect(mockCreateIndiaRecord).toHaveBeenCalledWith('user-1', 'memory_preferences', {
      excludeTemporaryChats: false,
    });

    mockGetAllUserMemories.mockResolvedValue([]);
    mockListIndiaRecords.mockResolvedValueOnce([
      { id: 'pref-1', data: { excludeTemporaryChats: false } },
    ]);
    const list = await request(app).get('/api/memories');
    expect(list.status).toBe(200);
    expect(list.body.excludeTemporaryChats).toBe(false);
  });

  it('backfills missing memory embeddings and reports counts', async () => {
    mockGetMemoriesMissingEmbeddings.mockResolvedValue([
      { _id: 'm1', key: 'city', value: 'Pune' },
      { _id: 'm2', key: 'drink', value: 'masala chai' },
    ]);
    mockSetMemoryEmbedding.mockResolvedValue({ ok: true });

    const response = await request(app)
      .post('/api/memories/embeddings/backfill')
      .send({ limit: 10 });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      ok: true,
      scanned: 2,
      embedded: 2,
      skipped: 0,
      failed: 0,
    });
    expect(mockSetMemoryEmbedding).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        id: 'm1',
        vectorId: 'memory:m1',
        vector: [1, 0],
        dimensions: 2,
      }),
    );
  });
});
