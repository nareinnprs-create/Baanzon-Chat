import type { Document, Types } from 'mongoose';

/** A developer-registered OAuth client. Only the secret hash is persisted. */
export interface IOAuthClient {
  _id?: Types.ObjectId;
  userId: Types.ObjectId;
  name: string;
  clientId: string;
  secretHash: string;
  secretPrefix: string;
  scopes: string[];
  redirectUris?: string[];
  revokedAt?: Date;
  lastUsedAt?: Date;
  tenantId?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface IOAuthClientDocument extends Omit<IOAuthClient, '_id'>, Document {}

export interface CreateOAuthClientInput {
  userId: string | Types.ObjectId;
  name: string;
  scopes: string[];
  redirectUris?: string[];
  tenantId?: string;
}

export interface OAuthClientCreateResult {
  id: string;
  name: string;
  clientId: string;
  clientSecret: string;
  secretPrefix: string;
  scopes: string[];
  redirectUris: string[];
  createdAt: Date;
}

export interface OAuthClientListItem {
  id: string;
  name: string;
  clientId: string;
  secretPrefix: string;
  scopes: string[];
  redirectUris: string[];
  revokedAt?: Date;
  lastUsedAt?: Date;
  createdAt: Date;
}

/** Verified OAuth client returned to the token/authorize server (never the secret hash). */
export interface VerifiedOAuthClient {
  id: string;
  clientId: string;
  userId: string;
  name: string;
  scopes: string[];
  redirectUris: string[];
  tenantId?: string;
}
