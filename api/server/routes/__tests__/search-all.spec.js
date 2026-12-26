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
});
