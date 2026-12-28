import { isValidObjectIdString, logger } from '@librechat/data-schemas';
import type { Response } from 'express';
import type { ServerRequest } from '~/types';
import type { SessionDataSource, SessionDTO, SessionHandlers, SessionRecord } from './types';

function toIso(value?: Date | string): string | undefined {
  if (value == null) {
    return undefined;
  }
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

function serializeSession(record: SessionRecord): SessionDTO {
  return {
    id: record._id == null ? '' : String(record._id),
    createdAt: toIso(record.createdAt),
    lastSeenAt: toIso(record.lastSeenAt),
    expiresAt: toIso(record.expiration),
    tenantId: record.tenantId,
  };
}

export function createSessionHandlers(deps: SessionDataSource): SessionHandlers {
  function resolveUserId(req: ServerRequest, res: Response): string | null {
    const userId = req.user?.id ?? req.user?._id?.toString?.();
    if (!userId) {
      res.status(401).json({ error: 'Authentication required' });
      return null;
    }
    return userId;
  }

  async function list(req: ServerRequest, res: Response): Promise<Response> {
    const userId = resolveUserId(req, res);
    if (!userId) {
      return res;
    }
    try {
      const sessions = await deps.listActiveSessions(userId);
      return res.status(200).json({ sessions: sessions.map(serializeSession) });
    } catch (error) {
      logger.error('[sessions] Error listing sessions', error);
      return res.status(500).json({ error: 'Error listing sessions' });
    }
  }

  async function revoke(req: ServerRequest, res: Response): Promise<Response> {
    const userId = resolveUserId(req, res);
    if (!userId) {
      return res;
    }
    const { id } = req.params as { id?: string };
    if (!id || !isValidObjectIdString(id)) {
      return res.status(400).json({ error: 'Invalid session id' });
    }
    try {
      const revoked = await deps.deleteSessionForUser(userId, id);
      if (!revoked) {
        return res.status(404).json({ error: 'Session not found' });
      }
      return res.status(200).json({ revoked: true });
    } catch (error) {
      logger.error('[sessions] Error revoking session', error);
      return res.status(500).json({ error: 'Error revoking session' });
    }
  }

  async function revokeAll(req: ServerRequest, res: Response): Promise<Response> {
    const userId = resolveUserId(req, res);
    if (!userId) {
      return res;
    }
    try {
      const result = await deps.deleteAllUserSessions(userId);
      return res.status(200).json({ revoked: result?.deletedCount ?? 0 });
    } catch (error) {
      logger.error('[sessions] Error revoking all sessions', error);
      return res.status(500).json({ error: 'Error revoking sessions' });
    }
  }

  return { list, revoke, revokeAll };
}
