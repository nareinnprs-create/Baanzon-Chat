import type {
  CollabActivityDTO,
  CollabActivityRecord,
  CollabAnchorRecord,
  CollabCommentDTO,
  CollabCommentRecord,
  CollabDraftDTO,
  CollabDraftRecord,
  CollabMemberDTO,
  CollabMemberRecord,
  CollabPresenceDTO,
  CollabPresenceRecord,
  CollabRole,
  CollabRoomDTO,
  CollabRoomRecord,
  CollabStreamEvent,
} from './types';

export function toIsoString(value: Date | string | null | undefined): string | null {
  if (value == null) {
    return null;
  }
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function toIdString(value: unknown): string {
  return value == null ? '' : String(value);
}

export function serializeDraft(draft?: CollabDraftRecord | null): CollabDraftDTO {
  return {
    content: typeof draft?.content === 'string' ? draft.content : '',
    revision: typeof draft?.revision === 'number' ? draft.revision : 0,
    updatedBy: draft?.updatedBy ?? null,
    updatedAt: toIsoString(draft?.updatedAt),
  };
}

export function serializeMember(
  member: CollabMemberRecord,
  extra?: { name?: string; email?: string },
): CollabMemberDTO {
  return {
    userId: member.userId,
    role: member.role,
    addedAt: toIsoString(member.addedAt) ?? undefined,
    invitedBy: member.invitedBy,
    ...(extra?.name != null ? { name: extra.name } : {}),
    ...(extra?.email != null ? { email: extra.email } : {}),
  };
}

export function serializeRoom(room: CollabRoomRecord, role: CollabRole): CollabRoomDTO {
  return {
    id: toIdString(room._id),
    name: room.name,
    description: room.description ?? '',
    conversationId: room.conversationId ?? null,
    projectId: room.projectId ?? null,
    workspaceId: room.workspaceId ?? null,
    owner: room.owner,
    role,
    members: [
      { userId: room.owner, role: 'owner' as const },
      ...(room.members ?? []).map((member) => serializeMember(member)),
    ],
    draft: serializeDraft(room.draft),
    eventSeq: typeof room.eventSeq === 'number' ? room.eventSeq : 0,
    lastActivityAt: toIsoString(room.lastActivityAt),
    createdAt: toIsoString(room.createdAt) ?? undefined,
    updatedAt: toIsoString(room.updatedAt) ?? undefined,
  };
}

export function serializeAnchor(anchor?: CollabAnchorRecord | null): CollabAnchorRecord | null {
  if (anchor == null || (anchor.kind !== 'message' && anchor.kind !== 'block')) {
    return null;
  }
  return {
    kind: anchor.kind,
    ...(anchor.messageId ? { messageId: anchor.messageId } : {}),
    ...(anchor.blockId ? { blockId: anchor.blockId } : {}),
    ...(anchor.excerpt ? { excerpt: anchor.excerpt } : {}),
  };
}

export function serializeComment(comment: CollabCommentRecord): CollabCommentDTO {
  return {
    id: toIdString(comment._id),
    roomId: comment.roomId,
    author: comment.author,
    body: comment.body,
    parentId: comment.parentId ?? null,
    anchor: serializeAnchor(comment.anchor),
    resolved: comment.resolved === true,
    resolvedBy: comment.resolvedBy ?? null,
    resolvedAt: toIsoString(comment.resolvedAt),
    createdAt: toIsoString(comment.createdAt) ?? undefined,
    updatedAt: toIsoString(comment.updatedAt) ?? undefined,
  };
}

export function serializePresence(presence: CollabPresenceRecord): CollabPresenceDTO {
  return {
    userId: presence.userId,
    displayName: presence.displayName ?? '',
    status: presence.status ?? 'active',
    anchor: presence.anchor ?? null,
    lastSeenAt: toIsoString(presence.lastSeenAt) ?? new Date(0).toISOString(),
  };
}

export function serializeActivity(activity: CollabActivityRecord): CollabActivityDTO {
  return {
    id: toIdString(activity._id),
    roomId: activity.roomId,
    seq: activity.seq,
    type: activity.type,
    actor: activity.actor,
    payload: activity.payload ?? {},
    createdAt: toIsoString(activity.createdAt) ?? new Date(0).toISOString(),
  };
}

export function activityToStreamEvent(activity: CollabActivityRecord): CollabStreamEvent {
  return {
    seq: activity.seq,
    roomId: activity.roomId,
    type: activity.type,
    actor: activity.actor,
    payload: activity.payload ?? {},
    createdAt: toIsoString(activity.createdAt) ?? new Date(0).toISOString(),
  };
}

export function presenceToStreamEvent(
  roomId: string,
  presence: CollabPresenceRecord,
  type: 'presence.updated' | 'presence.left' = 'presence.updated',
): CollabStreamEvent {
  const payload =
    type === 'presence.left'
      ? { userId: presence.userId }
      : { presence: serializePresence(presence) };
  return {
    seq: null,
    roomId,
    type,
    actor: presence.userId,
    payload,
    createdAt: new Date().toISOString(),
  };
}
