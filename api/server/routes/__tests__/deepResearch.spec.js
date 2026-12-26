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

const deepResearchRouter = require('../deepResearch');

const buildApp = () => {
  const app = express();
  app.use(express.json());
  app.use('/api/deep-research', deepResearchRouter);
  return app;
};

const reportBody = {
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

describe('deep research routes', () => {
  it('POST /report/export returns Markdown with attachment headers', async () => {
    const response = await request(buildApp())
      .post('/api/deep-research/report/export')
      .set('Authorization', 'Bearer test-token')
      .send({ format: 'markdown', report: reportBody });

    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toContain('text/markdown');
    expect(response.headers['content-disposition']).toContain('research-report.md');
    expect(response.headers['x-research-citation-issues']).toBe('0');
    expect(response.text).toContain('# Fusion outlook');
    expect(response.text).toContain('## Demand');
    expect(response.text).toContain('[1] EV report — https://ev.test');
  });

  it('POST /report/export returns JSON and flags citation issues', async () => {
    const response = await request(buildApp())
      .post('/api/deep-research/report/export')
      .set('Authorization', 'Bearer test-token')
      .send({
        format: 'json',
        report: {
          ...reportBody,
          citations: [{ id: 'citation-1', title: 'EV report', url: 'javascript:alert(1)' }],
        },
      });

    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toContain('application/json');
    expect(response.headers['x-research-citation-issues']).toBe('1');
    expect(JSON.parse(response.text).title).toBe('Fusion outlook');
  });

  it('POST /report/export blocks strict exports with 422 when citations have issues', async () => {
    const response = await request(buildApp())
      .post('/api/deep-research/report/export')
      .set('Authorization', 'Bearer test-token')
      .send({
        format: 'markdown',
        strict: true,
        report: {
          ...reportBody,
          citations: [{ id: 'citation-1', title: 'EV report', url: 'javascript:alert(1)' }],
        },
      });

    expect(response.status).toBe(422);
    expect(response.headers['x-research-citation-issues']).toBe('1');
    expect(response.body.code).toBe('CITATION_VALIDATION_FAILED');
    expect(response.body.issues).toHaveLength(1);
  });

  it('POST /report/export rejects invalid payloads with 400', async () => {
    const response = await request(buildApp())
      .post('/api/deep-research/report/export')
      .set('Authorization', 'Bearer test-token')
      .send({ format: 'pdf' });

    expect(response.status).toBe(400);
  });
});
