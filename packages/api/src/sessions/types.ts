import type { Response } from 'express';
import type { ServerRequest } from '~/types';

/** Safe session row shape exposed to the owning user (never the refresh-token hash). */
export interface SessionRecord {
  _id?: unknown;
  expiration?: Date | string;
  tenantId?: string;
  createdAt?: Date | string;
  lastSeenAt?: Date | string;
}

export interface SessionDTO {
  id: string;
  createdAt?: string;
  lastSeenAt?: string;
  expiresAt?: string;
  tenantId?: string;
}

export interface SessionDataSource {
  listActiveSessions(userId: string): Promise<SessionRecord[]>;
  deleteSessionForUser(userId: string, sessionId: string): Promise<boolean>;
  deleteAllUserSessions(
    userId: string,
    options?: { excludeCurrentSession?: boolean; currentSessionId?: string },
  ): Promise<{ deletedCount?: number }>;
}

export interface SessionHandlers {
  list: (req: ServerRequest, res: Response) => Promise<Response>;
  revoke: (req: ServerRequest, res: Response) => Promise<Response>;
  revokeAll: (req: ServerRequest, res: Response) => Promise<Response>;
}
