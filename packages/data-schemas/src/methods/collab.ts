import type { FilterQuery, Model } from 'mongoose';
import type {
  CollabMemberRole,
  CollabPresenceStatus,
  ICollabActivity,
  ICollabActivityDocument,
  ICollabAnchor,
  ICollabComment,
  ICollabCommentDocument,
  ICollabMember,
  ICollabPresence,
  ICollabPresenceAnchor,
  ICollabPresenceDocument,
  ICollabRoom,
  ICollabRoomDocument,
} from '~/types/collab';
import {
  COLLAB_MEMBER_ROLES,
  COLLAB_PRESENCE_STATUSES,
  MAX_COLLAB_ACTIVITY_PAYLOAD_BYTES,
  MAX_COLLAB_ACTIVITY_TYPE_LENGTH,
  MAX_COLLAB_ANCHOR_EXCERPT_LENGTH,
  MAX_COLLAB_COMMENT_BODY_LENGTH,
  MAX_COLLAB_DISPLAY_NAME_LENGTH,
  MAX_COLLAB_DRAFT_LENGTH,
  MAX_COLLAB_LINKED_ID_LENGTH,
  MAX_COLLAB_MEMBERS,
  MAX_COLLAB_ROOM_DESCRIPTION_LENGTH,
  MAX_COLLAB_ROOM_NAME_LENGTH,
} from '~/types/collab';
import {
  collabActivitySchema,
  collabCommentSchema,
  collabPresenceSchema,
  collabRoomSchema,
} from '~/schema/collab';
import { applyTenantIsolation } from '~/models/plugins/tenantIsolation';
import { isValidObjectIdString } from '~/utils/objectId';

export type CreateCollabRoomInput = {
  name: string;
  description?: string | null;
  conversationId?: string | null;
  projectId?: string | null;
  workspaceId?: string | null;
  members?: Array<{ userId: string; role?: CollabMemberRole }> | null;
};

export type ListCollabRoomsOptions = {
  projectId?: string | null;
  conversationId?: string | null;
  limit?: number;
};

export type CreateCollabCommentInput = {
  body: string;
  parentId?: string | null;
  anchor?: ICollabAnchor | null;
};

export type UpdateCollabDraftInput = {
  content: string;
  expectedRevision: number;
};

export type UpdateCollabDraftResult =
  | { status: 'ok'; room: ICollabRoom }
  | { status: 'conflict'; room: ICollabRoom }
  | { status: 'not_found' };

export type DeleteCollabCommentResult = {
  deletedIds: string[];
  deletedCount: number;
};

export type UpdateCollabRoomInput = {
  name?: string;
  description?: string;
  archivedAt?: Date | null;
};

export type UpsertCollabPresenceInput = {
  displayName?: string | null;
  status?: CollabPresenceStatus | null;
  anchor?: ICollabPresenceAnchor | null;
};

export type ListCollabPresenceOptions = {
  staleAfterMs?: number;
};

export type ListCollabActivityOptions = {
  afterSeq?: number;
  limit?: number;
};

export interface CollabMethods {
  createCollabRoom(owner: string, input: CreateCollabRoomInput): Promise<ICollabRoom>;
  getCollabRoomForUser(roomId: string, userId: string): Promise<ICollabRoom | null>;
  listCollabRooms(userId: string, options?: ListCollabRoomsOptions): Promise<ICollabRoom[]>;
  addCollabMember(
    roomId: string,
    actorId: string,
    memberId: string,
    role?: CollabMemberRole,
  ): Promise<ICollabRoom | null>;
  removeCollabMember(
    roomId: string,
    actorId: string,
    memberId: string,
  ): Promise<ICollabRoom | null>;
  updateCollabRoom(
    roomId: string,
    actorId: string,
    patch: UpdateCollabRoomInput,
  ): Promise<ICollabRoom | null>;
  deleteCollabRoom(roomId: string, actorId: string): Promise<boolean>;
  createCollabComment(
    roomId: string,
    authorId: string,
    input: CreateCollabCommentInput,
  ): Promise<ICollabComment>;
  listCollabComments(
    roomId: string,
    options?: { includeResolved?: boolean },
  ): Promise<ICollabComment[]>;
  getCollabComment(roomId: string, commentId: string): Promise<ICollabComment | null>;
  resolveCollabComment(
    roomId: string,
    commentId: string,
    userId: string,
    resolved?: boolean,
  ): Promise<ICollabComment | null>;
  deleteCollabComment(roomId: string, commentId: string): Promise<DeleteCollabCommentResult>;
  updateCollabDraft(
    roomId: string,
    userId: string,
    input: UpdateCollabDraftInput,
  ): Promise<UpdateCollabDraftResult>;
  upsertCollabPresence(
    roomId: string,
    userId: string,
    input: UpsertCollabPresenceInput,
  ): Promise<ICollabPresence>;
  listCollabPresence(
    roomId: string,
    options?: ListCollabPresenceOptions,
  ): Promise<ICollabPresence[]>;
  deleteCollabPresence(roomId: string, userId: string): Promise<boolean>;
  appendCollabActivity(
    roomId: string,
    actorId: string,
    type: string,
    payload?: Record<string, unknown>,
  ): Promise<ICollabActivity | null>;
  listCollabActivity(
    roomId: string,
    options?: ListCollabActivityOptions,
  ): Promise<ICollabActivity[]>;
}

type CollabModels = {
  Room: Model<ICollabRoomDocument>;
  Comment: Model<ICollabCommentDocument>;
  Presence: Model<ICollabPresenceDocument>;
  Activity: Model<ICollabActivityDocument>;
};

/**
 * Registers the collaboration models on first use. Keeping registration here
 * means the methods work in isolated tests and deployments without touching
 * the shared model factory; tenant isolation is applied exactly once per schema.
 */
function ensureCollabModels(mongoose: typeof import('mongoose')): CollabModels {
  applyTenantIsolation(collabRoomSchema);
  applyTenantIsolation(collabCommentSchema);
  applyTenantIsolation(collabPresenceSchema);
  applyTenantIsolation(collabActivitySchema);

  const Room =
    (mongoose.models.CollabRoom as Model<ICollabRoomDocument> | undefined) ??
    mongoose.model<ICollabRoomDocument>('CollabRoom', collabRoomSchema, 'collabrooms');
  const Comment =
    (mongoose.models.CollabComment as Model<ICollabCommentDocument> | undefined) ??
    mongoose.model<ICollabCommentDocument>('CollabComment', collabCommentSchema, 'collabcomments');
  const Presence =
    (mongoose.models.CollabPresence as Model<ICollabPresenceDocument> | undefined) ??
    mongoose.model<ICollabPresenceDocument>(
      'CollabPresence',
      collabPresenceSchema,
      'collabpresences',
    );
  const Activity =
    (mongoose.models.CollabActivity as Model<ICollabActivityDocument> | undefined) ??
    mongoose.model<ICollabActivityDocument>(
      'CollabActivity',
      collabActivitySchema,
      'collabactivities',
    );

  return { Room, Comment, Presence, Activity };
}

function clampLimit(limit: number | undefined, fallback: number, max: number): number {
  if (!Number.isFinite(limit) || !limit) {
    return fallback;
  }
  return Math.min(Math.max(Math.floor(limit as number), 1), max);
}

function normalizeOptionalId(value: string | null | undefined): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  return trimmed.slice(0, MAX_COLLAB_LINKED_ID_LENGTH);
}

function normalizeMemberRole(role: string | null | undefined): CollabMemberRole {
  if (COLLAB_MEMBER_ROLES.includes(role as CollabMemberRole)) {
    return role as CollabMemberRole;
  }
  return 'viewer';
}

function sanitizeMembers(
  members: CreateCollabRoomInput['members'],
  owner: string,
): ICollabMember[] {
  if (!Array.isArray(members)) {
    return [];
  }
  const seen = new Set<string>([owner]);
  const result: ICollabMember[] = [];
  for (const raw of members) {
    if (raw == null || typeof raw.userId !== 'string') {
      continue;
    }
    const userId = raw.userId.trim().slice(0, MAX_COLLAB_LINKED_ID_LENGTH);
    if (!userId || seen.has(userId)) {
      continue;
    }
    seen.add(userId);
    result.push({
      userId,
      role: normalizeMemberRole(raw.role),
      addedAt: new Date(),
      invitedBy: owner,
    });
    if (result.length >= MAX_COLLAB_MEMBERS) {
      break;
    }
  }
  return result;
}

function sanitizeAnchor(anchor: ICollabAnchor | null | undefined): ICollabAnchor | null {
  if (anchor == null || (anchor.kind !== 'message' && anchor.kind !== 'block')) {
    return null;
  }
  const rawTarget = anchor.kind === 'message' ? anchor.messageId : anchor.blockId;
  const target = normalizeOptionalId(rawTarget);
  if (!target) {
    return null;
  }
  const excerpt =
    typeof anchor.excerpt === 'string'
      ? anchor.excerpt.trim().slice(0, MAX_COLLAB_ANCHOR_EXCERPT_LENGTH)
      : '';
  if (anchor.kind === 'message') {
    return excerpt
      ? { kind: 'message', messageId: target, excerpt }
      : { kind: 'message', messageId: target };
  }
  return excerpt ? { kind: 'block', blockId: target, excerpt } : { kind: 'block', blockId: target };
}

function sanitizePresenceAnchor(
  anchor: ICollabPresenceAnchor | null | undefined,
): ICollabPresenceAnchor | null {
  if (anchor == null || typeof anchor !== 'object') {
    return null;
  }
  const messageId = normalizeOptionalId(anchor.messageId);
  const blockId = normalizeOptionalId(anchor.blockId);
  if (!messageId && !blockId) {
    return null;
  }
  return {
    ...(messageId ? { messageId } : {}),
    ...(blockId ? { blockId } : {}),
  };
}

function sanitizePresenceStatus(status: string | null | undefined): CollabPresenceStatus {
  if (COLLAB_PRESENCE_STATUSES.includes(status as CollabPresenceStatus)) {
    return status as CollabPresenceStatus;
  }
  return 'active';
}

function sanitizePayload(payload: Record<string, unknown> | undefined): Record<string, unknown> {
  if (payload == null || typeof payload !== 'object' || Array.isArray(payload)) {
    return {};
  }
  let serialized: string;
  try {
    serialized = JSON.stringify(payload);
  } catch {
    throw new Error('Activity payload must be JSON-serializable');
  }
  if (serialized.length > MAX_COLLAB_ACTIVITY_PAYLOAD_BYTES) {
    throw new Error('Activity payload is too large');
  }
  return payload;
}

export function createCollabMethods(mongoose: typeof import('mongoose')): CollabMethods {
  const models = ensureCollabModels(mongoose);
  const { Room, Comment, Presence, Activity } = models;

  async function createCollabRoom(
    owner: string,
    input: CreateCollabRoomInput,
  ): Promise<ICollabRoom> {
    if (!owner) {
      throw new Error('Room owner is required');
    }
    const name = input.name?.trim().slice(0, MAX_COLLAB_ROOM_NAME_LENGTH);
    if (!name) {
      throw new Error('Room name is required');
    }
    const description =
      typeof input.description === 'string'
        ? input.description.trim().slice(0, MAX_COLLAB_ROOM_DESCRIPTION_LENGTH)
        : '';
    const room = await Room.create({
      name,
      description,
      conversationId: normalizeOptionalId(input.conversationId),
      projectId: normalizeOptionalId(input.projectId),
      workspaceId: normalizeOptionalId(input.workspaceId),
      owner,
      members: sanitizeMembers(input.members, owner),
      draft: { content: '', revision: 0, updatedBy: null, updatedAt: null },
      eventSeq: 0,
      lastActivityAt: new Date(),
    });
    return room.toObject() as ICollabRoom;
  }

  async function getCollabRoomForUser(roomId: string, userId: string): Promise<ICollabRoom | null> {
    if (!isValidObjectIdString(roomId) || !userId) {
      return null;
    }
    return await Room.findOne({
      _id: new mongoose.Types.ObjectId(roomId),
      $or: [{ owner: userId }, { 'members.userId': userId }],
    }).lean<ICollabRoom>();
  }

  async function listCollabRooms(
    userId: string,
    options: ListCollabRoomsOptions = {},
  ): Promise<ICollabRoom[]> {
    if (!userId) {
      return [];
    }
    const filter: FilterQuery<ICollabRoomDocument> = {
      $or: [{ owner: userId }, { 'members.userId': userId }],
    };
    if (typeof options.projectId === 'string' && options.projectId.trim() !== '') {
      filter.projectId = options.projectId.trim();
    }
    if (typeof options.conversationId === 'string' && options.conversationId.trim() !== '') {
      filter.conversationId = options.conversationId.trim();
    }
    const limit = clampLimit(options.limit, 50, 100);
    return await Room.find(filter)
      .sort({ lastActivityAt: -1, updatedAt: -1, _id: -1 })
      .limit(limit)
      .lean<ICollabRoom[]>();
  }

  async function addCollabMember(
    roomId: string,
    actorId: string,
    memberId: string,
    role: CollabMemberRole = 'viewer',
  ): Promise<ICollabRoom | null> {
    if (!isValidObjectIdString(roomId) || !actorId || !memberId || memberId === actorId) {
      return null;
    }
    const normalizedRole = normalizeMemberRole(role);
    const roomFilter = {
      _id: new mongoose.Types.ObjectId(roomId),
      owner: actorId,
    };
    const existing = await Room.findOneAndUpdate(
      roomFilter,
      { $pull: { members: { userId: memberId } } },
      { new: true },
    ).lean<ICollabRoom>();
    if (!existing || existing.owner === memberId) {
      return null;
    }
    const members = existing.members ?? [];
    if (members.length >= MAX_COLLAB_MEMBERS) {
      return null;
    }
    return await Room.findOneAndUpdate(
      roomFilter,
      {
        $push: {
          members: {
            userId: memberId,
            role: normalizedRole,
            addedAt: new Date(),
            invitedBy: actorId,
          },
        },
      },
      { new: true, runValidators: true },
    ).lean<ICollabRoom>();
  }

  async function removeCollabMember(
    roomId: string,
    actorId: string,
    memberId: string,
  ): Promise<ICollabRoom | null> {
    if (!isValidObjectIdString(roomId) || !actorId || !memberId || memberId === actorId) {
      return null;
    }
    const removed = await Room.findOneAndUpdate(
      {
        _id: new mongoose.Types.ObjectId(roomId),
        owner: actorId,
      },
      { $pull: { members: { userId: memberId } } },
      { new: true },
    ).lean<ICollabRoom>();
    if (!removed) {
      return null;
    }
    await Presence.deleteMany({ roomId, userId: memberId });
    return removed;
  }

  async function updateCollabRoom(
    roomId: string,
    actorId: string,
    patch: UpdateCollabRoomInput,
  ): Promise<ICollabRoom | null> {
    if (!isValidObjectIdString(roomId) || !actorId) {
      return null;
    }
    const update: Record<string, unknown> = {};
    if (patch.name !== undefined) {
      const name =
        typeof patch.name === 'string'
          ? patch.name.trim().slice(0, MAX_COLLAB_ROOM_NAME_LENGTH)
          : '';
      if (!name) {
        throw new Error('Room name is required');
      }
      update.name = name;
    }
    if (patch.description !== undefined) {
      update.description =
        typeof patch.description === 'string'
          ? patch.description.trim().slice(0, MAX_COLLAB_ROOM_DESCRIPTION_LENGTH)
          : '';
    }
    if (patch.archivedAt !== undefined) {
      if (patch.archivedAt !== null && !(patch.archivedAt instanceof Date)) {
        throw new Error('archivedAt must be a Date or null');
      }
      update.archivedAt = patch.archivedAt;
    }
    if (Object.keys(update).length === 0) {
      return await Room.findOne({
        _id: new mongoose.Types.ObjectId(roomId),
        owner: actorId,
      }).lean<ICollabRoom>();
    }
    return await Room.findOneAndUpdate(
      { _id: new mongoose.Types.ObjectId(roomId), owner: actorId },
      { $set: update },
      { new: true, runValidators: true },
    ).lean<ICollabRoom>();
  }

  async function deleteCollabRoom(roomId: string, actorId: string): Promise<boolean> {
    if (!isValidObjectIdString(roomId) || !actorId) {
      return false;
    }
    const deleted = await Room.findOneAndDelete({
      _id: new mongoose.Types.ObjectId(roomId),
      owner: actorId,
    })
      .select('_id')
      .lean<ICollabRoom>();
    if (!deleted) {
      return false;
    }
    await Promise.all([
      Comment.deleteMany({ roomId }),
      Presence.deleteMany({ roomId }),
      Activity.deleteMany({ roomId }),
    ]);
    return true;
  }

  async function createCollabComment(
    roomId: string,
    authorId: string,
    input: CreateCollabCommentInput,
  ): Promise<ICollabComment> {
    if (!isValidObjectIdString(roomId) || !authorId) {
      throw new Error('A valid room and author are required');
    }
    const body =
      typeof input.body === 'string'
        ? input.body.trim().slice(0, MAX_COLLAB_COMMENT_BODY_LENGTH)
        : '';
    if (!body) {
      throw new Error('Comment body is required');
    }
    let parentId: string | null = null;
    if (input.parentId != null && input.parentId !== '') {
      if (!isValidObjectIdString(input.parentId)) {
        throw new Error('Parent comment not found');
      }
      const parent = await Comment.findOne({
        _id: new mongoose.Types.ObjectId(input.parentId),
        roomId,
      })
        .select('_id')
        .lean<ICollabComment>();
      if (!parent) {
        throw new Error('Parent comment not found');
      }
      parentId = input.parentId;
    }
    const comment = await Comment.create({
      roomId,
      author: authorId,
      body,
      parentId,
      anchor: sanitizeAnchor(input.anchor),
      resolved: false,
      resolvedBy: null,
      resolvedAt: null,
    });
    return comment.toObject() as ICollabComment;
  }

  async function listCollabComments(
    roomId: string,
    options: { includeResolved?: boolean } = {},
  ): Promise<ICollabComment[]> {
    if (!isValidObjectIdString(roomId)) {
      return [];
    }
    const filter: FilterQuery<ICollabCommentDocument> = { roomId };
    if (options.includeResolved === false) {
      filter.resolved = { $ne: true };
    }
    return await Comment.find(filter)
      .sort({ createdAt: 1, _id: 1 })
      .limit(1000)
      .lean<ICollabComment[]>();
  }

  async function getCollabComment(
    roomId: string,
    commentId: string,
  ): Promise<ICollabComment | null> {
    if (!isValidObjectIdString(roomId) || !isValidObjectIdString(commentId)) {
      return null;
    }
    return await Comment.findOne({
      _id: new mongoose.Types.ObjectId(commentId),
      roomId,
    }).lean<ICollabComment>();
  }

  async function resolveCollabComment(
    roomId: string,
    commentId: string,
    userId: string,
    resolved = true,
  ): Promise<ICollabComment | null> {
    if (!isValidObjectIdString(roomId) || !isValidObjectIdString(commentId) || !userId) {
      return null;
    }
    const nextResolved = resolved !== false;
    return await Comment.findOneAndUpdate(
      { _id: new mongoose.Types.ObjectId(commentId), roomId },
      {
        $set: {
          resolved: nextResolved,
          resolvedBy: nextResolved ? userId : null,
          resolvedAt: nextResolved ? new Date() : null,
        },
      },
      { new: true },
    ).lean<ICollabComment>();
  }

  async function collectDescendantIds(roomId: string, rootId: string): Promise<string[]> {
    const ids = [rootId];
    let frontier = [rootId];
    while (frontier.length > 0) {
      const children = await Comment.find({ roomId, parentId: { $in: frontier } })
        .select('_id')
        .lean<Array<Pick<ICollabComment, '_id'>>>();
      const next: string[] = [];
      for (const child of children) {
        const childId = child._id != null ? String(child._id) : '';
        if (childId && !ids.includes(childId)) {
          ids.push(childId);
          next.push(childId);
        }
      }
      frontier = next;
    }
    return ids;
  }

  async function deleteCollabComment(
    roomId: string,
    commentId: string,
  ): Promise<DeleteCollabCommentResult> {
    if (!isValidObjectIdString(roomId) || !isValidObjectIdString(commentId)) {
      return { deletedIds: [], deletedCount: 0 };
    }
    const root = await Comment.findOne({
      _id: new mongoose.Types.ObjectId(commentId),
      roomId,
    })
      .select('_id')
      .lean<ICollabComment>();
    if (!root) {
      return { deletedIds: [], deletedCount: 0 };
    }
    const ids = await collectDescendantIds(roomId, commentId);
    const objectIds = ids
      .filter((id) => isValidObjectIdString(id))
      .map((id) => new mongoose.Types.ObjectId(id));
    const result = await Comment.deleteMany({ roomId, _id: { $in: objectIds } });
    return { deletedIds: ids, deletedCount: result.deletedCount ?? 0 };
  }

  async function updateCollabDraft(
    roomId: string,
    userId: string,
    input: UpdateCollabDraftInput,
  ): Promise<UpdateCollabDraftResult> {
    if (!isValidObjectIdString(roomId) || !userId) {
      return { status: 'not_found' };
    }
    const expectedRevision = Number.isFinite(input.expectedRevision)
      ? Math.max(0, Math.floor(input.expectedRevision))
      : -1;
    const content =
      typeof input.content === 'string' ? input.content.slice(0, MAX_COLLAB_DRAFT_LENGTH) : '';
    const now = new Date();
    const updated = await Room.findOneAndUpdate(
      {
        _id: new mongoose.Types.ObjectId(roomId),
        'draft.revision': expectedRevision,
      },
      {
        $set: {
          'draft.content': content,
          'draft.updatedBy': userId,
          'draft.updatedAt': now,
        },
        $inc: { 'draft.revision': 1 },
      },
      { new: true, runValidators: true },
    ).lean<ICollabRoom>();
    if (updated) {
      return { status: 'ok', room: updated };
    }
    const existing = await Room.findById(new mongoose.Types.ObjectId(roomId)).lean<ICollabRoom>();
    if (!existing) {
      return { status: 'not_found' };
    }
    return { status: 'conflict', room: existing };
  }

  async function upsertCollabPresence(
    roomId: string,
    userId: string,
    input: UpsertCollabPresenceInput,
  ): Promise<ICollabPresence> {
    if (!isValidObjectIdString(roomId) || !userId) {
      throw new Error('A valid room and user are required');
    }
    const now = new Date();
    const displayName =
      typeof input.displayName === 'string'
        ? input.displayName.trim().slice(0, MAX_COLLAB_DISPLAY_NAME_LENGTH)
        : '';
    const presence = await Presence.findOneAndUpdate(
      { roomId, userId },
      {
        $set: {
          displayName,
          status: sanitizePresenceStatus(input.status),
          anchor: sanitizePresenceAnchor(input.anchor),
          lastSeenAt: now,
        },
        $setOnInsert: { roomId, userId },
      },
      { new: true, upsert: true, runValidators: true },
    ).lean<ICollabPresence>();
    if (!presence) {
      throw new Error('Failed to update presence');
    }
    return presence;
  }

  async function listCollabPresence(
    roomId: string,
    options: ListCollabPresenceOptions = {},
  ): Promise<ICollabPresence[]> {
    if (!isValidObjectIdString(roomId)) {
      return [];
    }
    const staleAfterMs =
      Number.isFinite(options.staleAfterMs) && (options.staleAfterMs as number) > 0
        ? Math.min(Math.max(Math.floor(options.staleAfterMs as number), 1000), 3600000)
        : 60000;
    const cutoff = new Date(Date.now() - staleAfterMs);
    return await Presence.find({ roomId, lastSeenAt: { $gte: cutoff } })
      .sort({ lastSeenAt: -1, _id: -1 })
      .limit(200)
      .lean<ICollabPresence[]>();
  }

  async function deleteCollabPresence(roomId: string, userId: string): Promise<boolean> {
    if (!isValidObjectIdString(roomId) || !userId) {
      return false;
    }
    const result = await Presence.deleteOne({ roomId, userId });
    return (result.deletedCount ?? 0) > 0;
  }

  async function appendCollabActivity(
    roomId: string,
    actorId: string,
    type: string,
    payload: Record<string, unknown> = {},
  ): Promise<ICollabActivity | null> {
    if (!isValidObjectIdString(roomId) || !actorId) {
      return null;
    }
    const normalizedType =
      (typeof type === 'string' ? type.trim().slice(0, MAX_COLLAB_ACTIVITY_TYPE_LENGTH) : '') ||
      'activity';
    const safePayload = sanitizePayload(payload);
    const now = new Date();
    const room = await Room.findOneAndUpdate(
      { _id: new mongoose.Types.ObjectId(roomId) },
      { $inc: { eventSeq: 1 }, $set: { lastActivityAt: now } },
      { new: true },
    ).lean<ICollabRoom>();
    if (!room) {
      return null;
    }
    const activity = await Activity.create({
      roomId,
      seq: room.eventSeq,
      type: normalizedType,
      actor: actorId,
      payload: safePayload,
      createdAt: now,
    });
    return activity.toObject() as ICollabActivity;
  }

  async function listCollabActivity(
    roomId: string,
    options: ListCollabActivityOptions = {},
  ): Promise<ICollabActivity[]> {
    if (!isValidObjectIdString(roomId)) {
      return [];
    }
    const afterSeq =
      Number.isFinite(options.afterSeq) && (options.afterSeq as number) > 0
        ? Math.floor(options.afterSeq as number)
        : 0;
    const limit = clampLimit(options.limit, 100, 1000);
    return await Activity.find({ roomId, seq: { $gt: afterSeq } })
      .sort({ seq: 1 })
      .limit(limit)
      .lean<ICollabActivity[]>();
  }

  return {
    createCollabRoom,
    getCollabRoomForUser,
    listCollabRooms,
    addCollabMember,
    removeCollabMember,
    updateCollabRoom,
    deleteCollabRoom,
    createCollabComment,
    listCollabComments,
    getCollabComment,
    resolveCollabComment,
    deleteCollabComment,
    updateCollabDraft,
    upsertCollabPresence,
    listCollabPresence,
    deleteCollabPresence,
    appendCollabActivity,
    listCollabActivity,
  };
}
