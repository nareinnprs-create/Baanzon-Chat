const express = require('express');
const request = require('supertest');
const {
  createOfficeDocument,
  getOfficeDocument,
  updateOfficeDocument,
  recordOfficeExport,
} = require('~/models');

jest.mock('~/server/middleware', () => ({
  requireJwtAuth: (req, res, next) => {
    if (!req.headers.authorization) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    req.user = { id: '507f1f77bcf86cd7994390aa' };
    return next();
  },
}));

jest.mock('~/models', () => ({
  createOfficeDocument: jest.fn(),
  getOfficeDocument: jest.fn(),
  listOfficeDocuments: jest.fn(),
  updateOfficeDocument: jest.fn(),
  deleteOfficeDocument: jest.fn(),
  duplicateOfficeDocument: jest.fn(),
  recordOfficeExport: jest.fn(),
}));

jest.mock('~/server/services/billing/modelRouter', () => ({
  resolveModelChain: jest.fn(() => ['chain-model']),
}));

const { generateDocx } = require('@librechat/api');
const officeRouter = require('../office');

const buildApp = () => {
  const app = express();
  app.use(express.json({ limit: '20mb' }));
  app.use('/api/office', officeRouter);
  return app;
};

const auth = (req) => req.set('Authorization', 'Bearer test-token');

describe('office routes', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    createOfficeDocument.mockImplementation(async (input) => ({
      _id: 'doc-1',
      id: 'doc-1',
      user: input.user,
      kind: input.kind,
      title: input.title,
      content: input.content,
      exportCount: 0,
      lastExportedAt: null,
      lastExportFormat: null,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    }));
  });

  it('requires authentication', async () => {
    const response = await request(buildApp()).get('/api/office/documents');
    expect(response.status).toBe(401);
  });

  it('POST /documents/import imports a DOCX upload and stores it', async () => {
    const buffer = await generateDocx('Imported brief', {
      blocks: [
        { id: 'b1', type: 'heading', level: 1, text: 'Overview' },
        { id: 'b2', type: 'paragraph', text: 'Imported body' },
      ],
    });

    const response = await auth(
      request(buildApp())
        .post('/api/office/documents/import')
        .send({ filename: 'Imported brief.docx', data: buffer.toString('base64') }),
    );

    expect(response.body).toMatchObject({
      document: { id: 'doc-1', kind: 'doc', title: 'Imported brief' },
    });
    expect(response.status).toBe(201);
    expect(createOfficeDocument).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'doc',
        title: 'Imported brief',
        content: expect.objectContaining({
          blocks: expect.arrayContaining([
            expect.objectContaining({ type: 'paragraph', text: 'Imported body' }),
          ]),
        }),
      }),
    );
  });

  it('POST /documents/import rejects unsupported files with 400', async () => {
    const response = await auth(
      request(buildApp())
        .post('/api/office/documents/import')
        .send({ filename: 'notes.txt', data: 'aGVsbG8=' }),
    );

    expect(response.status).toBe(400);
    expect(response.body.code).toBe('UNSUPPORTED_OFFICE_FILE');
    expect(createOfficeDocument).not.toHaveBeenCalled();
  });

  it('GET /documents/:id/export?format=html returns print-ready HTML', async () => {
    getOfficeDocument.mockResolvedValue({
      _id: 'doc-1',
      id: 'doc-1',
      kind: 'doc',
      title: 'Project brief',
      content: { blocks: [{ id: 'b1', type: 'paragraph', text: 'Hello world' }] },
      exportCount: 0,
      lastExportedAt: null,
      lastExportFormat: null,
    });

    const response = await auth(
      request(buildApp()).get('/api/office/documents/doc-1/export?format=html'),
    );

    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toContain('text/html');
    expect(response.headers['x-office-export-format']).toBe('html');
    expect(response.headers['x-office-print-instructions']).toContain('Save as PDF');
    expect(response.text).toContain('window.print()');
    expect(response.text).toContain('Hello world');
    expect(recordOfficeExport).not.toHaveBeenCalled();
  });

  it('PATCH /documents/:id returns 409 for a stale baseUpdatedAt', async () => {
    getOfficeDocument.mockResolvedValue({
      _id: 'doc-1',
      id: 'doc-1',
      kind: 'doc',
      title: 'Current title',
      content: { blocks: [] },
      updatedAt: new Date('2026-01-02T00:00:00.000Z'),
    });

    const response = await auth(
      request(buildApp())
        .patch('/api/office/documents/doc-1')
        .send({
          title: 'Stale edit',
          content: { blocks: [] },
          baseUpdatedAt: '2026-01-01T00:00:00.000Z',
        }),
    );

    expect(response.status).toBe(409);
    expect(response.body.code).toBe('OFFICE_DOCUMENT_CONFLICT');
    expect(updateOfficeDocument).not.toHaveBeenCalled();
  });
});
