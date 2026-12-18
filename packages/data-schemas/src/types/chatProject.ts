import type { Document, Types } from 'mongoose';

export interface IChatProject {
  _id?: Types.ObjectId;
  name: string;
  description?: string;
  user: string;
  /**
   * Owning workspace as its ObjectId hex string, mirroring how
   * `workspace.organizationId` is passed between the storage and API layers.
   * Optional: pre-workspace projects and personal projects carry none.
   */
  workspaceId?: string;
  conversationCount: number;
  lastConversationAt?: Date | null;
  lastConversationId?: string | null;
  /** Decisions the project has settled, newest last. */
  decisions?: Array<{ _id?: Types.ObjectId; text: string; decidedAt?: Date }>;
  /** Users the owner shared the project with; `user` stays the owner. */
  members?: Array<{ userId: string; role: 'viewer' | 'editor'; addedAt?: Date }>;
  /** Filed away rather than deleted; an archived project keeps its chats. */
  isArchived?: boolean;
  archivedAt?: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
  tenantId?: string;
}

export interface IChatProjectDocument extends Omit<IChatProject, '_id'>, Document {}
