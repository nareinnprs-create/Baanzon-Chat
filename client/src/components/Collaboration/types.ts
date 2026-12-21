export type CollabMemberRole = 'viewer' | 'commenter' | 'editor';
export type CollabRole = CollabMemberRole | 'owner';
export type CollabPresenceStatus = 'active' | 'typing' | 'editing' | 'idle';
export type CollabAnchorKind = 'message' | 'block';
export type CollabStreamStatus = 'idle' | 'connecting' | 'connected' | 'disconnected';
export type CollabDraftSaveResult = 'saved' | 'conflict' | 'error';

export interface CollabMember {
  userId: string;
  role: CollabRole;
  addedAt?: string;
  invitedBy?: string;
  name?: string;
  email?: string;
}

export interface CollabAnchor {
  kind: CollabAnchorKind;
  messageId?: string;
  blockId?: string;
  excerpt?: string;
}

export interface CollabDraft {
  content: string;
  revision: number;
  updatedBy: string | null;
  updatedAt: string | null;
}

export interface CollabRoom {
  id: string;
  name: string;
  description: string;
  conversationId: string | null;
  projectId: string | null;
  workspaceId: string | null;
  owner: string;
  role: CollabRole;
  members: CollabMember[];
  draft: CollabDraft;
  eventSeq: number;
  lastActivityAt: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface CollabComment {
  id: string;
  roomId: string;
  author: string;
  body: string;
  parentId: string | null;
  anchor: CollabAnchor | null;
  resolved: boolean;
  resolvedBy: string | null;
  resolvedAt: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface CollabPresence {
  userId: string;
  displayName: string;
  status: CollabPresenceStatus;
  anchor: { messageId?: string; blockId?: string } | null;
  lastSeenAt: string;
}

export interface CollabActivityEvent {
  id: string;
  roomId: string;
  seq: number;
  type: string;
  actor: string;
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface CollabStreamEvent {
  seq: number | null;
  roomId: string;
  type: string;
  actor: string;
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface CreateCollabRoomInput {
  name: string;
  description?: string;
  conversationId?: string | null;
  projectId?: string | null;
  workspaceId?: string | null;
  members?: Array<{ userId: string; role?: CollabMemberRole }>;
}

export interface AddCollabCommentInput {
  body: string;
  parentId?: string | null;
  anchor?: CollabAnchor | null;
}

export interface UpdateCollabDraftInput {
  content: string;
  expectedRevision: number;
}

export interface PostCollabActivityInput {
  kind: string;
  data?: Record<string, unknown>;
}

export interface UpdateCollabPresenceInput {
  displayName?: string;
  status?: CollabPresenceStatus;
  anchor?: { messageId?: string; blockId?: string } | null;
}

export interface InviteCollabMemberInput {
  user?: string;
  userId?: string;
  role?: CollabMemberRole;
}

export interface CollabRoomResponse {
  room: CollabRoom;
  presence: CollabPresence[];
}

export interface CollabCommentsResponse {
  comments: CollabComment[];
}

export interface CollabActivityResponse {
  events: CollabActivityEvent[];
  lastSeq: number;
  roomSeq: number;
}

const ROLE_RANK: Record<CollabRole, number> = {
  viewer: 1,
  commenter: 2,
  editor: 3,
  owner: 4,
};

export function collabRoleAtLeast(
  role: CollabRole | null | undefined,
  minimum: CollabRole,
): boolean {
  if (role == null) {
    return false;
  }
  return ROLE_RANK[role] >= ROLE_RANK[minimum];
}

export function canDeleteCollabComment(
  role: CollabRole | null | undefined,
  userId: string | undefined,
  author: string,
): boolean {
  if (role == null || !userId) {
    return false;
  }
  if (role === 'owner' || role === 'editor') {
    return true;
  }
  return role === 'commenter' && author === userId;
}
