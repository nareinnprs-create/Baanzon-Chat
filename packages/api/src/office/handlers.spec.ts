import JSZip from 'jszip';
import type { Response } from 'express';
import type {
  OfficeAssistRunner,
  OfficeDocumentDataSource,
  OfficeDocumentRecord,
  OfficeExportFormat,
} from './types';
import type { ServerRequest } from '~/types';
import { OFFICE_PRINT_INSTRUCTIONS } from './html';
import { createOfficeHandlers } from './handlers';
import { generateDocx } from './docx';

function mockReq(overrides: Partial<ServerRequest> = {}): ServerRequest {
  return {
    user: { id: 'user-1' },
    params: {},
    query: {},
    body: {},
    ...overrides,
  } as Partial<ServerRequest> as ServerRequest;
}

interface MockRes {
  statusCode: number;
  body: unknown;
  headers: Record<string, string | number>;
  buffer: Buffer | null;
  status: jest.Mock;
  json: jest.Mock;
  send: jest.Mock;
  setHeader: jest.Mock;
}

function mockRes(): Response & MockRes {
  const res = {
    statusCode: 200,
    body: undefined as unknown,
    headers: {} as Record<string, string | number>,
    buffer: null as Buffer | null,
  } as Response & MockRes;
  res.status = jest.fn((code: number) => {
    res.statusCode = code;
    return res;
  });
  res.json = jest.fn((data: unknown) => {
    res.body = data;
    return res;
  });
  res.send = jest.fn((data: Buffer) => {
    res.buffer = data;
    return res;
  });
  res.setHeader = jest.fn((name: string, value: string | number) => {
    res.headers[name.toLowerCase()] = value;
    return res;
  });
  return res;
}

function createFakeRepo() {
  const docs = new Map<string, OfficeDocumentRecord>();
  let sequence = 0;
  const now = () => new Date('2026-01-01T00:00:00.000Z');

  const repo: OfficeDocumentDataSource = {
    createOfficeDocument: jest.fn(async (input) => {
      sequence += 1;
      const id = `doc-${sequence}`;
      const record: OfficeDocumentRecord = {
        id,
        _id: id,
        user: input.user,
        kind: input.kind,
        title: input.title,
        content: input.content,
        exportCount: 0,
        lastExportedAt: null,
        lastExportFormat: null,
        createdAt: now(),
        updatedAt: now(),
      };
      docs.set(id, record);
      return record;
    }),
    getOfficeDocument: jest.fn(async (_userId, documentId) => docs.get(documentId) ?? null),
    listOfficeDocuments: jest.fn(async (_userId, options) =>
      Array.from(docs.values()).filter((doc) => !options?.kind || doc.kind === options.kind),
    ),
    updateOfficeDocument: jest.fn(async (_userId, documentId, patch) => {
      const existing = docs.get(documentId);
      if (!existing) {
        return null;
      }
      if (patch.baseUpdatedAt) {
        const expected = new Date(patch.baseUpdatedAt).getTime();
        const current = new Date(String(existing.updatedAt)).getTime();
        if (Number.isNaN(expected) || expected !== current) {
          return null;
        }
      }
      const updated = {
        ...existing,
        ...(patch.title !== undefined ? { title: patch.title } : {}),
        ...(patch.content !== undefined ? { content: patch.content } : {}),
        updatedAt: new Date('2026-01-02T00:00:00.000Z'),
      };
      docs.set(documentId, updated);
      return updated;
    }),
    addOfficeComment: jest.fn(async (_userId, documentId, input) => {
      const existing = docs.get(documentId);
      if (!existing) {
        return null;
      }
      const text = input.text.trim();
      if (!text) {
        return null;
      }
      const comments = existing.comments ?? [];
      const updated = {
        ...existing,
        comments: [
          ...comments,
          {
            id: `comment-${comments.length + 1}`,
            authorId: input.authorId,
            authorName: input.authorName ?? '',
            text,
            createdAt: new Date('2026-01-03T00:00:00.000Z'),
          },
        ],
      };
      docs.set(documentId, updated);
      return updated;
    }),
    updateOfficeComment: jest.fn(async (_userId, documentId, commentId, input) => {
      const existing = docs.get(documentId);
      if (!existing) {
        return null;
      }
      const text = input.text.trim();
      if (!text) {
        return null;
      }
      const comments = existing.comments ?? [];
      const index = comments.findIndex(
        (comment) => comment.id === commentId && comment.authorId === input.authorId,
      );
      if (index < 0) {
        return null;
      }
      const updatedComments = [...comments];
      updatedComments[index] = { ...updatedComments[index], text };
      const updated = { ...existing, comments: updatedComments };
      docs.set(documentId, updated);
      return updated;
    }),
    deleteOfficeComment: jest.fn(async (_userId, documentId, commentId, authorId) => {
      const existing = docs.get(documentId);
      if (!existing) {
        return null;
      }
      const comments = existing.comments ?? [];
      const index = comments.findIndex(
        (comment) => comment.id === commentId && comment.authorId === authorId,
      );
      if (index < 0) {
        return null;
      }
      const updated = {
        ...existing,
        comments: comments.filter((_, commentIndex) => commentIndex !== index),
      };
      docs.set(documentId, updated);
      return updated;
    }),
    deleteOfficeDocument: jest.fn(async (_userId, documentId) => docs.delete(documentId)),
    duplicateOfficeDocument: jest.fn(async (_userId, documentId, title) => {
      const existing = docs.get(documentId);
      if (!existing) {
        return null;
      }
      sequence += 1;
      const id = `doc-${sequence}`;
      const copy: OfficeDocumentRecord = {
        ...existing,
        id,
        _id: id,
        title: title ?? `${existing.title} (Copy)`,
        content: JSON.parse(JSON.stringify(existing.content ?? {})),
        exportCount: 0,
        lastExportedAt: null,
        lastExportFormat: null,
      };
      docs.set(id, copy);
      return copy;
    }),
    recordOfficeExport: jest.fn(async (_userId, documentId, format: OfficeExportFormat) => {
      const existing = docs.get(documentId);
      if (!existing) {
        return null;
      }
      const updated = {
        ...existing,
        lastExportedAt: now(),
        lastExportFormat: format,
        exportCount: (existing.exportCount ?? 0) + 1,
      };
      docs.set(documentId, updated);
      return updated;
    }),
  };

  return { repo, docs };
}

function createHandlers(assist?: OfficeAssistRunner) {
  const { repo, docs } = createFakeRepo();
  const handlers = createOfficeHandlers({ ...repo, ...(assist ? { assist } : {}) });
  return { handlers, repo, docs };
}

const sampleDoc = {
  kind: 'doc' as const,
  title: 'Project brief',
  content: {
    blocks: [
      { id: 'b1', type: 'heading', level: 1, text: 'Project brief' },
      { id: 'b2', type: 'paragraph', text: 'Hello world' },
    ],
  },
};

describe('office handlers', () => {
  describe('CRUD', () => {
    it('rejects unauthenticated requests', async () => {
      const { handlers } = createHandlers();
      const res = mockRes();
      await handlers.listDocuments(mockReq({ user: undefined }), res);
      expect(res.statusCode).toBe(401);
    });

    it('creates, lists, reads, updates, duplicates and deletes a document', async () => {
      const { handlers, repo } = createHandlers();

      const createRes = mockRes();
      await handlers.createDocument(mockReq({ body: sampleDoc }), createRes);
      expect(createRes.statusCode).toBe(201);
      const created = (createRes.body as { document: { id: string; kind: string } }).document;
      expect(created.id).toBe('doc-1');
      expect(created.kind).toBe('doc');
      expect(repo.createOfficeDocument).toHaveBeenCalledWith({
        user: 'user-1',
        kind: 'doc',
        title: 'Project brief',
        content: expect.objectContaining({ blocks: expect.any(Array) }),
      });

      const listRes = mockRes();
      await handlers.listDocuments(mockReq({ query: { kind: 'doc' } }), listRes);
      expect(listRes.statusCode).toBe(200);
      const listed = (listRes.body as { documents: Array<{ itemCount: number }> }).documents;
      expect(listed).toHaveLength(1);
      expect(listed[0].itemCount).toBe(2);

      const getRes = mockRes();
      await handlers.getDocument(mockReq({ params: { documentId: 'doc-1' } }), getRes);
      expect(getRes.statusCode).toBe(200);
      expect((getRes.body as { document: { title: string } }).document.title).toBe('Project brief');

      const patchRes = mockRes();
      await handlers.updateDocument(
        mockReq({
          params: { documentId: 'doc-1' },
          body: {
            title: 'Renamed',
            content: { blocks: [{ id: 'b1', type: 'paragraph', text: 'Updated' }] },
          },
        }),
        patchRes,
      );
      expect(patchRes.statusCode).toBe(200);
      expect((patchRes.body as { document: { title: string } }).document.title).toBe('Renamed');

      const duplicateRes = mockRes();
      await handlers.duplicateDocument(
        mockReq({ params: { documentId: 'doc-1' }, body: {} }),
        duplicateRes,
      );
      expect(duplicateRes.statusCode).toBe(201);
      expect((duplicateRes.body as { document: { title: string } }).document.title).toBe(
        'Renamed (Copy)',
      );

      const deleteRes = mockRes();
      await handlers.deleteDocument(mockReq({ params: { documentId: 'doc-1' } }), deleteRes);
      expect(deleteRes.statusCode).toBe(200);
      expect(deleteRes.body).toEqual({ deleted: true });

      const missingRes = mockRes();
      await handlers.getDocument(mockReq({ params: { documentId: 'doc-1' } }), missingRes);
      expect(missingRes.statusCode).toBe(404);

      const missingDelete = mockRes();
      await handlers.deleteDocument(mockReq({ params: { documentId: 'doc-1' } }), missingDelete);
      expect(missingDelete.statusCode).toBe(404);
    });

    it('validates create and update payloads', async () => {
      const { handlers } = createHandlers();

      const badKind = mockRes();
      await handlers.createDocument(mockReq({ body: { kind: 'pdf' } }), badKind);
      expect(badKind.statusCode).toBe(400);

      const badContent = mockRes();
      await handlers.createDocument(
        mockReq({ body: { kind: 'doc', content: { blocks: 'nope' } } }),
        badContent,
      );
      expect(badContent.statusCode).toBe(400);

      const badTitle = mockRes();
      await handlers.createDocument(
        mockReq({ body: { kind: 'doc', title: 'x'.repeat(201) } }),
        badTitle,
      );
      expect(badTitle.statusCode).toBe(400);

      const createRes = mockRes();
      await handlers.createDocument(mockReq({ body: sampleDoc }), createRes);

      const emptyPatch = mockRes();
      await handlers.updateDocument(
        mockReq({ params: { documentId: 'doc-1' }, body: {} }),
        emptyPatch,
      );
      expect(emptyPatch.statusCode).toBe(400);

      const invalidSlidesContent = mockRes();
      await handlers.createDocument(
        mockReq({ body: { kind: 'slides', content: { slides: [{ bullets: 'not-array' }] } } }),
        invalidSlidesContent,
      );
      expect(invalidSlidesContent.statusCode).toBe(400);
    });

    it('defaults missing titles and content per kind', async () => {
      const { handlers } = createHandlers();
      const res = mockRes();
      await handlers.createDocument(mockReq({ body: { kind: 'sheet' } }), res);
      expect(res.statusCode).toBe(201);
      const doc = (
        res.body as {
          document: { title: string; content: { columns: unknown[]; rows: unknown[] } };
        }
      ).document;
      expect(doc.title).toBe('Untitled spreadsheet');
      expect(doc.content.columns.length).toBeGreaterThan(0);
      expect(doc.content.rows.length).toBeGreaterThan(0);
    });
  });

  describe('export', () => {
    it('exports a doc as DOCX with download headers and records metadata', async () => {
      const { handlers, repo } = createHandlers();
      await handlers.createDocument(mockReq({ body: sampleDoc }), mockRes());

      const res = mockRes();
      await handlers.exportDocument(
        mockReq({ params: { documentId: 'doc-1' }, query: { format: 'docx' } }),
        res,
      );
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toBe(
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      );
      expect(res.headers['content-disposition']).toContain(
        'attachment; filename="Project brief.docx"',
      );
      expect(res.headers['x-office-export-format']).toBe('docx');
      expect(repo.recordOfficeExport).toHaveBeenCalledWith('user-1', 'doc-1', 'docx');
      expect(res.buffer).toBeInstanceOf(Buffer);
      const zip = await JSZip.loadAsync(res.buffer as Buffer);
      expect(zip.file('word/document.xml')).not.toBeNull();
      const documentXml = await zip.file('word/document.xml')!.async('string');
      expect(documentXml).toContain('Hello world');
    });

    it('exports slides as PPTX and sheets as XLSX', async () => {
      const { handlers } = createHandlers();
      await handlers.createDocument(
        mockReq({
          body: {
            kind: 'slides',
            title: 'Deck',
            content: {
              slides: [
                { id: 's1', layout: 'title', title: 'Hello', bullets: ['World'], notes: '' },
              ],
            },
          },
        }),
        mockRes(),
      );
      await handlers.createDocument(
        mockReq({
          body: {
            kind: 'sheet',
            title: 'Budget',
            content: {
              columns: [
                { id: 'c1', label: 'Item' },
                { id: 'c2', label: 'Cost' },
              ],
              rows: [
                { id: 'r1', cells: { c1: 'Hosting', c2: '10' } },
                { id: 'r2', cells: { c1: 'Total', c2: '=SUM(B1:B1)' } },
              ],
            },
          },
        }),
        mockRes(),
      );

      const pptxRes = mockRes();
      await handlers.exportDocument(mockReq({ params: { documentId: 'doc-1' } }), pptxRes);
      expect(pptxRes.statusCode).toBe(200);
      expect(pptxRes.headers['content-type']).toBe(
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      );
      expect(pptxRes.headers['content-disposition']).toContain('.pptx');
      const pptxZip = await JSZip.loadAsync(pptxRes.buffer as Buffer);
      expect(pptxZip.file('ppt/slides/slide1.xml')).not.toBeNull();

      const xlsxRes = mockRes();
      await handlers.exportDocument(mockReq({ params: { documentId: 'doc-2' } }), xlsxRes);
      expect(xlsxRes.statusCode).toBe(200);
      expect(xlsxRes.headers['content-type']).toBe(
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      expect(xlsxRes.headers['content-disposition']).toContain('.xlsx');
      const xlsxZip = await JSZip.loadAsync(xlsxRes.buffer as Buffer);
      expect(xlsxZip.file('xl/worksheets/sheet1.xml')).not.toBeNull();
    });

    it('rejects mismatched formats and missing documents', async () => {
      const { handlers } = createHandlers();
      await handlers.createDocument(mockReq({ body: sampleDoc }), mockRes());

      const mismatch = mockRes();
      await handlers.exportDocument(
        mockReq({ params: { documentId: 'doc-1' }, query: { format: 'pptx' } }),
        mismatch,
      );
      expect(mismatch.statusCode).toBe(400);

      const missing = mockRes();
      await handlers.exportDocument(mockReq({ params: { documentId: 'nope' } }), missing);
      expect(missing.statusCode).toBe(404);
    });
  });

  describe('print-ready HTML / PDF export', () => {
    it('returns printable HTML for a doc with instructions and records the printable format', async () => {
      const { handlers, repo } = createHandlers();
      await handlers.createDocument(mockReq({ body: sampleDoc }), mockRes());

      const res = mockRes();
      await handlers.exportDocument(
        mockReq({ params: { documentId: 'doc-1' }, query: { format: 'html' } }),
        res,
      );

      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toBe('text/html; charset=utf-8');
      expect(res.headers['content-disposition']).toContain('inline; filename="Project brief.html"');
      expect(res.headers['x-office-export-format']).toBe('html');
      expect(res.headers['x-office-print-instructions']).toBe(OFFICE_PRINT_INSTRUCTIONS);
      const html = res.buffer as unknown as string;
      expect(html).toContain('<!doctype html>');
      expect(html).toContain('window.print()');
      expect(html).toContain('Hello world');
      expect(html).toContain('Project brief');
      expect(repo.recordOfficeExport).toHaveBeenCalledWith('user-1', 'doc-1', 'html');
    });

    it('exports a binary PDF for docs, slides and sheets while HTML stays printable', async () => {
      const { handlers, repo } = createHandlers();
      await handlers.createDocument(mockReq({ body: sampleDoc }), mockRes());
      await handlers.createDocument(
        mockReq({
          body: {
            kind: 'slides',
            title: 'Deck',
            content: {
              slides: [{ id: 's1', layout: 'title', title: 'Hello <Slide>', bullets: [] }],
            },
          },
        }),
        mockRes(),
      );
      await handlers.createDocument(
        mockReq({
          body: {
            kind: 'sheet',
            title: 'Budget',
            content: {
              columns: [{ id: 'c1', label: 'Cost' }],
              rows: [{ id: 'r1', cells: { c1: '=1+2' } }],
            },
          },
        }),
        mockRes(),
      );

      const docPdf = mockRes();
      await handlers.exportDocument(
        mockReq({ params: { documentId: 'doc-1' }, query: { format: 'pdf' } }),
        docPdf,
      );
      expect(docPdf.statusCode).toBe(200);
      expect(docPdf.headers['content-type']).toBe('application/pdf');
      expect(docPdf.headers['content-disposition']).toContain(
        'attachment; filename="Project brief.pdf"',
      );
      expect(docPdf.headers['x-office-export-format']).toBe('pdf');
      const docBuffer = docPdf.buffer as Buffer;
      expect(docBuffer.subarray(0, 5).toString('latin1')).toBe('%PDF-');
      expect(docBuffer.toString('latin1')).toContain('Hello world');

      const slidesRes = mockRes();
      await handlers.exportDocument(
        mockReq({ params: { documentId: 'doc-2' }, query: { format: 'pdf' } }),
        slidesRes,
      );
      expect(slidesRes.statusCode).toBe(200);
      expect(slidesRes.headers['content-type']).toBe('application/pdf');
      expect((slidesRes.buffer as Buffer).toString('latin1')).toContain('Hello <Slide>');

      const sheetRes = mockRes();
      await handlers.exportDocument(
        mockReq({ params: { documentId: 'doc-3' }, query: { format: 'html' } }),
        sheetRes,
      );
      expect(sheetRes.statusCode).toBe(200);
      expect(sheetRes.buffer as unknown as string).toContain('<td>3</td>');

      const sheetPdf = mockRes();
      await handlers.exportDocument(
        mockReq({ params: { documentId: 'doc-3' }, query: { format: 'pdf' } }),
        sheetPdf,
      );
      expect(sheetPdf.statusCode).toBe(200);
      expect(sheetPdf.headers['content-type']).toBe('application/pdf');
      expect((sheetPdf.buffer as Buffer).toString('latin1')).toContain('Cost');
      expect(repo.recordOfficeExport).toHaveBeenCalledWith('user-1', 'doc-1', 'pdf');
      expect(repo.recordOfficeExport).not.toHaveBeenCalledWith('user-1', 'doc-1', 'docx');
    });

    it('returns 413 when a PDF export exceeds the page limit', async () => {
      const { handlers, repo } = createHandlers();
      await handlers.createDocument(mockReq({ body: sampleDoc }), mockRes());
      const current = await repo.getOfficeDocument('user-1', 'doc-1');
      const huge = {
        blocks: Array.from({ length: 120 }, (_, index) => ({
          id: `b${index}`,
          type: 'paragraph',
          text: `${index}: ${'long line of text '.repeat(700)}`,
        })),
      };
      await handlers.updateDocument(
        mockReq({ params: { documentId: 'doc-1' }, body: { content: huge } }),
        mockRes(),
      );
      expect(current).not.toBeNull();
      const res = mockRes();
      await handlers.exportDocument(
        mockReq({ params: { documentId: 'doc-1' }, query: { format: 'pdf' } }),
        res,
      );
      expect(res.statusCode).toBe(413);
      expect(res.body).toMatchObject({ code: 'OFFICE_PDF_TOO_LARGE' });
    });
  });

  describe('import', () => {
    it('imports a DOCX upload into a new document', async () => {
      const { handlers, repo } = createHandlers();
      const buffer = await generateDocx('Imported brief', {
        blocks: [
          { id: 'b1', type: 'heading', level: 1, text: 'Overview' },
          { id: 'b2', type: 'paragraph', text: 'Imported paragraph' },
        ],
      });

      const res = mockRes();
      await handlers.importDocument(
        mockReq({
          body: { filename: 'Imported brief.docx', data: buffer.toString('base64') },
        }),
        res,
      );

      expect(res.statusCode).toBe(201);
      expect(repo.createOfficeDocument).toHaveBeenCalledWith(
        expect.objectContaining({
          user: 'user-1',
          kind: 'doc',
          title: 'Imported brief',
          content: expect.objectContaining({
            blocks: expect.arrayContaining([
              expect.objectContaining({ type: 'paragraph', text: 'Imported paragraph' }),
            ]),
          }),
        }),
      );
      const document = (res.body as { document: { id: string; kind: string } }).document;
      expect(document).toMatchObject({ id: 'doc-1', kind: 'doc' });
    });

    it('rejects invalid import payloads, unsupported types and unauthenticated calls', async () => {
      const { handlers, repo } = createHandlers();

      const invalid = mockRes();
      await handlers.importDocument(mockReq({ body: {} }), invalid);
      expect(invalid.statusCode).toBe(400);

      const unsupported = mockRes();
      await handlers.importDocument(
        mockReq({ body: { filename: 'notes.txt', data: 'aGVsbG8=' } }),
        unsupported,
      );
      expect(unsupported.statusCode).toBe(400);
      expect((unsupported.body as { code: string }).code).toBe('UNSUPPORTED_OFFICE_FILE');

      const unauth = mockRes();
      await handlers.importDocument(
        mockReq({ user: undefined, body: { filename: 'a.docx', data: 'aGVsbG8=' } }),
        unauth,
      );
      expect(unauth.statusCode).toBe(401);
      expect(repo.createOfficeDocument).not.toHaveBeenCalled();
    });
  });

  describe('conflict handling', () => {
    it('rejects a stale update with 409 and accepts a matching baseUpdatedAt', async () => {
      const { handlers, repo } = createHandlers();
      await handlers.createDocument(mockReq({ body: sampleDoc }), mockRes());

      const stale = mockRes();
      await handlers.updateDocument(
        mockReq({
          params: { documentId: 'doc-1' },
          body: {
            title: 'Stale edit',
            content: { blocks: [{ id: 'b1', type: 'paragraph', text: 'Stale' }] },
            baseUpdatedAt: '2025-12-31T00:00:00.000Z',
          },
        }),
        stale,
      );
      expect(stale.statusCode).toBe(409);
      expect(stale.body).toMatchObject({
        code: 'OFFICE_DOCUMENT_CONFLICT',
        document: expect.objectContaining({ title: 'Project brief' }),
      });
      expect(repo.updateOfficeDocument).not.toHaveBeenCalled();

      const current = mockRes();
      await handlers.updateDocument(
        mockReq({
          params: { documentId: 'doc-1' },
          body: {
            title: 'Fresh edit',
            content: { blocks: [{ id: 'b1', type: 'paragraph', text: 'Fresh' }] },
            baseUpdatedAt: '2026-01-01T00:00:00.000Z',
          },
        }),
        current,
      );
      expect(current.statusCode).toBe(200);
      expect((current.body as { document: { title: string } }).document.title).toBe('Fresh edit');

      const legacy = mockRes();
      await handlers.updateDocument(
        mockReq({
          params: { documentId: 'doc-1' },
          body: { content: { blocks: [{ id: 'b1', type: 'paragraph', text: 'Legacy' }] } },
        }),
        legacy,
      );
      expect(legacy.statusCode).toBe(200);
    });

    it('returns 409 when the atomic conditional update loses a race', async () => {
      const { handlers, repo, docs } = createHandlers();
      await handlers.createDocument(mockReq({ body: sampleDoc }), mockRes());

      jest.mocked(repo.updateOfficeDocument).mockImplementationOnce(async () => {
        const current = docs.get('doc-1')!;
        docs.set('doc-1', {
          ...current,
          title: 'Other session edit',
          updatedAt: new Date('2026-01-02T00:00:00.000Z'),
        });
        return null;
      });

      const res = mockRes();
      await handlers.updateDocument(
        mockReq({
          params: { documentId: 'doc-1' },
          body: {
            title: 'My edit',
            content: { blocks: [] },
            baseUpdatedAt: '2026-01-01T00:00:00.000Z',
          },
        }),
        res,
      );

      expect(res.statusCode).toBe(409);
      expect(res.body).toMatchObject({
        code: 'OFFICE_DOCUMENT_CONFLICT',
        document: expect.objectContaining({ title: 'Other session edit' }),
      });
      expect(repo.updateOfficeDocument).toHaveBeenCalledWith(
        'user-1',
        'doc-1',
        expect.objectContaining({ baseUpdatedAt: '2026-01-01T00:00:00.000Z' }),
      );
    });
  });

  describe('comments', () => {
    it('adds a comment and serializes it on the document', async () => {
      const { handlers, repo } = createHandlers();
      await handlers.createDocument(mockReq({ body: sampleDoc }), mockRes());

      const res = mockRes();
      await handlers.addComment(
        mockReq({
          user: { id: 'user-1', name: 'Ada Lovelace' } as never,
          params: { documentId: 'doc-1' },
          body: { text: '  Looks good  ' },
        }),
        res,
      );

      expect(res.statusCode).toBe(201);
      expect(repo.addOfficeComment).toHaveBeenCalledWith('user-1', 'doc-1', {
        authorId: 'user-1',
        authorName: 'Ada Lovelace',
        text: 'Looks good',
      });
      expect(res.body).toMatchObject({
        document: {
          id: 'doc-1',
          comments: [
            expect.objectContaining({
              authorId: 'user-1',
              authorName: 'Ada Lovelace',
              text: 'Looks good',
              createdAt: '2026-01-03T00:00:00.000Z',
            }),
          ],
        },
      });
    });

    it('rejects empty comments and missing documents', async () => {
      const { handlers } = createHandlers();
      await handlers.createDocument(mockReq({ body: sampleDoc }), mockRes());

      const empty = mockRes();
      await handlers.addComment(
        mockReq({ params: { documentId: 'doc-1' }, body: { text: '   ' } }),
        empty,
      );
      expect(empty.statusCode).toBe(400);

      const missing = mockRes();
      await handlers.addComment(
        mockReq({ params: { documentId: 'missing' }, body: { text: 'Hello' } }),
        missing,
      );
      expect(missing.statusCode).toBe(404);

      const unauth = mockRes();
      await handlers.addComment(
        mockReq({ user: undefined, params: { documentId: 'doc-1' }, body: { text: 'Hello' } }),
        unauth,
      );
      expect(unauth.statusCode).toBe(401);
    });

    it('updates and deletes a comment scoped to its author', async () => {
      const { handlers, repo } = createHandlers();
      await handlers.createDocument(mockReq({ body: sampleDoc }), mockRes());
      await handlers.addComment(
        mockReq({ params: { documentId: 'doc-1' }, body: { text: 'Original' } }),
        mockRes(),
      );
      const commentId = 'comment-1';

      const updated = mockRes();
      await handlers.updateComment(
        mockReq({
          params: { documentId: 'doc-1', commentId },
          body: { text: '  Edited  ' },
        }),
        updated,
      );
      expect(updated.statusCode).toBe(200);
      expect(repo.updateOfficeComment).toHaveBeenCalledWith('user-1', 'doc-1', commentId, {
        authorId: 'user-1',
        text: 'Edited',
      });
      expect(updated.body).toMatchObject({
        document: { comments: [expect.objectContaining({ id: commentId, text: 'Edited' })] },
      });

      const empty = mockRes();
      await handlers.updateComment(
        mockReq({ params: { documentId: 'doc-1', commentId }, body: { text: '   ' } }),
        empty,
      );
      expect(empty.statusCode).toBe(400);

      const missing = mockRes();
      await handlers.updateComment(
        mockReq({ params: { documentId: 'doc-1', commentId: 'nope' }, body: { text: 'Edit' } }),
        missing,
      );
      expect(missing.statusCode).toBe(404);

      const otherUser = mockRes();
      await handlers.updateComment(
        mockReq({
          user: { id: 'user-2' } as never,
          params: { documentId: 'doc-1', commentId },
          body: { text: 'Hijack' },
        }),
        otherUser,
      );
      expect(otherUser.statusCode).toBe(404);

      const deleted = mockRes();
      await handlers.deleteComment(
        mockReq({ params: { documentId: 'doc-1', commentId } }),
        deleted,
      );
      expect(deleted.statusCode).toBe(200);
      expect(repo.deleteOfficeComment).toHaveBeenCalledWith('user-1', 'doc-1', commentId, 'user-1');
      expect(deleted.body).toMatchObject({ document: { comments: [] } });

      const missingDelete = mockRes();
      await handlers.deleteComment(
        mockReq({ params: { documentId: 'doc-1', commentId } }),
        missingDelete,
      );
      expect(missingDelete.statusCode).toBe(404);

      const unauth = mockRes();
      await handlers.deleteComment(
        mockReq({ user: undefined, params: { documentId: 'doc-1', commentId } }),
        unauth,
      );
      expect(unauth.statusCode).toBe(401);
    });
  });

  describe('assist', () => {
    it('runs the injected assist runner and validates its input', async () => {
      const assist = jest.fn(async () => ({
        kind: 'doc' as const,
        action: 'generate' as const,
        content: { blocks: [{ id: 'block-1', type: 'paragraph', text: 'Generated' }] },
        source: 'model' as const,
        fallback: false,
        explanation: 'ok',
      }));
      const { handlers } = createHandlers(assist);

      const res = mockRes();
      await handlers.assist(
        mockReq({ body: { kind: 'doc', action: 'generate', prompt: 'Write a brief' } }),
        res,
      );
      expect(res.statusCode).toBe(200);
      expect(assist).toHaveBeenCalledWith({
        kind: 'doc',
        action: 'generate',
        prompt: 'Write a brief',
      });
      expect((res.body as { source: string }).source).toBe('model');

      const missingContent = mockRes();
      await handlers.assist(
        mockReq({ body: { kind: 'doc', action: 'rewrite', prompt: 'Shorten' } }),
        missingContent,
      );
      expect(missingContent.statusCode).toBe(400);

      const badPrompt = mockRes();
      await handlers.assist(
        mockReq({ body: { kind: 'doc', action: 'generate', prompt: '   ' } }),
        badPrompt,
      );
      expect(badPrompt.statusCode).toBe(400);

      const rewrite = mockRes();
      await handlers.assist(
        mockReq({
          body: {
            kind: 'doc',
            action: 'rewrite',
            prompt: 'Shorten',
            content: { blocks: [{ id: 'b1', type: 'paragraph', text: 'A long sentence. More.' }] },
          },
        }),
        rewrite,
      );
      expect(rewrite.statusCode).toBe(200);
      expect(assist).toHaveBeenLastCalledWith(
        expect.objectContaining({
          action: 'rewrite',
          content: { blocks: [expect.objectContaining({ text: 'A long sentence. More.' })] },
        }),
      );
    });

    it('falls back to deterministic content without an LLM', async () => {
      const { handlers } = createHandlers();
      const res = mockRes();
      await handlers.assist(
        mockReq({
          body: { kind: 'slides', action: 'generate', prompt: 'Launch plan\n- Alpha\n- Beta' },
        }),
        res,
      );
      expect(res.statusCode).toBe(200);
      const body = res.body as {
        source: string;
        fallback: boolean;
        content: { slides: Array<{ title: string; bullets: string[] }> };
      };
      expect(body.source).toBe('deterministic');
      expect(body.fallback).toBe(true);
      expect(body.content.slides[0].title).toBe('Launch plan');
      expect(body.content.slides[1].bullets).toContain('Alpha');
    });
  });
});
