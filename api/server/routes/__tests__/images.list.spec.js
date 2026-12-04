const express = require('express');
const request = require('supertest');

const mockGetFiles = jest.fn();

jest.mock('~/server/middleware/requireJwtAuth', () => (req, _res, next) => {
  req.user = { id: '6b116c57a3e50f2b010cad8d' };
  next();
});

jest.mock('~/models', () => ({ getFiles: (...args) => mockGetFiles(...args) }));

function app() {
  const instance = express();
  instance.use('/api/images', require('~/server/routes/images'));
  return instance;
}

describe('GET /api/images', () => {
  beforeEach(() => jest.clearAllMocks());

  it('lists only this user\u2019s generated images, newest first', async () => {
    mockGetFiles.mockResolvedValue([
      {
        file_id: 'f1',
        filename: 'a.png',
        filepath: '/images/u/a.png',
        bytes: 10,
        type: 'image/png',
        model: 'flux-1-schnell',
        createdAt: '2026-12-01T00:00:00.000Z',
      },
    ]);

    const res = await request(app()).get('/api/images').expect(200);

    expect(mockGetFiles).toHaveBeenCalledWith(
      { user: '6b116c57a3e50f2b010cad8d', context: 'image_generation' },
      { createdAt: -1 },
      expect.any(Object),
    );
    expect(res.body.images).toEqual([
      {
        fileId: 'f1',
        url: '/images/u/a.png',
        filename: 'a.png',
        bytes: 10,
        type: 'image/png',
        model: 'flux-1-schnell',
        conversationId: undefined,
        createdAt: '2026-12-01T00:00:00.000Z',
      },
    ]);
  });

  it('clamps a silly limit instead of failing', async () => {
    mockGetFiles.mockResolvedValue([]);
    const res = await request(app()).get('/api/images?limit=9999').expect(200);
    expect(res.body.limit).toBe(100);
  });

  it('answers with an empty list, not an error, when there is nothing yet', async () => {
    mockGetFiles.mockResolvedValue(null);
    const res = await request(app()).get('/api/images').expect(200);
    expect(res.body.images).toEqual([]);
  });
});
