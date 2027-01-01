import type { Response } from 'express';
import type { ServerRequest } from '~/types';

/** Safe session row shape exposed to the owning user (never the refresh-token hash). */
export interface SessionRecord {
  _id?: unknown;
  expiration?: Date | string;
  tenantId?: string;
  createdAt?: Date | string;
  lastSeenAt?: Date | string;
  deviceId?: string;
  deviceName?: string;
  platform?: string;
  os?: string;
  browser?: string;
  userAgent?: string;
  ipAddress?: string;
}

export interface SessionDTO {
  id: string;
  createdAt?: string;
  lastSeenAt?: string;
  expiresAt?: string;
  tenantId?: string;
  deviceId?: string;
  deviceName?: string;
  platform?: string;
  os?: string;
  browser?: string;
  userAgent?: string;
  ipAddress?: string;
  current: boolean;
}

export interface SessionDataSource {
  listActiveSessions(userId: string): Promise<SessionRecord[]>;
  deleteSessionForUser(userId: string, sessionId: string): Promise<boolean>;
  deleteAllUserSessions(
    userId: string,
    options?: { excludeCurrentSession?: boolean; currentSessionId?: string },
  ): Promise<{ deletedCount?: number }>;
  /** Bumps the user's token passwordVersion so existing JWTs are rejected. */
  bumpPasswordVersion?: (userId: string) => Promise<unknown>;
}

export interface SessionHandlers {
  list: (req: ServerRequest, res: Response) => Promise<Response>;
  revoke: (req: ServerRequest, res: Response) => Promise<Response>;
  revokeAll: (req: ServerRequest, res: Response) => Promise<Response>;
}
