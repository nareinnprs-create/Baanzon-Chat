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
  createDeepResearchRun: jest.fn(async (input) => {
    mockSeq += 1;
    const record = {
      _id: `run-${mockSeq}`,
      ...input,
      createdAt: new Date('2026-12-27T00:00:00.000Z'),
      updatedAt: new Date('2026-12-27T00:00:00.000Z'),
    };
    mockRecords.set(record._id, record);
    return record;
  }),
  listDeepResearchRuns: jest.fn(async (userId) =>
    [...mockRecords.values()].filter((record) => record.user === userId).reverse(),
  ),
  getDeepResearchRun: jest.fn(async (userId, id) => {
    const record = mockRecords.get(id);
    return record && record.user === userId ? record : null;
  }),
  updateDeepResearchRun: jest.fn(async (userId, id, patch) => {
    const record = mockRecords.get(id);
    if (!record || record.user !== userId) {
      return null;
    }
    const updated = {
      ...record,
      ...patch,
      updatedAt: new Date('2026-12-28T00:00:00.000Z'),
    };
    mockRecords.set(id, updated);
    return updated;
  }),
  deleteDeepResearchRun: jest.fn(async (userId, id) => {
    const record = mockRecords.get(id);
    return Boolean(record && record.user === userId && mockRecords.delete(id));
  }),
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

  it('persists plan progress updates through the dedicated run store', async () => {
    const saved = await request(buildApp())
      .post('/api/deep-research/runs')
      .set('Authorization', 'Bearer test-token')
      .send({ topic: 'Fusion', status: 'plan_ready' });
    const runId = saved.body.run.id;

    const patched = await request(buildApp())
      .patch(`/api/deep-research/runs/${runId}`)
      .set('Authorization', 'Bearer test-token')
      .send({
        status: 'completed',
        stepCursor: { activeStepId: null, completedStepIds: ['step-1'] },
      });
    expect(patched.status).toBe(200);
    expect(patched.body.run).toMatchObject({
      id: runId,
      topic: 'Fusion',
      status: 'completed',
      stepCursor: { activeStepId: null, completedStepIds: ['step-1'] },
    });

    const detail = await request(buildApp())
      .get(`/api/deep-research/runs/${runId}`)
      .set('Authorization', 'Bearer test-token');
    expect(detail.body.run.status).toBe('completed');
    expect(detail.body.run.stepCursor.completedStepIds).toEqual(['step-1']);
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
