import type { Document, Types } from 'mongoose';

export const MAX_COLLAB_ROOM_NAME_LENGTH = 120;
export const MAX_COLLAB_ROOM_DESCRIPTION_LENGTH = 1000;
export const MAX_COLLAB_COMMENT_BODY_LENGTH = 4000;
export const MAX_COLLAB_DRAFT_LENGTH = 100000;
export const MAX_COLLAB_ANCHOR_EXCERPT_LENGTH = 500;
export const MAX_COLLAB_LINKED_ID_LENGTH = 128;
export const MAX_COLLAB_MEMBERS = 200;
export const MAX_COLLAB_ACTIVITY_TYPE_LENGTH = 64;
export const MAX_COLLAB_ACTIVITY_PAYLOAD_BYTES = 16384;
export const MAX_COLLAB_DISPLAY_NAME_LENGTH = 120;

export const COLLAB_MEMBER_ROLES = ['viewer', 'commenter', 'editor'] as const;
export type CollabMemberRole = (typeof COLLAB_MEMBER_ROLES)[number];
export type CollabRole = CollabMemberRole | 'owner';
export type CollabPresenceStatus = 'active' | 'typing' | 'editing' | 'idle';
export type CollabAnchorKind = 'message' | 'block';

export const COLLAB_PRESENCE_STATUSES: readonly CollabPresenceStatus[] = [
  'active',
  'typing',
  'editing',
  'idle',
];

export interface ICollabMember {
  userId: string;
  role: CollabMemberRole;
  addedAt?: Date;
  invitedBy?: string;
}

export interface ICollabAnchor {
  kind: CollabAnchorKind;
  messageId?: string;
  blockId?: string;
  excerpt?: string;
}

export interface ICollabDraft {
  content: string;
  revision: number;
  updatedBy?: string | null;
  updatedAt?: Date | null;
}

export interface ICollabRoom {
  _id?: Types.ObjectId;
  name: string;
  description?: string;
  conversationId?: string | null;
  projectId?: string | null;
  workspaceId?: string | null;
  owner: string;
  members?: ICollabMember[];
  draft?: ICollabDraft;
  eventSeq?: number;
  lastActivityAt?: Date | null;
  archivedAt?: Date | null;
  tenantId?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface ICollabRoomDocument extends Omit<ICollabRoom, '_id'>, Document {}

export interface ICollabComment {
  _id?: Types.ObjectId;
  roomId: string;
  author: string;
  body: string;
  parentId?: string | null;
  anchor?: ICollabAnchor | null;
  resolved?: boolean;
  resolvedBy?: string | null;
  resolvedAt?: Date | null;
  tenantId?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface ICollabCommentDocument extends Omit<ICollabComment, '_id'>, Document {}

export interface ICollabPresenceAnchor {
  messageId?: string;
  blockId?: string;
}

export interface ICollabPresence {
  _id?: Types.ObjectId;
  roomId: string;
  userId: string;
  displayName?: string;
  status: CollabPresenceStatus;
  anchor?: ICollabPresenceAnchor | null;
  lastSeenAt: Date;
  tenantId?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface ICollabPresenceDocument extends Omit<ICollabPresence, '_id'>, Document {}

export interface ICollabActivity {
  _id?: Types.ObjectId;
  roomId: string;
  seq: number;
  type: string;
  actor: string;
  payload?: Record<string, unknown>;
  tenantId?: string;
  createdAt?: Date;
}

export interface ICollabActivityDocument extends Omit<ICollabActivity, '_id'>, Document {}
