import type { Request, Response } from 'express';
import type { WorkspaceAccessGuard } from '../workspaces/types';
import type { CollabStreamHub } from './events';
export type { CollabStreamEvent } from './events';

export type CollabMemberRole = 'viewer' | 'commenter' | 'editor';
export type CollabRole = CollabMemberRole | 'owner';
export type CollabPresenceStatus = 'active' | 'typing' | 'editing' | 'idle';
export type CollabAnchorKind = 'message' | 'block';

export interface CollabMemberRecord {
  userId: string;
  role: CollabMemberRole;
  addedAt?: Date | string;
  invitedBy?: string;
}

export interface CollabAnchorRecord {
  kind: CollabAnchorKind;
  messageId?: string;
  blockId?: string;
  excerpt?: string;
}

export interface CollabDraftRecord {
  content: string;
  revision: number;
  updatedBy?: string | null;
  updatedAt?: Date | string | null;
}

export interface CollabRoomRecord {
  _id?: unknown;
  name: string;
  description?: string;
  conversationId?: string | null;
  projectId?: string | null;
  workspaceId?: string | null;
  owner: string;
  members?: CollabMemberRecord[];
  draft?: CollabDraftRecord;
  eventSeq?: number;
  lastActivityAt?: Date | string | null;
  tenantId?: string;
  createdAt?: Date | string;
  updatedAt?: Date | string;
}

export interface CollabCommentRecord {
  _id?: unknown;
  roomId: string;
  author: string;
  body: string;
  parentId?: string | null;
  anchor?: CollabAnchorRecord | null;
  resolved?: boolean;
  resolvedBy?: string | null;
  resolvedAt?: Date | string | null;
  createdAt?: Date | string;
  updatedAt?: Date | string;
}

export interface CollabPresenceRecord {
  roomId: string;
  userId: string;
  displayName?: string;
  status: CollabPresenceStatus;
  anchor?: { messageId?: string; blockId?: string } | null;
  lastSeenAt: Date | string;
}

export interface CollabActivityRecord {
  _id?: unknown;
  roomId: string;
  seq: number;
  type: string;
  actor: string;
  payload?: Record<string, unknown>;
  createdAt?: Date | string;
}

export interface CollabMemberDTO {
  userId: string;
  role: CollabRole;
  addedAt?: string;
  invitedBy?: string;
  name?: string;
  email?: string;
}

export interface CollabDraftDTO {
  content: string;
  revision: number;
  updatedBy: string | null;
  updatedAt: string | null;
}

export interface CollabRoomDTO {
  id: string;
  name: string;
  description: string;
  conversationId: string | null;
  projectId: string | null;
  workspaceId: string | null;
  owner: string;
  role: CollabRole;
  members: CollabMemberDTO[];
  draft: CollabDraftDTO;
  eventSeq: number;
  lastActivityAt: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface CollabCommentDTO {
  id: string;
  roomId: string;
  author: string;
  body: string;
  parentId: string | null;
  anchor: CollabAnchorRecord | null;
  resolved: boolean;
  resolvedBy: string | null;
  resolvedAt: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface CollabPresenceDTO {
  userId: string;
  displayName: string;
  status: CollabPresenceStatus;
  anchor: { messageId?: string; blockId?: string } | null;
  lastSeenAt: string;
}

export interface CollabActivityDTO {
  id: string;
  roomId: string;
  seq: number;
  type: string;
  actor: string;
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface CreateCollabRoomRequest {
  name: string;
  description?: string;
  conversationId?: string | null;
  projectId?: string | null;
  workspaceId?: string | null;
  members?: Array<{ userId: string; role?: CollabMemberRole }>;
}

export interface UpdateCollabDraftRequest {
  content: string;
  expectedRevision: number;
}

export interface PostCollabActivityRequest {
  kind: string;
  data?: Record<string, unknown>;
}

export interface UpsertCollabPresenceRequest {
  displayName?: string;
  status?: CollabPresenceStatus;
  anchor?: { messageId?: string; blockId?: string } | null;
}

export interface InviteCollabMemberRequest {
  userId?: string;
  user?: string;
  email?: string;
  username?: string;
  role?: CollabMemberRole;
}

export interface CollabDataSource {
  createCollabRoom(owner: string, input: CreateCollabRoomRequest): Promise<CollabRoomRecord>;
  getCollabRoomForUser(roomId: string, userId: string): Promise<CollabRoomRecord | null>;
  listCollabRooms(
    userId: string,
    options?: { projectId?: string | null; conversationId?: string | null; limit?: number },
  ): Promise<CollabRoomRecord[]>;
  addCollabMember(
    roomId: string,
    actorId: string,
    memberId: string,
    role?: CollabMemberRole,
  ): Promise<CollabRoomRecord | null>;
  removeCollabMember(
    roomId: string,
    actorId: string,
    memberId: string,
  ): Promise<CollabRoomRecord | null>;
  /** Owner-only metadata update (name/description). */
  updateCollabRoom?: (
    roomId: string,
    actorId: string,
    patch: { name?: string; description?: string },
  ) => Promise<CollabRoomRecord | null>;
  /** Owner-only room deletion (cascades comments/activity/presence). */
  deleteCollabRoom?: (roomId: string, actorId: string) => Promise<boolean>;
  createCollabComment(
    roomId: string,
    authorId: string,
    input: { body: string; parentId?: string | null; anchor?: CollabAnchorRecord | null },
  ): Promise<CollabCommentRecord>;
  listCollabComments(
    roomId: string,
    options?: { includeResolved?: boolean },
  ): Promise<CollabCommentRecord[]>;
  getCollabComment(roomId: string, commentId: string): Promise<CollabCommentRecord | null>;
  resolveCollabComment(
    roomId: string,
    commentId: string,
    userId: string,
    resolved?: boolean,
  ): Promise<CollabCommentRecord | null>;
  deleteCollabComment(
    roomId: string,
    commentId: string,
  ): Promise<{ deletedIds: string[]; deletedCount: number }>;
  updateCollabDraft(
    roomId: string,
    userId: string,
    input: UpdateCollabDraftRequest,
  ): Promise<
    | { status: 'ok'; room: CollabRoomRecord }
    | { status: 'conflict'; room: CollabRoomRecord }
    | { status: 'not_found' }
  >;
  upsertCollabPresence(
    roomId: string,
    userId: string,
    input: UpsertCollabPresenceRequest,
  ): Promise<CollabPresenceRecord>;
  listCollabPresence(
    roomId: string,
    options?: { staleAfterMs?: number },
  ): Promise<CollabPresenceRecord[]>;
  deleteCollabPresence(roomId: string, userId: string): Promise<boolean>;
  appendCollabActivity(
    roomId: string,
    actorId: string,
    type: string,
    payload?: Record<string, unknown>,
  ): Promise<CollabActivityRecord | null>;
  listCollabActivity(
    roomId: string,
    options?: { afterSeq?: number; limit?: number },
  ): Promise<CollabActivityRecord[]>;
}

export interface CollabUserLookup {
  id: string;
  name?: string;
  email?: string;
}

export interface CollabHandlerDeps extends CollabDataSource {
  hub: CollabStreamHub;
  findUserByEmailOrUsername?: (
    query: string,
    tenantId?: string,
  ) => Promise<CollabUserLookup | null>;
  findUserById?: (userId: string, tenantId?: string) => Promise<CollabUserLookup | null>;
  assertProjectAccess?: (projectId: string, userId: string) => Promise<void>;
  assertConversationAccess?: (conversationId: string, userId: string) => Promise<void>;
  assertWorkspaceAccess?: WorkspaceAccessGuard;
}

export interface CollabRequestUser {
  id?: string;
  _id?: { toString(): string };
  name?: string;
  email?: string;
  tenantId?: string;
}

export interface CollabRequest extends Request {
  user?: CollabRequestUser;
  tenantId?: string;
}

export interface CollabHandlers {
  createRoom: (req: CollabRequest, res: Response) => Promise<Response>;
  listRooms: (req: CollabRequest, res: Response) => Promise<Response>;
  getRoom: (req: CollabRequest, res: Response) => Promise<Response>;
  listComments: (req: CollabRequest, res: Response) => Promise<Response>;
  addComment: (req: CollabRequest, res: Response) => Promise<Response>;
  resolveComment: (req: CollabRequest, res: Response) => Promise<Response>;
  deleteComment: (req: CollabRequest, res: Response) => Promise<Response>;
  getDraft: (req: CollabRequest, res: Response) => Promise<Response>;
  updateDraft: (req: CollabRequest, res: Response) => Promise<Response>;
  postActivity: (req: CollabRequest, res: Response) => Promise<Response>;
  listActivity: (req: CollabRequest, res: Response) => Promise<Response>;
  updatePresence: (req: CollabRequest, res: Response) => Promise<Response>;
  leaveRoom: (req: CollabRequest, res: Response) => Promise<Response>;
  inviteMember: (req: CollabRequest, res: Response) => Promise<Response>;
  removeMember: (req: CollabRequest, res: Response) => Promise<Response>;
  updateRoom: (req: CollabRequest, res: Response) => Promise<Response>;
  deleteRoom: (req: CollabRequest, res: Response) => Promise<Response>;
  streamEvents: (req: CollabRequest, res: Response) => Promise<Response | void>;
}
