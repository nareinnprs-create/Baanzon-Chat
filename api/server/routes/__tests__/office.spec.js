const express = require('express');
const request = require('supertest');
const {
  createOfficeDocument,
  getOfficeDocument,
  updateOfficeDocument,
  addOfficeComment,
  updateOfficeComment,
  deleteOfficeComment,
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
  addOfficeComment: jest.fn(),
  updateOfficeComment: jest.fn(),
  deleteOfficeComment: jest.fn(),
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
    expect(recordOfficeExport).toHaveBeenCalledWith('507f1f77bcf86cd7994390aa', 'doc-1', 'html');
    expect(recordOfficeExport).toHaveBeenCalledWith('507f1f77bcf86cd7994390aa', 'doc-1', 'docx');
  });

  it('GET /documents/:id/export?format=pdf returns a binary application/pdf', async () => {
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

    const binaryParser = (res, callback) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => callback(null, Buffer.concat(chunks)));
    };

    const response = await auth(
      request(buildApp())
        .get('/api/office/documents/doc-1/export?format=pdf')
        .buffer(true)
        .parse(binaryParser),
    );

    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toBe('application/pdf');
    expect(response.headers['content-disposition']).toContain('Project brief.pdf');
    expect(response.headers['x-office-export-format']).toBe('pdf');
    expect(Buffer.isBuffer(response.body)).toBe(true);
    const pdf = response.body.toString('latin1');
    expect(pdf.startsWith('%PDF-')).toBe(true);
    expect(pdf).toContain('Hello world');
    expect(pdf).toContain('%%EOF');
    expect(recordOfficeExport).toHaveBeenCalledWith('507f1f77bcf86cd7994390aa', 'doc-1', 'pdf');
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

  it('PATCH /documents/:id returns 409 when the conditional update loses a race', async () => {
    const current = {
      _id: 'doc-1',
      id: 'doc-1',
      kind: 'doc',
      title: 'Current title',
      content: { blocks: [] },
      updatedAt: new Date('2026-01-02T00:00:00.000Z'),
    };
    getOfficeDocument
      .mockResolvedValueOnce(current)
      .mockResolvedValueOnce({ ...current, title: 'Other session title' });
    updateOfficeDocument.mockResolvedValueOnce(null);

    const response = await auth(
      request(buildApp())
        .patch('/api/office/documents/doc-1')
        .send({
          title: 'My edit',
          content: { blocks: [] },
          baseUpdatedAt: '2026-01-02T00:00:00.000Z',
        }),
    );

    expect(response.status).toBe(409);
    expect(response.body.code).toBe('OFFICE_DOCUMENT_CONFLICT');
    expect(response.body.document.title).toBe('Other session title');
    expect(updateOfficeDocument).toHaveBeenCalledWith(
      '507f1f77bcf86cd7994390aa',
      'doc-1',
      expect.objectContaining({ baseUpdatedAt: '2026-01-02T00:00:00.000Z' }),
    );
  });

  it('POST /documents/:id/comments adds a comment', async () => {
    addOfficeComment.mockResolvedValue({
      _id: 'doc-1',
      id: 'doc-1',
      kind: 'doc',
      title: 'Project brief',
      content: { blocks: [] },
      comments: [
        {
          id: 'comment-1',
          authorId: '507f1f77bcf86cd7994390aa',
          authorName: 'Ada',
          text: 'Looks good',
          createdAt: new Date('2026-01-03T00:00:00.000Z'),
        },
      ],
      updatedAt: new Date('2026-01-03T00:00:00.000Z'),
    });

    const response = await auth(
      request(buildApp()).post('/api/office/documents/doc-1/comments').send({ text: 'Looks good' }),
    );

    expect(response.status).toBe(201);
    expect(addOfficeComment).toHaveBeenCalledWith(
      '507f1f77bcf86cd7994390aa',
      'doc-1',
      expect.objectContaining({ authorId: '507f1f77bcf86cd7994390aa', text: 'Looks good' }),
    );
    expect(response.body.document.comments[0]).toMatchObject({
      id: 'comment-1',
      text: 'Looks good',
    });
  });

  it('POST /documents/:id/comments rejects empty text with 400', async () => {
    const response = await auth(
      request(buildApp()).post('/api/office/documents/doc-1/comments').send({ text: '   ' }),
    );

    expect(response.status).toBe(400);
    expect(addOfficeComment).not.toHaveBeenCalled();
  });

  it('PATCH and DELETE /documents/:id/comments/:commentId update and remove the comment', async () => {
    const baseDoc = {
      _id: 'doc-1',
      id: 'doc-1',
      kind: 'doc',
      title: 'Project brief',
      content: { blocks: [] },
      comments: [
        {
          id: 'comment-1',
          authorId: '507f1f77bcf86cd7994390aa',
          authorName: 'Ada',
          text: 'Updated text',
          createdAt: new Date('2026-01-03T00:00:00.000Z'),
        },
      ],
      updatedAt: new Date('2026-01-03T00:00:00.000Z'),
    };
    updateOfficeComment.mockResolvedValue(baseDoc);
    deleteOfficeComment.mockResolvedValue({ ...baseDoc, comments: [] });

    const patched = await auth(
      request(buildApp())
        .patch('/api/office/documents/doc-1/comments/comment-1')
        .send({ text: 'Updated text' }),
    );
    expect(patched.status).toBe(200);
    expect(updateOfficeComment).toHaveBeenCalledWith(
      '507f1f77bcf86cd7994390aa',
      'doc-1',
      'comment-1',
      { authorId: '507f1f77bcf86cd7994390aa', text: 'Updated text' },
    );
    expect(patched.body.document.comments[0]).toMatchObject({
      id: 'comment-1',
      text: 'Updated text',
    });

    const empty = await auth(
      request(buildApp())
        .patch('/api/office/documents/doc-1/comments/comment-1')
        .send({ text: '   ' }),
    );
    expect(empty.status).toBe(400);

    const removed = await auth(
      request(buildApp()).delete('/api/office/documents/doc-1/comments/comment-1'),
    );
    expect(removed.status).toBe(200);
    expect(deleteOfficeComment).toHaveBeenCalledWith(
      '507f1f77bcf86cd7994390aa',
      'doc-1',
      'comment-1',
      '507f1f77bcf86cd7994390aa',
    );
    expect(removed.body.document.comments).toEqual([]);

    updateOfficeComment.mockResolvedValueOnce(null);
    const missing = await auth(
      request(buildApp())
        .patch('/api/office/documents/doc-1/comments/missing')
        .send({ text: 'Updated text' }),
    );
    expect(missing.status).toBe(404);
  });
});
