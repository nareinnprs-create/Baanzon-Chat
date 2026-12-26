const express = require('express');
const request = require('supertest');

let mockAuthRejection = null;

jest.mock('~/server/middleware/requireJwtAuth', () => (req, res, next) => {
  if (mockAuthRejection) {
    return res.status(mockAuthRejection.status).json({ error: mockAuthRejection.error });
  }
  req.user = { id: '507f1f77bcf86cd7994390aa' };
  return next();
});

jest.mock('~/server/middleware/limiters/searchLimiter', () => ({
  searchLimiter: (_req, _res, next) => next(),
}));

jest.mock('~/models', () => ({
  searchConversationsByTitle: jest.fn(),
  searchChatProjectsByTitle: jest.fn(),
  searchMemoriesByKeyOrValue: jest.fn(),
  searchFilesByFilename: jest.fn(),
  searchArtifactsByTitle: jest.fn(),
}));

const db = require('~/models');
const searchAllRouter = require('../search-all');

const buildApp = () => {
  const app = express();
  app.use('/api/search/all', searchAllRouter);
  return app;
};

describe('GET /api/search/all route', () => {
  beforeEach(() => {
    mockAuthRejection = null;
    db.searchConversationsByTitle.mockResolvedValue([]);
    db.searchChatProjectsByTitle.mockResolvedValue([]);
    db.searchMemoriesByKeyOrValue.mockResolvedValue([]);
    db.searchFilesByFilename.mockResolvedValue([]);
    db.searchArtifactsByTitle.mockResolvedValue([]);
  });

  it('wires every entity store into the handler and returns typed hits', async () => {
    db.searchFilesByFilename.mockResolvedValue([
      {
        id: 'file-1',
        filename: 'budget.xlsx',
        conversationId: 'conv-1',
        updatedAt: '2026-10-08T10:00:00.000Z',
      },
    ]);
    db.searchArtifactsByTitle.mockResolvedValue([
      { id: 'art-1', title: 'Budget report', updatedAt: '2026-10-09T10:00:00.000Z' },
    ]);

    const response = await request(buildApp()).get('/api/search/all?q=budget');

    expect(response.status).toBe(200);
    expect(response.body.results).toEqual([
      {
        type: 'artifact',
        id: 'art-1',
        title: 'Budget report',
        updatedAt: '2026-10-09T10:00:00.000Z',
        href: '/canvas?artifactId=art-1',
      },
      {
        type: 'file',
        id: 'file-1',
        title: 'budget.xlsx',
        updatedAt: '2026-10-08T10:00:00.000Z',
        href: '/c/conv-1',
      },
    ]);
    expect(db.searchFilesByFilename).toHaveBeenCalledWith('507f1f77bcf86cd7994390aa', 'budget', 10);
    expect(db.searchArtifactsByTitle).toHaveBeenCalledWith(
      '507f1f77bcf86cd7994390aa',
      'budget',
      10,
    );
  });

  it('returns 401 when the auth middleware rejects the request', async () => {
    mockAuthRejection = { status: 401, error: 'Unauthorized' };

    const response = await request(buildApp()).get('/api/search/all?q=budget');

    expect(response.status).toBe(401);
    expect(db.searchFilesByFilename).not.toHaveBeenCalled();
  });

  it('routes conversation-less file hits to the file route', async () => {
    db.searchFilesByFilename.mockResolvedValue([
      {
        id: 'file 2',
        filename: 'notes.txt',
        conversationId: null,
        updatedAt: '2026-10-04T10:00:00.000Z',
      },
    ]);

    const response = await request(buildApp()).get('/api/search/all?q=notes');

    expect(response.status).toBe(200);
    expect(response.body.results[0].href).toBe('/files?fileId=file%202');
  });
});

describe('GET /api/search/all full-text conversation path', () => {
  const ORIGINAL_ENV = { ...process.env };

  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
    jest.resetModules();
  });

  it('uses Meilisearch via runRecall when SEARCH + MEILI env are configured', async () => {
    process.env.SEARCH = 'true';
    process.env.MEILI_HOST = 'http://meili.test';
    process.env.MEILI_MASTER_KEY = 'test-key';
    const search = jest.fn(async (index) => {
      if (index === 'convos') {
        return { hits: [{ conversationId: 'conv-ft', title: 'Meili title' }] };
      }
      return { hits: [] };
    });
    const runRecall = jest.fn(async () => ({
      status: 200,
      body: {
        hits: [
          {
            conversationId: 'conv-ft',
            title: 'Meili title',
            snippet: '',
            updatedAt: '2026-10-10T10:00:00.000Z',
          },
        ],
      },
    }));

    jest.resetModules();
    jest.doMock('meilisearch', () => ({
      MeiliSearch: jest.fn(() => ({
        index: jest.fn(() => ({ search })),
      })),
    }));
    jest.doMock('@librechat/api', () => ({
      ...jest.requireActual('@librechat/api'),
      isEnabled: jest.fn((value) => value === 'true'),
      runRecall,
    }));
    jest.doMock('~/server/middleware/requireJwtAuth', () => (req, _res, next) => {
      req.user = { id: '507f1f77bcf86cd7994390aa' };
      next();
    });
    jest.doMock('~/server/middleware/limiters/searchLimiter', () => ({
      searchLimiter: (_req, _res, next) => next(),
    }));
    const models = {
      searchConversationsByTitle: jest.fn().mockResolvedValue([]),
      searchChatProjectsByTitle: jest.fn().mockResolvedValue([]),
      searchMemoriesByKeyOrValue: jest.fn().mockResolvedValue([]),
      searchFilesByFilename: jest.fn().mockResolvedValue([]),
      searchArtifactsByTitle: jest.fn().mockResolvedValue([]),
      getConvosQueried: jest.fn(),
    };
    jest.doMock('~/models', () => models);

    const router = require('../search-all');
    const app = express();
    app.use('/api/search/all', router);

    const response = await request(app).get('/api/search/all?q=budget');

    expect(response.status).toBe(200);
    expect(runRecall).toHaveBeenCalledWith(
      expect.objectContaining({
        query: 'budget',
        userId: '507f1f77bcf86cd7994390aa',
        limit: 10,
      }),
    );
    expect(models.searchConversationsByTitle).not.toHaveBeenCalled();
    expect(response.body.results).toEqual([
      {
        type: 'conversation',
        id: 'conv-ft',
        title: 'Meili title',
        updatedAt: '2026-10-10T10:00:00.000Z',
        href: '/c/conv-ft',
      },
    ]);
  });
});
