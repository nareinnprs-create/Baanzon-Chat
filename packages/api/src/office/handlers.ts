import { z } from 'zod';
import { logger } from '@librechat/data-schemas';
import type { Response } from 'express';
import type {
  OfficeAssistAction,
  OfficeDocumentKind,
  OfficeExportFormat,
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
import { OFFICE_EXPORT_FORMAT_BY_KIND, OFFICE_MIME_TYPES } from './types';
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

function documentIdFrom(req: ServerRequest): string {
  const params = (req.params ?? {}) as Record<string, string | undefined>;
  return params.documentId ?? params.id ?? '';
}

function sanitizeExportFilename(title: string, format: OfficeExportFormat): string {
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
      const updated = await deps.updateOfficeDocument(userId, documentId, validated.value);
      if (!updated) {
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
      if (!isOfficeExportFormat(requested) || requested !== expectedFormat) {
        return res.status(400).json({
          error: `Format "${String(requested)}" is not valid for ${kind} documents`,
          allowedFormat: expectedFormat,
        });
      }
      const content = normalizeContentForKind(kind, record.content);
      const buffer = await buildExportBuffer(kind, record.title, content);
      const filename = sanitizeExportFilename(record.title, expectedFormat);
      res.setHeader('Content-Type', OFFICE_MIME_TYPES[expectedFormat]);
      res.setHeader('Content-Disposition', contentDisposition(filename));
      res.setHeader('Content-Length', String(buffer.length));
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Office-Export-Format', expectedFormat);
      try {
        await deps.recordOfficeExport(userId, record.id ?? documentIdFrom(req), expectedFormat);
      } catch (error) {
        logger.warn('[office] Failed to record export metadata:', error);
      }
      return res.status(200).send(buffer);
    } catch (error) {
      logger.error('[office] Failed to export document:', error);
      return res.status(500).json({ error: 'Failed to export document' });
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
    assist,
  };
}
