import { Document, Types } from 'mongoose';

export interface IAgentApiKey extends Document {
  userId: Types.ObjectId;
  name: string;
  keyHash: string;
  keyPrefix: string;
  scopes?: string[];
  revokedAt?: Date;
  lastUsedAt?: Date;
  expiresAt?: Date;
  createdAt: Date;
  updatedAt: Date;
  tenantId?: string;
}

export interface AgentApiKeyCreateData {
  userId: Types.ObjectId | string;
  name: string;
  expiresAt?: Date | null;
  scopes?: string[];
}

export interface AgentApiKeyCreateResult {
  id: string;
  name: string;
  keyPrefix: string;
  key: string;
  scopes?: string[];
  createdAt: Date;
  expiresAt?: Date;
}

export interface AgentApiKeyListItem {
  id: string;
  name: string;
  keyPrefix: string;
  scopes?: string[];
  revokedAt?: Date;
  lastUsedAt?: Date;
  expiresAt?: Date;
  createdAt: Date;
}

export interface AgentApiKeyQuery {
  userId?: Types.ObjectId | string;
  keyPrefix?: string;
  id?: string;
}

export interface AgentApiKeyDeleteResult {
  deletedCount?: number;
}
