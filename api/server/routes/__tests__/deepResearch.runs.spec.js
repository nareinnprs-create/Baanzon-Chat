const express = require('express');
const request = require('supertest');

jest.mock('~/server/middleware/requireJwtAuth', () => (req, res, next) => {
  if (!req.headers.authorization) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  req.user = { id: '507f1f77bcf86cd7994390aa' };
  return next();
});

jest.mock('~/server/middleware/limiters', () => ({
  projectsLimiter: (_req, _res, next) => next(),
}));

jest.mock('~/server/services/billing/modelRouter', () => ({
  resolveModelChain: jest.fn(() => ['chain-model']),
}));

const mockRecords = new Map();
let mockSeq = 0;
jest.mock('~/models', () => ({
  createIndiaRecord: jest.fn(async (userId, kind, data) => {
    mockSeq += 1;
    const record = {
      id: `run-${mockSeq}`,
      user: userId,
      kind,
      data,
      createdAt: '2026-12-27T00:00:00.000Z',
      updatedAt: '2026-12-27T00:00:00.000Z',
    };
    mockRecords.set(record.id, record);
    return record;
  }),
  listIndiaRecords: jest.fn(async (_userId, _kind) => [...mockRecords.values()].reverse()),
  getIndiaRecord: jest.fn(async (_userId, _kind, id) => mockRecords.get(id) ?? null),
  deleteIndiaRecord: jest.fn(async (_userId, _kind, id) => mockRecords.delete(id)),
}));

const deepResearchRouter = require('../deepResearch');

const buildApp = () => {
  const app = express();
  app.use(express.json());
  app.use('/api/deep-research', deepResearchRouter);
  return app;
};

const report = {
  planId: 'plan-1',
  title: 'Fusion outlook',
  summary: 'Demand is rising.',
  generatedAt: '2026-01-01T00:00:00.000Z',
  sections: [
    {
      id: 'section-1',
      heading: 'Demand',
      body: 'Buyers are piloting systems.',
      citations: [{ id: 'citation-1', title: 'EV report', url: 'https://ev.test' }],
    },
  ],
  citations: [{ id: 'citation-1', title: 'EV report', url: 'https://ev.test' }],
};

describe('deep research saved-run routes', () => {
  beforeEach(() => {
    mockRecords.clear();
    mockSeq = 0;
  });

  it('saves, lists, gets, exports and deletes a run', async () => {
    const saved = await request(buildApp())
      .post('/api/deep-research/runs')
      .set('Authorization', 'Bearer test-token')
      .send({ topic: 'Fusion', templateId: 'market', report });
    expect(saved.status).toBe(201);
    expect(saved.body.run).toMatchObject({
      id: 'run-1',
      topic: 'Fusion',
      status: 'completed',
      report: expect.objectContaining({ title: 'Fusion outlook' }),
    });

    const listed = await request(buildApp())
      .get('/api/deep-research/runs')
      .set('Authorization', 'Bearer test-token');
    expect(listed.status).toBe(200);
    expect(listed.body.runs).toEqual([
      expect.objectContaining({ id: 'run-1', topic: 'Fusion', sectionCount: 1, citationCount: 1 }),
    ]);

    const detail = await request(buildApp())
      .get('/api/deep-research/runs/run-1')
      .set('Authorization', 'Bearer test-token');
    expect(detail.status).toBe(200);
    expect(detail.body.run.report.title).toBe('Fusion outlook');

    const exported = await request(buildApp())
      .get('/api/deep-research/runs/run-1/export?format=markdown')
      .set('Authorization', 'Bearer test-token');
    expect(exported.status).toBe(200);
    expect(exported.headers['content-type']).toContain('text/markdown');
    expect(exported.headers['content-disposition']).toContain('research-run-run-1.md');
    expect(exported.text).toContain('# Fusion outlook');

    const removed = await request(buildApp())
      .delete('/api/deep-research/runs/run-1')
      .set('Authorization', 'Bearer test-token');
    expect(removed.status).toBe(200);
    expect(removed.body).toEqual({ deleted: true });

    const missing = await request(buildApp())
      .get('/api/deep-research/runs/run-1')
      .set('Authorization', 'Bearer test-token');
    expect(missing.status).toBe(404);
  });

  it('validates run payloads and requires authentication', async () => {
    const invalid = await request(buildApp())
      .post('/api/deep-research/runs')
      .set('Authorization', 'Bearer test-token')
      .send({ topic: '' });
    expect(invalid.status).toBe(400);

    const unauth = await request(buildApp()).get('/api/deep-research/runs');
    expect(unauth.status).toBe(401);
  });
});
