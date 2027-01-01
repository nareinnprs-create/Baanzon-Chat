import { z } from 'zod';
import { logger } from '@librechat/data-schemas';
import type { Response } from 'express';
import type {
  OfficeAssistAction,
  OfficeDocumentKind,
  OfficeHandlers,
  OfficeHandlersDeps,
} from './types';
import type { ServerRequest } from '~/types';
import {
  isOfficeDocumentKind,
  isOfficeExportFormat,
  normalizeContentForKind,
  normalizeDocContent,
  normalizeSheetContent,
  normalizeSlidesContent,
  serializeOfficeDocument,
  summarizeOfficeDocument,
  validateCreateDocumentInput,
  validateUpdateDocumentInput,
} from './validation';
import { OfficeImportError, importOfficeFile, OFFICE_IMPORT_MAX_BYTES } from './import';
import { OFFICE_EXPORT_FORMAT_BY_KIND, OFFICE_MIME_TYPES } from './types';
import { OFFICE_PRINT_INSTRUCTIONS, renderOfficeHtml } from './html';
import { generatePdf, OfficePdfLimitError } from './pdf';
import { createOfficeAssist } from './ai';
import { generateDocx } from './docx';
import { generatePptx } from './pptx';
import { generateXlsx } from './xlsx';

const assistSchema = z.object({
  kind: z.enum(['doc', 'slides', 'sheet']),
  action: z.enum(['generate', 'rewrite']),
  prompt: z.string().trim().min(1).max(2000),
  content: z.unknown().optional(),
});

const MAX_IMPORT_BASE64_LENGTH = Math.ceil((OFFICE_IMPORT_MAX_BYTES * 4) / 3) + 1024;

const importSchema = z.object({
  filename: z.string().trim().min(1).max(255),
  data: z.string().trim().min(1).max(MAX_IMPORT_BASE64_LENGTH),
});

const commentSchema = z.object({
  text: z.string().trim().min(1).max(2000),
});

const CONFLICT_CODE = 'OFFICE_DOCUMENT_CONFLICT';

function documentIdFrom(req: ServerRequest): string {
  const params = (req.params ?? {}) as Record<string, string | undefined>;
  return params.documentId ?? params.id ?? '';
}

function commentIdFrom(req: ServerRequest): string {
  const params = (req.params ?? {}) as Record<string, string | undefined>;
  return params.commentId ?? params.id ?? '';
}

function sanitizeExportFilename(title: string, format: string): string {
  const cleaned = (title || 'document')
    // eslint-disable-next-line no-control-regex -- strip characters illegal in filenames
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return `${cleaned || 'document'}.${format}`;
}

function contentDisposition(filename: string): string {
  const ascii = filename.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

async function buildExportBuffer(
  kind: OfficeDocumentKind,
  title: string,
  content: Record<string, unknown>,
): Promise<Buffer> {
  if (kind === 'slides') {
    return await generatePptx(title, normalizeSlidesContent(content));
  }
  if (kind === 'sheet') {
    return await generateXlsx(title, normalizeSheetContent(content));
  }
  return await generateDocx(title, normalizeDocContent(content));
}

export function createOfficeHandlers(deps: OfficeHandlersDeps): OfficeHandlers {
  const assistRunner = deps.assist ?? createOfficeAssist();

  function requireUserId(req: ServerRequest, res: Response): string | null {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ error: 'Authentication required' });
      return null;
    }
    return userId;
  }

  async function listDocuments(req: ServerRequest, res: Response): Promise<Response> {
    const userId = requireUserId(req, res);
    if (!userId) {
      return res;
    }
    const query = (req.query ?? {}) as Record<string, unknown>;
    let kind: OfficeDocumentKind | undefined;
    if (query.kind !== undefined && query.kind !== '') {
      if (!isOfficeDocumentKind(query.kind)) {
        return res.status(400).json({ error: 'Invalid document kind' });
      }
      kind = query.kind;
    }
    let limit: number | undefined;
    if (typeof query.limit === 'string' && query.limit.trim() !== '') {
      const parsed = Number(query.limit);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        return res.status(400).json({ error: 'Invalid limit' });
      }
      limit = parsed;
    }
    try {
      const records = await deps.listOfficeDocuments(userId, {
        ...(kind ? { kind } : {}),
        ...(limit != null ? { limit } : {}),
      });
      return res.status(200).json({ documents: records.map(summarizeOfficeDocument) });
    } catch (error) {
      logger.error('[office] Failed to list documents:', error);
      return res.status(500).json({ error: 'Failed to list documents' });
    }
  }

  async function createDocument(req: ServerRequest, res: Response): Promise<Response> {
    const userId = requireUserId(req, res);
    if (!userId) {
      return res;
    }
    const validated = validateCreateDocumentInput(req.body);
    if (!validated.ok) {
      return res.status(400).json({ error: validated.error, code: 'INVALID_OFFICE_DOCUMENT' });
    }
    try {
      const record = await deps.createOfficeDocument({
        user: userId,
        kind: validated.value.kind,
        title: validated.value.title,
        content: validated.value.content,
      });
      return res.status(201).json({ document: serializeOfficeDocument(record) });
    } catch (error) {
      logger.error('[office] Failed to create document:', error);
      return res.status(500).json({ error: 'Failed to create document' });
    }
  }

  async function getDocument(req: ServerRequest, res: Response): Promise<Response> {
    const userId = requireUserId(req, res);
    if (!userId) {
      return res;
    }
    try {
      const record = await deps.getOfficeDocument(userId, documentIdFrom(req));
      if (!record) {
        return res.status(404).json({ error: 'Document not found' });
      }
      return res.status(200).json({ document: serializeOfficeDocument(record) });
    } catch (error) {
      logger.error('[office] Failed to read document:', error);
      return res.status(500).json({ error: 'Failed to read document' });
    }
  }

  async function updateDocument(req: ServerRequest, res: Response): Promise<Response> {
    const userId = requireUserId(req, res);
    if (!userId) {
      return res;
    }
    const documentId = documentIdFrom(req);
    try {
      const existing = await deps.getOfficeDocument(userId, documentId);
      if (!existing) {
        return res.status(404).json({ error: 'Document not found' });
      }
      const validated = validateUpdateDocumentInput(existing.kind, req.body);
      if (!validated.ok) {
        return res.status(400).json({ error: validated.error, code: 'INVALID_OFFICE_DOCUMENT' });
      }
      const rawBody = (req.body ?? {}) as Record<string, unknown>;
      const baseUpdatedAt =
        typeof rawBody.baseUpdatedAt === 'string' && rawBody.baseUpdatedAt.trim() !== ''
          ? rawBody.baseUpdatedAt.trim()
          : undefined;
      if (baseUpdatedAt && existing.updatedAt != null) {
        const existingUpdatedAt =
          existing.updatedAt instanceof Date
            ? existing.updatedAt.toISOString()
            : String(existing.updatedAt);
        if (existingUpdatedAt !== baseUpdatedAt) {
          return res.status(409).json({
            error: 'Document was modified in another session',
            code: CONFLICT_CODE,
            document: serializeOfficeDocument(existing),
          });
        }
      }
      const updated = await deps.updateOfficeDocument(userId, documentId, {
        ...validated.value,
        ...(baseUpdatedAt ? { baseUpdatedAt } : {}),
      });
      if (!updated) {
        if (baseUpdatedAt) {
          const current = await deps.getOfficeDocument(userId, documentId);
          if (current) {
            return res.status(409).json({
              error: 'Document was modified in another session',
              code: CONFLICT_CODE,
              document: serializeOfficeDocument(current),
            });
          }
        }
        return res.status(404).json({ error: 'Document not found' });
      }
      return res.status(200).json({ document: serializeOfficeDocument(updated) });
    } catch (error) {
      logger.error('[office] Failed to update document:', error);
      return res.status(500).json({ error: 'Failed to update document' });
    }
  }

  async function deleteDocument(req: ServerRequest, res: Response): Promise<Response> {
    const userId = requireUserId(req, res);
    if (!userId) {
      return res;
    }
    try {
      const deleted = await deps.deleteOfficeDocument(userId, documentIdFrom(req));
      if (!deleted) {
        return res.status(404).json({ error: 'Document not found' });
      }
      return res.status(200).json({ deleted: true });
    } catch (error) {
      logger.error('[office] Failed to delete document:', error);
      return res.status(500).json({ error: 'Failed to delete document' });
    }
  }

  async function duplicateDocument(req: ServerRequest, res: Response): Promise<Response> {
    const userId = requireUserId(req, res);
    if (!userId) {
      return res;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const title = typeof body.title === 'string' ? body.title : undefined;
    try {
      const duplicate = await deps.duplicateOfficeDocument(userId, documentIdFrom(req), title);
      if (!duplicate) {
        return res.status(404).json({ error: 'Document not found' });
      }
      return res.status(201).json({ document: serializeOfficeDocument(duplicate) });
    } catch (error) {
      logger.error('[office] Failed to duplicate document:', error);
      return res.status(500).json({ error: 'Failed to duplicate document' });
    }
  }

  async function exportDocument(req: ServerRequest, res: Response): Promise<Response> {
    const userId = requireUserId(req, res);
    if (!userId) {
      return res;
    }
    const query = (req.query ?? {}) as Record<string, unknown>;
    try {
      const record = await deps.getOfficeDocument(userId, documentIdFrom(req));
      if (!record) {
        return res.status(404).json({ error: 'Document not found' });
      }
      const kind = isOfficeDocumentKind(record.kind) ? record.kind : 'doc';
      const expectedFormat = OFFICE_EXPORT_FORMAT_BY_KIND[kind];
      const requested =
        typeof query.format === 'string' && query.format.trim() !== ''
          ? query.format.trim().toLowerCase()
          : expectedFormat;
      const printable = requested === 'html' || requested === 'pdf';
      if (!printable && (!isOfficeExportFormat(requested) || requested !== expectedFormat)) {
        return res.status(400).json({
          error: `Format "${String(requested)}" is not valid for ${kind} documents`,
          allowedFormat: expectedFormat,
          printableFormats: ['html', 'pdf'],
        });
      }
      const content = normalizeContentForKind(kind, record.content);
      const documentId = record.id ?? documentIdFrom(req);
      const recordExport = async (format: string) => {
        try {
          // The data layer currently accepts only binary formats; try the
          // printable format first so it is recorded accurately once supported,
          // then fall back to the document's native format so exportCount and
          // lastExportedAt still track HTML/PDF exports.
          const recorded = await deps.recordOfficeExport(
            userId,
            documentId,
            format as Parameters<typeof deps.recordOfficeExport>[2],
          );
          if (recorded == null && format !== expectedFormat) {
            await deps.recordOfficeExport(userId, documentId, expectedFormat);
          }
        } catch (error) {
          logger.warn('[office] Failed to record export metadata:', error);
        }
      };
      if (requested === 'html') {
        const html = renderOfficeHtml(kind, record.title, content);
        const filename = sanitizeExportFilename(record.title, 'html');
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader(
          'Content-Disposition',
          `inline; filename="${filename.replace(/[^\x20-\x7e]|["\\]/g, '_')}"`,
        );
        res.setHeader('Content-Length', String(Buffer.byteLength(html, 'utf8')));
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Office-Export-Format', 'html');
        res.setHeader('X-Office-Print-Instructions', OFFICE_PRINT_INSTRUCTIONS);
        await recordExport('html');
        return res.status(200).send(html);
      }
      if (requested === 'pdf') {
        let pdf: Buffer;
        try {
          pdf = generatePdf(kind, record.title, content);
        } catch (error) {
          if (error instanceof OfficePdfLimitError) {
            return res.status(413).json({ error: error.message, code: error.code });
          }
          throw error;
        }
        const filename = sanitizeExportFilename(record.title, 'pdf');
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', contentDisposition(filename));
        res.setHeader('Content-Length', String(pdf.length));
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Office-Export-Format', 'pdf');
        await recordExport('pdf');
        return res.status(200).send(pdf);
      }
      const buffer = await buildExportBuffer(kind, record.title, content);
      const filename = sanitizeExportFilename(record.title, expectedFormat);
      res.setHeader('Content-Type', OFFICE_MIME_TYPES[expectedFormat]);
      res.setHeader('Content-Disposition', contentDisposition(filename));
      res.setHeader('Content-Length', String(buffer.length));
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Office-Export-Format', expectedFormat);
      await recordExport(expectedFormat);
      return res.status(200).send(buffer);
    } catch (error) {
      logger.error('[office] Failed to export document:', error);
      return res.status(500).json({ error: 'Failed to export document' });
    }
  }

  async function importDocument(req: ServerRequest, res: Response): Promise<Response> {
    const userId = requireUserId(req, res);
    if (!userId) {
      return res;
    }
    const parsed = importSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const path = issue?.path.join('.') ?? '';
      return res.status(400).json({
        error: issue
          ? `${path ? `${path}: ` : ''}${issue.message}`
          : 'filename and data are required',
        code: 'INVALID_OFFICE_IMPORT',
      });
    }
    try {
      const imported = await importOfficeFile(parsed.data);
      const record = await deps.createOfficeDocument({
        user: userId,
        kind: imported.kind,
        title: imported.title,
        content: imported.content,
      });
      return res.status(201).json({ document: serializeOfficeDocument(record) });
    } catch (error) {
      if (error instanceof OfficeImportError) {
        return res.status(400).json({ error: error.message, code: error.code });
      }
      logger.error('[office] Failed to import document:', error);
      return res.status(500).json({ error: 'Failed to import document' });
    }
  }

  async function addComment(req: ServerRequest, res: Response): Promise<Response> {
    const userId = requireUserId(req, res);
    if (!userId) {
      return res;
    }
    const parsed = commentSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Comment text is required',
        code: 'INVALID_OFFICE_COMMENT',
      });
    }
    const user = req.user as
      | { id?: string; name?: string; username?: string; email?: string }
      | undefined;
    const authorName = user?.name || user?.username || user?.email || '';
    try {
      const updated = await deps.addOfficeComment(userId, documentIdFrom(req), {
        authorId: userId,
        authorName,
        text: parsed.data.text,
      });
      if (!updated) {
        return res.status(404).json({ error: 'Document not found' });
      }
      return res.status(201).json({ document: serializeOfficeDocument(updated) });
    } catch (error) {
      logger.error('[office] Failed to add comment:', error);
      return res.status(500).json({ error: 'Failed to add comment' });
    }
  }

  async function updateComment(req: ServerRequest, res: Response): Promise<Response> {
    const userId = requireUserId(req, res);
    if (!userId) {
      return res;
    }
    const commentId = commentIdFrom(req);
    if (!commentId) {
      return res.status(400).json({ error: 'Comment id is required' });
    }
    const parsed = commentSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Comment text is required',
        code: 'INVALID_OFFICE_COMMENT',
      });
    }
    try {
      const updated = await deps.updateOfficeComment(userId, documentIdFrom(req), commentId, {
        authorId: userId,
        text: parsed.data.text,
      });
      if (!updated) {
        return res.status(404).json({ error: 'Comment not found' });
      }
      return res.status(200).json({ document: serializeOfficeDocument(updated) });
    } catch (error) {
      logger.error('[office] Failed to update comment:', error);
      return res.status(500).json({ error: 'Failed to update comment' });
    }
  }

  async function deleteComment(req: ServerRequest, res: Response): Promise<Response> {
    const userId = requireUserId(req, res);
    if (!userId) {
      return res;
    }
    const commentId = commentIdFrom(req);
    if (!commentId) {
      return res.status(400).json({ error: 'Comment id is required' });
    }
    try {
      const updated = await deps.deleteOfficeComment(
        userId,
        documentIdFrom(req),
        commentId,
        userId,
      );
      if (!updated) {
        return res.status(404).json({ error: 'Comment not found' });
      }
      return res.status(200).json({ document: serializeOfficeDocument(updated) });
    } catch (error) {
      logger.error('[office] Failed to delete comment:', error);
      return res.status(500).json({ error: 'Failed to delete comment' });
    }
  }

  async function assist(req: ServerRequest, res: Response): Promise<Response> {
    const userId = requireUserId(req, res);
    if (!userId) {
      return res;
    }
    const parsed = assistSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const path = issue?.path.join('.') ?? '';
      return res.status(400).json({
        error: issue ? `${path ? `${path}: ` : ''}${issue.message}` : 'Invalid assist request',
      });
    }
    const kind = parsed.data.kind;
    const action: OfficeAssistAction = parsed.data.action;
    if (action === 'rewrite' && parsed.data.content === undefined) {
      return res.status(400).json({ error: 'content is required for rewrite' });
    }
    try {
      const content =
        action === 'rewrite' ? normalizeContentForKind(kind, parsed.data.content) : undefined;
      const result = await assistRunner({
        kind,
        action,
        prompt: parsed.data.prompt,
        ...(content ? { content } : {}),
      });
      return res.status(200).json(result);
    } catch (error) {
      logger.error('[office] Assist failed:', error);
      return res.status(500).json({ error: 'Assist failed' });
    }
  }

  return {
    listDocuments,
    createDocument,
    getDocument,
    updateDocument,
    deleteDocument,
    duplicateDocument,
    exportDocument,
    importDocument,
    addComment,
    updateComment,
    deleteComment,
    assist,
  };
}
