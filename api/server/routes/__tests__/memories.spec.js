const express = require('express');
const request = require('supertest');

jest.mock('@librechat/api', () => ({
  ...jest.requireActual('@librechat/api'),
  Tokenizer: {
    getTokenCount: jest.fn().mockReturnValue(5),
  },
  generateCheckAccess: jest.fn(() => (req, res, next) => next()),
}));

jest.mock('librechat-data-provider', () => ({
  ...jest.requireActual('librechat-data-provider'),
}));

jest.mock('~/models', () => ({
  getAllUserMemories: jest.fn(),
  getUserMemories: jest.fn(),
  toggleUserMemories: jest.fn(),
  getRoleByName: jest.fn(),
  createMemory: jest.fn(),
  deleteMemory: jest.fn(),
  setMemory: jest.fn(),
  getAgents: jest.fn(),
}));

jest.mock('~/server/services/PermissionService', () => ({
  findAccessibleResources: jest.fn().mockResolvedValue([]),
}));

jest.mock('~/server/middleware', () => ({
  requireJwtAuth: (req, res, next) => next(),
  configMiddleware: (req, res, next) => next(),
}));

const { createMemory, getUserMemories, setMemory } = require('~/models');

describe('memories routes', () => {
  let app;

  beforeAll(() => {
    const memoriesRouter = require('../memories');

    app = express();
    app.use(express.json());
    app.use((req, res, next) => {
      req.user = { id: 'user-1', role: 'USER' };
      next();
    });
    app.use('/api/memories', memoriesRouter);
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('POST /', () => {
    it('returns 400 when the key contains invalid characters', async () => {
      const response = await request(app)
        .post('/api/memories')
        .send({ key: 'My Key!', value: 'some value' });

      expect(response.status).toBe(400);
      expect(response.body.error).toContain('lowercase letters and underscores');
      expect(createMemory).not.toHaveBeenCalled();
    });

    it('returns 400 when the key contains uppercase letters', async () => {
      const response = await request(app)
        .post('/api/memories')
        .send({ key: 'myKey', value: 'some value' });

      expect(response.status).toBe(400);
      expect(response.body.error).toContain('lowercase letters and underscores');
      expect(createMemory).not.toHaveBeenCalled();
    });

    it('creates a memory when the key is valid', async () => {
      getUserMemories
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ key: 'my_key', value: 'some value', tokenCount: 5 }]);
      createMemory.mockResolvedValue({ ok: true });

      const response = await request(app)
        .post('/api/memories')
        .send({ key: 'my_key', value: 'some value' });

      expect(response.status).toBe(201);
      expect(response.body.created).toBe(true);
      expect(createMemory).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 'user-1', key: 'my_key' }),
      );
    });

    it('persists source, confidence and metadata and rejects invalid confidence', async () => {
      getUserMemories.mockResolvedValueOnce([]).mockResolvedValueOnce([
        {
          key: 'my_key',
          value: 'some value',
          tokenCount: 5,
          source: 'agent',
          confidence: 0.8,
          metadata: { tags: ['work'] },
        },
      ]);
      createMemory.mockResolvedValue({ ok: true });

      const response = await request(app)
        .post('/api/memories')
        .send({
          key: 'my_key',
          value: 'some value',
          source: 'agent',
          confidence: 0.8,
          metadata: { tags: ['work'] },
        });

      expect(response.status).toBe(201);
      expect(createMemory).toHaveBeenCalledWith(
        expect.objectContaining({
          source: 'agent',
          confidence: 0.8,
          metadata: { tags: ['work'] },
        }),
      );

      const bad = await request(app)
        .post('/api/memories')
        .send({ key: 'my_key', value: 'some value', confidence: 2 });
      expect(bad.status).toBe(400);
      expect(bad.body.error).toContain('confidence');
    });
  });

  describe('GET /', () => {
    const { getAllUserMemories } = require('~/models');

    it('ranks memories by relevance when q is sent and reports expiringSoon', async () => {
      const soon = new Date(Date.now() + 2 * 86400000).toISOString();
      getAllUserMemories.mockResolvedValue([
        {
          key: 'drink',
          value: 'masala chai',
          tokenCount: 2,
          updated_at: '2026-12-20T00:00:00.000Z',
        },
        {
          key: 'city',
          value: 'Pune',
          tokenCount: 1,
          updated_at: '2026-12-01T00:00:00.000Z',
          expiresAt: soon,
        },
      ]);

      const response = await request(app).get('/api/memories?q=pune');

      expect(response.status).toBe(200);
      expect(response.body.memories.map((memory) => memory.key)).toEqual(['city']);
      expect(response.body.expiringSoon).toEqual([{ key: 'city', expiresAt: soon }]);
    });

    it('returns deterministic recall results with an explicit vector fallback', async () => {
      getAllUserMemories.mockResolvedValue([
        { key: 'city', value: 'Pune', tokenCount: 1, updated_at: '2026-12-20T00:00:00.000Z' },
        { key: 'old_city', value: 'Pune', tokenCount: 1, updated_at: '2026-01-01T00:00:00.000Z' },
        {
          key: 'drink',
          value: 'masala chai',
          tokenCount: 2,
          updated_at: '2026-12-20T00:00:00.000Z',
        },
      ]);

      const response = await request(app).get('/api/memories/recall?q=city&limit=1');

      expect(response.status).toBe(200);
      expect(response.body.mode).toBe('deterministic');
      expect(response.body.fallback).toBe(true);
      expect(response.body.fallbackReason).toBe('vector_not_configured');
      expect(response.body.query).toBe('city');
      expect(response.body.limit).toBe(1);
      expect(response.body.memories.map((memory) => memory.key)).toEqual(['city']);
    });

    it('answers empty recall results without error for a blank query', async () => {
      getAllUserMemories.mockResolvedValue([]);

      const response = await request(app).get('/api/memories/recall');

      expect(response.status).toBe(200);
      expect(response.body.memories).toEqual([]);
      expect(response.body.mode).toBe('deterministic');
      expect(response.body.fallbackReason).toBe('vector_not_configured');
    });
  });

  describe('PATCH /:key', () => {
    it('returns 400 when renaming to a key with invalid characters', async () => {
      const response = await request(app)
        .patch('/api/memories/my_key')
        .send({ key: 'New Key', value: 'updated value' });

      expect(response.status).toBe(400);
      expect(response.body.error).toContain('lowercase letters and underscores');
      expect(createMemory).not.toHaveBeenCalled();
    });

    it('returns 400 when the key is not a string', async () => {
      const response = await request(app)
        .patch('/api/memories/my_key')
        .send({ key: 123, value: 'updated value' });

      expect(response.status).toBe(400);
      expect(response.body.error).toBe('Key must be a string.');
      expect(setMemory).not.toHaveBeenCalled();
      expect(createMemory).not.toHaveBeenCalled();
    });

    it('rejects a whitespace-only rename instead of updating the existing memory', async () => {
      getUserMemories.mockResolvedValue([{ key: 'my_key', value: 'old value', tokenCount: 5 }]);
      setMemory.mockResolvedValue({ ok: true });

      const response = await request(app)
        .patch('/api/memories/my_key')
        .send({ key: ' \t\n ', value: 'updated value' });

      expect(response.status).toBe(400);
      expect(setMemory).not.toHaveBeenCalled();
      expect(createMemory).not.toHaveBeenCalled();
    });

    it('trims the new key before validating and renaming', async () => {
      const { deleteMemory } = require('~/models');
      getUserMemories
        .mockResolvedValueOnce([{ key: 'my_key', value: 'old value', tokenCount: 5 }])
        .mockResolvedValueOnce([{ key: 'new_key', value: 'updated value', tokenCount: 5 }]);
      createMemory.mockResolvedValue({ ok: true });
      deleteMemory.mockResolvedValue({ ok: true });

      const response = await request(app)
        .patch('/api/memories/my_key')
        .send({ key: '  new_key  ', value: 'updated value' });

      expect(response.status).toBe(200);
      expect(createMemory).toHaveBeenCalledWith(expect.objectContaining({ key: 'new_key' }));
      expect(deleteMemory).toHaveBeenCalledWith(expect.objectContaining({ key: 'my_key' }));
    });

    it('updates the value when the key is unchanged', async () => {
      getUserMemories
        .mockResolvedValueOnce([{ key: 'my_key', value: 'old value', tokenCount: 5 }])
        .mockResolvedValueOnce([{ key: 'my_key', value: 'updated value', tokenCount: 5 }]);
      setMemory.mockResolvedValue({ ok: true });

      const response = await request(app)
        .patch('/api/memories/my_key')
        .send({ value: 'updated value' });

      expect(response.status).toBe(200);
      expect(response.body.updated).toBe(true);
      expect(setMemory).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 'user-1', key: 'my_key' }),
      );
    });

    it('forwards metadata fields on update and rejects malformed metadata', async () => {
      getUserMemories
        .mockResolvedValueOnce([{ key: 'my_key', value: 'old value', tokenCount: 5 }])
        .mockResolvedValueOnce([{ key: 'my_key', value: 'updated value', tokenCount: 5 }]);
      setMemory.mockResolvedValue({ ok: true });

      const ok = await request(app)
        .patch('/api/memories/my_key')
        .send({ value: 'updated value', confidence: 0.6, metadata: { source_note: 'call' } });
      expect(ok.status).toBe(200);
      expect(setMemory).toHaveBeenCalledWith(
        expect.objectContaining({ confidence: 0.6, metadata: { source_note: 'call' } }),
      );

      const bad = await request(app)
        .patch('/api/memories/my_key')
        .send({ value: 'updated value', metadata: ['not-an-object'] });
      expect(bad.status).toBe(400);
    });

    it('forwards explicit clears for source, confidence and metadata on update', async () => {
      getUserMemories
        .mockResolvedValueOnce([{ key: 'my_key', value: 'old value', tokenCount: 5 }])
        .mockResolvedValueOnce([{ key: 'my_key', value: 'updated value', tokenCount: 5 }]);
      setMemory.mockResolvedValue({ ok: true });

      const response = await request(app)
        .patch('/api/memories/my_key')
        .send({ value: 'updated value', source: null, confidence: null, metadata: null });

      expect(response.status).toBe(200);
      expect(setMemory).toHaveBeenCalledWith(
        expect.objectContaining({ source: null, confidence: null, metadata: null }),
      );
    });
  });
});
