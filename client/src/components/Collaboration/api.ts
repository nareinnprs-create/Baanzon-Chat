import { apiBaseUrl, request } from 'librechat-data-provider';
import type {
  AddCollabCommentInput,
  CollabActivityResponse,
  CollabAnchor,
  CollabComment,
  CollabCommentsResponse,
  CollabDraft,
  CollabMember,
  CollabPresence,
  CollabRoom,
  CollabRoomResponse,
  CreateCollabRoomInput,
  InviteCollabMemberInput,
  PostCollabActivityInput,
  UpdateCollabDraftInput,
  UpdateCollabPresenceInput,
} from './types';

const collabBase = () => `${apiBaseUrl()}/api/collab`;
const roomBase = (roomId: string) => `${collabBase()}/rooms/${encodeURIComponent(roomId)}`;

export function listCollabRooms(params?: {
  projectId?: string;
  conversationId?: string;
  limit?: number;
}): Promise<{ rooms: CollabRoom[] }> {
  const search = new URLSearchParams();
  if (params?.projectId) {
    search.set('projectId', params.projectId);
  }
  if (params?.conversationId) {
    search.set('conversationId', params.conversationId);
  }
  if (params?.limit != null) {
    search.set('limit', String(params.limit));
  }
  const query = search.toString();
  return request.get(`${collabBase()}/rooms${query ? `?${query}` : ''}`);
}

export function createCollabRoom(input: CreateCollabRoomInput): Promise<{ room: CollabRoom }> {
  return request.post(`${collabBase()}/rooms`, input);
}

export function getCollabRoom(roomId: string): Promise<CollabRoomResponse> {
  return request.get(roomBase(roomId));
}

export function listCollabComments(roomId: string): Promise<CollabCommentsResponse> {
  return request.get(`${roomBase(roomId)}/comments`);
}

export function addCollabComment(
  roomId: string,
  input: AddCollabCommentInput,
): Promise<{ comment: CollabComment }> {
  return request.post(`${roomBase(roomId)}/comments`, input);
}

export function resolveCollabComment(
  roomId: string,
  commentId: string,
  resolved = true,
): Promise<{ comment: CollabComment }> {
  return request.post(`${roomBase(roomId)}/comments/${encodeURIComponent(commentId)}/resolve`, {
    resolved,
  });
}

export function deleteCollabComment(
  roomId: string,
  commentId: string,
): Promise<{ deleted: boolean; deletedIds: string[] }> {
  return request.delete(`${roomBase(roomId)}/comments/${encodeURIComponent(commentId)}`);
}

export function getCollabDraft(roomId: string): Promise<{ draft: CollabDraft }> {
  return request.get(`${roomBase(roomId)}/draft`);
}

export function updateCollabDraft(
  roomId: string,
  input: UpdateCollabDraftInput,
): Promise<{ draft: CollabDraft }> {
  return request.put(`${roomBase(roomId)}/draft`, input);
}

export function listCollabActivity(
  roomId: string,
  params?: { afterSeq?: number; limit?: number },
): Promise<CollabActivityResponse> {
  const search = new URLSearchParams();
  if (params?.afterSeq != null) {
    search.set('afterSeq', String(params.afterSeq));
  }
  if (params?.limit != null) {
    search.set('limit', String(params.limit));
  }
  const query = search.toString();
  return request.get(`${roomBase(roomId)}/activity${query ? `?${query}` : ''}`);
}

export function postCollabActivity(
  roomId: string,
  input: PostCollabActivityInput,
): Promise<{ event: unknown }> {
  return request.post(`${roomBase(roomId)}/activity`, input);
}

export function updateCollabPresence(
  roomId: string,
  input: UpdateCollabPresenceInput,
): Promise<{ presence: CollabPresence }> {
  return request.put(`${roomBase(roomId)}/presence`, input);
}

export function leaveCollabRoom(roomId: string): Promise<{ left: boolean }> {
  return request.delete(`${roomBase(roomId)}/presence`);
}

export function inviteCollabMember(
  roomId: string,
  input: InviteCollabMemberInput,
): Promise<{ room: CollabRoom; members: CollabMember[] }> {
  return request.post(`${roomBase(roomId)}/members`, input);
}

export function removeCollabMember(
  roomId: string,
  userId: string,
): Promise<{ room: CollabRoom; members: CollabMember[] }> {
  return request.delete(`${roomBase(roomId)}/members/${encodeURIComponent(userId)}`);
}

export function collabEventsUrl(roomId: string, lastEventId?: number | null): string {
  const base = `${roomBase(roomId)}/events`;
  if (lastEventId == null) {
    return base;
  }
  return `${base}?lastEventId=${encodeURIComponent(String(lastEventId))}`;
}

function readErrorResponse(error: unknown): { status?: number; data?: Record<string, unknown> } {
  if (error == null || typeof error !== 'object') {
    return {};
  }
  const candidate = error as {
    response?: { status?: unknown; data?: unknown };
    status?: unknown;
    data?: unknown;
  };
  let status: number | undefined;
  if (typeof candidate.response?.status === 'number') {
    status = candidate.response.status;
  } else if (typeof candidate.status === 'number') {
    status = candidate.status;
  }
  const rawData = candidate.response?.data ?? candidate.data;
  const data =
    rawData != null && typeof rawData === 'object' && !Array.isArray(rawData)
      ? (rawData as Record<string, unknown>)
      : undefined;
  return { status, data };
}

export function getCollabErrorStatus(error: unknown): number | undefined {
  return readErrorResponse(error).status;
}

export function getCollabErrorMessage(error: unknown): string | null {
  const data = readErrorResponse(error).data;
  return typeof data?.error === 'string' ? data.error : null;
}

export function getCollabConflictDraft(error: unknown): CollabDraft | null {
  const { status, data } = readErrorResponse(error);
  if (status !== 409 || data?.code !== 'DRAFT_CONFLICT') {
    return null;
  }
  const draft = data.draft;
  if (draft == null || typeof draft !== 'object') {
    return null;
  }
  const candidate = draft as Partial<CollabDraft>;
  if (typeof candidate.content !== 'string' || typeof candidate.revision !== 'number') {
    return null;
  }
  return {
    content: candidate.content,
    revision: candidate.revision,
    updatedBy: candidate.updatedBy ?? null,
    updatedAt: candidate.updatedAt ?? null,
  };
}

export function isCollabAnchor(value: unknown): value is CollabAnchor {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const anchor = value as Partial<CollabAnchor>;
  if (anchor.kind !== 'message' && anchor.kind !== 'block') {
    return false;
  }
  const target = anchor.kind === 'message' ? anchor.messageId : anchor.blockId;
  return typeof target === 'string' && target.length > 0;
}
