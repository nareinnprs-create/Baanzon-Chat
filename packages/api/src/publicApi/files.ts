import { logger } from '@librechat/data-schemas';
import type { Request, Response } from 'express';
import type { PublicApiRequest } from './auth';
import { sendOpenAIError } from './errors';

export interface PublicFileRecord {
  file_id?: string;
  id?: string;
  bytes?: number;
  filename?: string;
  type?: string;
  purpose?: string;
  context?: string;
  createdAt?: Date | string;
  updatedAt?: Date | string;
  user?: unknown;
}

export interface FileHandlersDeps {
  listFiles: (params: { userId: string }) => Promise<PublicFileRecord[]>;
  getFile: (fileId: string, userId: string) => Promise<PublicFileRecord | null>;
  deleteFile: (fileId: string, userId: string) => Promise<boolean>;
}

export function serializeOpenAIFile(file: PublicFileRecord) {
  const created = file.createdAt ? new Date(file.createdAt) : new Date();
  return {
    id: file.file_id ?? file.id ?? '',
    object: 'file' as const,
    bytes: file.bytes ?? 0,
    created_at: Math.floor(created.getTime() / 1000),
    filename: file.filename ?? 'file',
    purpose: file.purpose ?? mapPurpose(file),
  };
}

function mapPurpose(file: PublicFileRecord): string {
  if (file.context === 'agents' || file.context === 'message_attachment') {
    return 'assistants';
  }
  return 'assistants';
}

export function createFileHandlers(deps: FileHandlersDeps) {
  function userId(req: Request): string | null {
    return (req as PublicApiRequest).user?.id ?? null;
  }

  async function list(req: Request, res: Response): Promise<void> {
    const uid = userId(req);
    if (!uid) {
      sendOpenAIError(res, 401, 'Authentication required');
      return;
    }
    try {
      const files = await deps.listFiles({ userId: uid });
      const purpose = typeof req.query.purpose === 'string' ? req.query.purpose : undefined;
      const mapped = files.map(serializeOpenAIFile);
      res.status(200).json({
        object: 'list',
        data: purpose ? mapped.filter((file) => file.purpose === purpose) : mapped,
      });
    } catch (error) {
      logger.error('[publicApi] Error listing files:', error);
      sendOpenAIError(res, 500, 'Failed to list files', 'server_error');
    }
  }

  async function get(req: Request, res: Response): Promise<void> {
    const uid = userId(req);
    if (!uid) {
      sendOpenAIError(res, 401, 'Authentication required');
      return;
    }
    try {
      const file = await deps.getFile(req.params.id, uid);
      if (!file) {
        sendOpenAIError(res, 404, 'File not found', 'invalid_request_error', 'not_found');
        return;
      }
      res.status(200).json(serializeOpenAIFile(file));
    } catch (error) {
      logger.error('[publicApi] Error getting file:', error);
      sendOpenAIError(res, 500, 'Failed to get file', 'server_error');
    }
  }

  async function remove(req: Request, res: Response): Promise<void> {
    const uid = userId(req);
    if (!uid) {
      sendOpenAIError(res, 401, 'Authentication required');
      return;
    }
    try {
      const file = await deps.getFile(req.params.id, uid);
      if (!file) {
        sendOpenAIError(res, 404, 'File not found', 'invalid_request_error', 'not_found');
        return;
      }
      const deleted = await deps.deleteFile(req.params.id, uid);
      if (!deleted) {
        sendOpenAIError(res, 500, 'Failed to delete file', 'server_error');
        return;
      }
      res.status(200).json({ id: req.params.id, object: 'file', deleted: true });
    } catch (error) {
      logger.error('[publicApi] Error deleting file:', error);
      sendOpenAIError(res, 500, 'Failed to delete file', 'server_error');
    }
  }

  return { list, get, remove };
}
