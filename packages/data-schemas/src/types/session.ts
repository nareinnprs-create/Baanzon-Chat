import type { Document, Types } from 'mongoose';

export interface SessionDeviceMetadata {
  deviceId?: string;
  deviceName?: string;
  platform?: string;
  os?: string;
  browser?: string;
  userAgent?: string;
  ipAddress?: string;
}

export interface ISession extends Document, SessionDeviceMetadata {
  refreshTokenHash: string;
  expiration: Date;
  user: Types.ObjectId;
  tenantId?: string;
  /** When the session was first issued. Activity reporting reads this. */
  createdAt?: Date;
  /** Last time the session was refreshed, i.e. the last time this device was seen. */
  lastSeenAt?: Date;
}

export interface CreateSessionOptions extends SessionDeviceMetadata {
  expiration?: Date;
  /** Duration in milliseconds for session expiry. Default: 7 days */
  expiresIn?: number;
}

export interface UpsertSessionOptions extends SessionDeviceMetadata {
  expiration: Date;
  tenantId?: string;
}

export interface UpdateExpirationOptions {
  /** Duration in milliseconds for session expiry. Default: 7 days */
  expiresIn?: number;
}

export interface SessionSearchParams {
  refreshToken?: string;
  userId?: string;
  sessionId?: string | { sessionId: string };
}

export interface SessionQueryOptions {
  lean?: boolean;
}

export interface DeleteSessionParams {
  refreshToken?: string;
  sessionId?: string;
}

export interface DeleteAllSessionsOptions {
  excludeCurrentSession?: boolean;
  currentSessionId?: string;
}

/** Safe projection of a session row for user-facing session lists (no token hash). */
export interface SessionSummary extends SessionDeviceMetadata {
  _id: unknown;
  expiration: Date;
  tenantId?: string;
  createdAt?: Date;
  lastSeenAt?: Date;
}

export interface SessionResult {
  session: Partial<ISession>;
  refreshToken: string;
}

export interface SignPayloadParams {
  payload: Record<string, unknown>;
  secret?: string;
  expirationTime: number;
}
