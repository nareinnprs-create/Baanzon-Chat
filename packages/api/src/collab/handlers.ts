import { logger } from '@librechat/data-schemas';
import type { Response } from 'express';
import type {
  CollabActivityDTO,
  CollabAnchorRecord,
  CollabDraftDTO,
  CollabHandlerDeps,
  CollabHandlers,
  CollabMemberDTO,
  CollabMemberRole,
  CollabPresenceDTO,
  CollabPresenceStatus,
  CollabRequest,
  CollabRole,
  CollabRoomDTO,
  CollabRoomRecord,
  CreateCollabRoomRequest,
  InviteCollabMemberRequest,
  UpsertCollabPresenceRequest,
} from './types';
import {
  activityToStreamEvent,
  presenceToStreamEvent,
  serializeActivity,
  serializeComment,
  serializeDraft,
  serializePresence,
  serializeRoom,
} from './serialize';
import {
  canDeleteComment,
  canManageMembers,
  isMemberRole,
  resolveCollabRole,
  roleAtLeast,
} from './access';
import { matchesTenant } from '../organizations/access';

const ROOM_NOT_FOUND = 'Room not found';
const COMMENT_NOT_FOUND = 'Comment not found';
const INSUFFICIENT_PERMISSIONS = 'Insufficient permissions';
const USER_NOT_FOUND = 'User not found';

/** Mirrors the bounds in packages/data-schemas/src/types/collab.ts. */
const MAX_ROOM_NAME = 120;
const MAX_ROOM_DESCRIPTION = 1000;
const MAX_COMMENT_BODY = 4000;
const MAX_DRAFT_LENGTH = 100000;
const MAX_ANCHOR_EXCERPT = 500;
const MAX_LINKED_ID = 128;
const MAX_MEMBERS = 200;
const MAX_ACTIVITY_KIND = 64;
const MAX_ACTIVITY_PAYLOAD_BYTES = 16384;
const MAX_DISPLAY_NAME = 120;
const PRESENCE_TTL_MS = 60_000;
const PRESENCE_STATUSES: readonly CollabPresenceStatus[] = ['active', 'typing', 'editing', 'idle'];

type ParsedValue<T> = { value: T } | { error: string };

function getUserId(req: CollabRequest): string {
  return req.user?.id ?? req.user?._id?.toString() ?? '';
}

function getTenantId(req: CollabRequest): string | undefined {
  return req.tenantId ?? req.user?.tenantId;
}

function queryString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function parseLimit(value: unknown, fallback: number, max: number): number {
  if (value == null || value === '') {
    return fallback;
  }
  const parsed = typeof value === 'number' ? value : Number.parseInt(String(value), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return Math.min(Math.floor(parsed), max);
}

function parseOptionalLinkedId(value: unknown, field: string): ParsedValue<string | null> {
  if (value === undefined || value === null || value === '') {
    return { value: null };
  }
  if (typeof value !== 'string') {
    return { error: `${field} must be a string` };
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return { value: null };
  }
  if (trimmed.length > MAX_LINKED_ID) {
    return { error: `${field} is too long` };
  }
  return { value: trimmed };
}

function parseAnchor(value: unknown): ParsedValue<CollabAnchorRecord | null> {
  if (value === undefined || value === null) {
    return { value: null };
  }
  if (typeof value !== 'object' || Array.isArray(value)) {
    return { error: 'anchor must be an object' };
  }
  const raw = value as Record<string, unknown>;
  if (raw.kind !== 'message' && raw.kind !== 'block') {
    return { error: 'anchor.kind must be message or block' };
  }
  const targetKey = raw.kind === 'message' ? 'messageId' : 'blockId';
  const target = raw[targetKey];
  if (typeof target !== 'string' || target.trim() === '') {
    return { error: `anchor.${targetKey} is required` };
  }
  const targetId = target.trim();
  if (targetId.length > MAX_LINKED_ID) {
    return { error: `anchor.${targetKey} is too long` };
  }
  let excerpt: string | undefined;
  if (raw.excerpt !== undefined && raw.excerpt !== null) {
    if (typeof raw.excerpt !== 'string') {
      return { error: 'anchor.excerpt must be a string' };
    }
    excerpt = raw.excerpt.trim();
    if (excerpt.length > MAX_ANCHOR_EXCERPT) {
      return { error: 'anchor.excerpt is too long' };
    }
  }
  return {
    value: {
      kind: raw.kind,
      [targetKey]: targetId,
      ...(excerpt ? { excerpt } : {}),
    },
  };
}

function parsePresenceAnchor(
  value: unknown,
): ParsedValue<{ messageId?: string; blockId?: string } | null> {
  if (value === undefined || value === null) {
    return { value: null };
  }
  if (typeof value !== 'object' || Array.isArray(value)) {
    return { error: 'anchor must be an object' };
  }
  const raw = value as Record<string, unknown>;
  const result: { messageId?: string; blockId?: string } = {};
  for (const key of ['messageId', 'blockId'] as const) {
    const field = raw[key];
    if (field === undefined || field === null || field === '') {
      continue;
    }
    if (typeof field !== 'string') {
      return { error: `anchor.${key} must be a string` };
    }
    const trimmed = field.trim();
    if (!trimmed) {
      continue;
    }
    if (trimmed.length > MAX_LINKED_ID) {
      return { error: `anchor.${key} is too long` };
    }
    result[key] = trimmed;
  }
  return { value: Object.keys(result).length > 0 ? result : null };
}

function parseMembers(value: unknown): ParsedValue<CreateCollabRoomRequest['members']> {
  if (value === undefined || value === null) {
    return { value: [] };
  }
  if (!Array.isArray(value)) {
    return { error: 'members must be an array' };
  }
  if (value.length > MAX_MEMBERS) {
    return { error: `members must contain at most ${MAX_MEMBERS} entries` };
  }
  const members: Array<{ userId: string; role: CollabMemberRole }> = [];
  for (const entry of value) {
    if (entry == null || typeof entry !== 'object' || Array.isArray(entry)) {
      return { error: 'members entries must be objects' };
    }
    const raw = entry as Record<string, unknown>;
    if (typeof raw.userId !== 'string' || raw.userId.trim() === '') {
      return { error: 'members entries require a userId' };
    }
    const userId = raw.userId.trim();
    if (userId.length > MAX_LINKED_ID) {
      return { error: 'member userId is too long' };
    }
    if (raw.role !== undefined && !isMemberRole(raw.role)) {
      return { error: 'member role must be viewer, commenter or editor' };
    }
    members.push({ userId, role: raw.role === undefined ? 'viewer' : raw.role });
  }
  return { value: members };
}

function parseRoomCreateInput(
  body: Record<string, unknown> | undefined,
): ParsedValue<CreateCollabRoomRequest> {
  const name = typeof body?.name === 'string' ? body.name.trim() : '';
  if (!name) {
    return { error: 'name is required' };
  }
  if (name.length > MAX_ROOM_NAME) {
    return { error: `name must be at most ${MAX_ROOM_NAME} characters` };
  }
  let description = '';
  if (body?.description !== undefined && body.description !== null) {
    if (typeof body.description !== 'string') {
      return { error: 'description must be a string' };
    }
    description = body.description.trim();
    if (description.length > MAX_ROOM_DESCRIPTION) {
      return { error: `description must be at most ${MAX_ROOM_DESCRIPTION} characters` };
    }
  }
  const conversationId = parseOptionalLinkedId(body?.conversationId, 'conversationId');
  if ('error' in conversationId) {
    return conversationId;
  }
  const projectId = parseOptionalLinkedId(body?.projectId, 'projectId');
  if ('error' in projectId) {
    return projectId;
  }
  const workspaceId = parseOptionalLinkedId(body?.workspaceId, 'workspaceId');
  if ('error' in workspaceId) {
    return workspaceId;
  }
  const members = parseMembers(body?.members);
  if ('error' in members) {
    return members;
  }
  return {
    value: {
      name,
      description,
      conversationId: conversationId.value,
      projectId: projectId.value,
      workspaceId: workspaceId.value,
      members: members.value,
    },
  };
}

function parseLastEventId(req: CollabRequest): number | null {
  const header = req.headers?.['last-event-id'];
  const rawHeader = Array.isArray(header) ? header[0] : header;
  const raw =
    rawHeader != null && rawHeader !== '' ? rawHeader : queryString(req.query?.lastEventId);
  if (raw === '') {
    return null;
  }
  if (!/^\d+$/.test(raw)) {
    return null;
  }
  const parsed = Number.parseInt(raw, 10);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

export function createCollabHandlers(deps: CollabHandlerDeps): CollabHandlers {
  async function serializeRoomDetail(
    room: CollabRoomRecord,
    role: CollabRole,
    req?: CollabRequest,
  ): Promise<CollabRoomDTO> {
    const base = serializeRoom(room, role);
    if (typeof deps.findUserById !== 'function') {
      return base;
    }
    const members: CollabMemberDTO[] = await Promise.all(
      base.members.map(async (member) => {
        try {
          const user = await deps.findUserById?.(member.userId, req ? getTenantId(req) : undefined);
          if (!user) {
            return member;
          }
          return {
            ...member,
            ...(user.name != null ? { name: user.name } : {}),
            ...(user.email != null ? { email: user.email } : {}),
          };
        } catch {
          return member;
        }
      }),
    );
    return { ...base, members };
  }

  async function resolveAccess(
    req: CollabRequest,
    res: Response,
  ): Promise<{ room: CollabRoomRecord; role: CollabRole; userId: string } | null> {
    const userId = getUserId(req);
    if (!userId) {
      res.status(401).json({ error: 'Authentication required' });
      return null;
    }
    const roomId = req.params?.roomId;
    if (!roomId) {
      res.status(404).json({ error: ROOM_NOT_FOUND });
      return null;
    }
    try {
      const room = await deps.getCollabRoomForUser(roomId, userId);
      if (!room || !matchesTenant(room.tenantId, getTenantId(req))) {
        res.status(404).json({ error: ROOM_NOT_FOUND });
        return null;
      }
      const role = resolveCollabRole(room, userId);
      if (!role) {
        res.status(404).json({ error: ROOM_NOT_FOUND });
        return null;
      }
      return { room, role, userId };
    } catch (error) {
      logger.error('[collab] Error resolving room access', error);
      res.status(500).json({ error: 'Error loading room' });
      return null;
    }
  }

  function requireRole(role: CollabRole, minimum: CollabRole, res: Response): boolean {
    if (!roleAtLeast(role, minimum)) {
      res.status(403).json({ error: INSUFFICIENT_PERMISSIONS });
      return false;
    }
    return true;
  }

  async function recordEvent(
    roomId: string,
    actorId: string,
    type: string,
    payload: Record<string, unknown>,
  ): Promise<CollabActivityDTO | null> {
    try {
      const activity = await deps.appendCollabActivity(roomId, actorId, type, payload);
      if (!activity) {
        return null;
      }
      deps.hub.publish(roomId, activityToStreamEvent(activity));
      return serializeActivity(activity);
    } catch (error) {
      logger.error('[collab] Error recording room event', error);
      return null;
    }
  }

  async function assertLinkedAccess(
    kind: 'project' | 'conversation' | 'workspace',
    id: string,
    userId: string,
    res: Response,
  ): Promise<boolean> {
    let guard = deps.assertWorkspaceAccess;
    if (kind === 'project') {
      guard = deps.assertProjectAccess;
    } else if (kind === 'conversation') {
      guard = deps.assertConversationAccess;
    }
    if (typeof guard !== 'function') {
      logger.error(`[collab] No ${kind} access check is wired; refusing the write`);
      res.status(403).json({ error: INSUFFICIENT_PERMISSIONS });
      return false;
    }
    try {
      await guard(id, userId);
      return true;
    } catch (error) {
      logger.warn(`[collab] ${kind} access denied`, error);
      res.status(403).json({ error: INSUFFICIENT_PERMISSIONS });
      return false;
    }
  }

  async function createRoom(req: CollabRequest, res: Response): Promise<Response> {
    const userId = getUserId(req);
    if (!userId) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    const parsed = parseRoomCreateInput(req.body as Record<string, unknown> | undefined);
    if ('error' in parsed) {
      return res.status(400).json({ error: parsed.error });
    }
    const input = parsed.value;
    if (input.workspaceId) {
      const allowed = await assertLinkedAccess('workspace', input.workspaceId, userId, res);
      if (!allowed) {
        return res;
      }
    }
    if (input.projectId) {
      const allowed = await assertLinkedAccess('project', input.projectId, userId, res);
      if (!allowed) {
        return res;
      }
    }
    if (input.conversationId) {
      const allowed = await assertLinkedAccess('conversation', input.conversationId, userId, res);
      if (!allowed) {
        return res;
      }
    }
    try {
      const room = await deps.createCollabRoom(userId, input);
      return res.status(201).json({ room: await serializeRoomDetail(room, 'owner') });
    } catch (error) {
      logger.error('[collab] Error creating room', error);
      return res.status(500).json({ error: 'Error creating room' });
    }
  }

  async function listRooms(req: CollabRequest, res: Response): Promise<Response> {
    const userId = getUserId(req);
    if (!userId) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    const projectId = queryString(req.query?.projectId);
    const conversationId = queryString(req.query?.conversationId);
    const limit = parseLimit(req.query?.limit, 50, 100);
    try {
      const rooms = await deps.listCollabRooms(userId, {
        projectId: projectId || null,
        conversationId: conversationId || null,
        limit,
      });
      const tenantId = getTenantId(req);
      const visible = rooms
        .filter((room) => matchesTenant(room.tenantId, tenantId))
        .map((room) => {
          const role = resolveCollabRole(room, userId);
          return role ? serializeRoom(room, role) : null;
        })
        .filter((room): room is CollabRoomDTO => room != null);
      return res.status(200).json({ rooms: visible });
    } catch (error) {
      logger.error('[collab] Error listing rooms', error);
      return res.status(500).json({ error: 'Error listing rooms' });
    }
  }

  async function getRoom(req: CollabRequest, res: Response): Promise<Response> {
    const access = await resolveAccess(req, res);
    if (!access) {
      return res;
    }
    try {
      const presence = await deps.listCollabPresence(req.params.roomId, {
        staleAfterMs: PRESENCE_TTL_MS,
      });
      return res.status(200).json({
        room: await serializeRoomDetail(access.room, access.role, req),
        presence: presence.map(serializePresence),
      });
    } catch (error) {
      logger.error('[collab] Error loading room', error);
      return res.status(500).json({ error: 'Error loading room' });
    }
  }

  async function listComments(req: CollabRequest, res: Response): Promise<Response> {
    const access = await resolveAccess(req, res);
    if (!access) {
      return res;
    }
    try {
      const includeResolved = req.query?.includeResolved !== 'false';
      const comments = await deps.listCollabComments(req.params.roomId, { includeResolved });
      return res.status(200).json({ comments: comments.map(serializeComment) });
    } catch (error) {
      logger.error('[collab] Error listing comments', error);
      return res.status(500).json({ error: 'Error listing comments' });
    }
  }

  async function addComment(req: CollabRequest, res: Response): Promise<Response> {
    const access = await resolveAccess(req, res);
    if (!access) {
      return res;
    }
    if (!requireRole(access.role, 'commenter', res)) {
      return res;
    }
    const body = typeof req.body?.body === 'string' ? req.body.body.trim() : '';
    if (!body) {
      return res.status(400).json({ error: 'body is required' });
    }
    if (body.length > MAX_COMMENT_BODY) {
      return res.status(400).json({ error: `body must be at most ${MAX_COMMENT_BODY} characters` });
    }
    let parentId: string | null = null;
    if (
      req.body?.parentId !== undefined &&
      req.body?.parentId !== null &&
      req.body.parentId !== ''
    ) {
      if (typeof req.body.parentId !== 'string') {
        return res.status(400).json({ error: 'parentId must be a string' });
      }
      parentId = req.body.parentId.trim();
      if (!parentId || parentId.length > MAX_LINKED_ID) {
        return res.status(400).json({ error: 'parentId is invalid' });
      }
    }
    const anchor = parseAnchor(req.body?.anchor);
    if ('error' in anchor) {
      return res.status(400).json({ error: anchor.error });
    }
    try {
      const comment = await deps.createCollabComment(req.params.roomId, access.userId, {
        body,
        parentId,
        anchor: anchor.value,
      });
      const dto = serializeComment(comment);
      await recordEvent(req.params.roomId, access.userId, 'comment.created', { comment: dto });
      return res.status(201).json({ comment: dto });
    } catch (error) {
      if (error instanceof Error && error.message === 'Parent comment not found') {
        return res.status(400).json({ error: error.message });
      }
      logger.error('[collab] Error adding comment', error);
      return res.status(500).json({ error: 'Error adding comment' });
    }
  }

  async function resolveComment(req: CollabRequest, res: Response): Promise<Response> {
    const access = await resolveAccess(req, res);
    if (!access) {
      return res;
    }
    if (!requireRole(access.role, 'commenter', res)) {
      return res;
    }
    const commentId = req.params.commentId;
    if (!commentId) {
      return res.status(404).json({ error: COMMENT_NOT_FOUND });
    }
    const resolved = req.body?.resolved !== false;
    try {
      const comment = await deps.resolveCollabComment(
        req.params.roomId,
        commentId,
        access.userId,
        resolved,
      );
      if (!comment) {
        return res.status(404).json({ error: COMMENT_NOT_FOUND });
      }
      const dto = serializeComment(comment);
      await recordEvent(req.params.roomId, access.userId, 'comment.resolved', {
        comment: dto,
        resolved,
      });
      return res.status(200).json({ comment: dto });
    } catch (error) {
      logger.error('[collab] Error resolving comment', error);
      return res.status(500).json({ error: 'Error resolving comment' });
    }
  }

  async function deleteComment(req: CollabRequest, res: Response): Promise<Response> {
    const access = await resolveAccess(req, res);
    if (!access) {
      return res;
    }
    const commentId = req.params.commentId;
    if (!commentId) {
      return res.status(404).json({ error: COMMENT_NOT_FOUND });
    }
    try {
      const comment = await deps.getCollabComment(req.params.roomId, commentId);
      if (!comment) {
        return res.status(404).json({ error: COMMENT_NOT_FOUND });
      }
      if (!canDeleteComment(access.role, access.userId, comment.author)) {
        return res.status(403).json({ error: INSUFFICIENT_PERMISSIONS });
      }
      const result = await deps.deleteCollabComment(req.params.roomId, commentId);
      if (result.deletedCount === 0) {
        return res.status(404).json({ error: COMMENT_NOT_FOUND });
      }
      await recordEvent(req.params.roomId, access.userId, 'comment.deleted', {
        commentId,
        deletedIds: result.deletedIds,
      });
      return res.status(200).json({ deleted: true, deletedIds: result.deletedIds });
    } catch (error) {
      logger.error('[collab] Error deleting comment', error);
      return res.status(500).json({ error: 'Error deleting comment' });
    }
  }

  async function getDraft(req: CollabRequest, res: Response): Promise<Response> {
    const access = await resolveAccess(req, res);
    if (!access) {
      return res;
    }
    return res.status(200).json({ draft: serializeDraft(access.room.draft) });
  }

  async function updateDraft(req: CollabRequest, res: Response): Promise<Response> {
    const access = await resolveAccess(req, res);
    if (!access) {
      return res;
    }
    if (!requireRole(access.role, 'editor', res)) {
      return res;
    }
    if (typeof req.body?.content !== 'string') {
      return res.status(400).json({ error: 'content must be a string' });
    }
    const content: string = req.body.content;
    if (content.length > MAX_DRAFT_LENGTH) {
      return res
        .status(400)
        .json({ error: `content must be at most ${MAX_DRAFT_LENGTH} characters` });
    }
    const expectedRevision = req.body?.expectedRevision;
    if (
      typeof expectedRevision !== 'number' ||
      !Number.isInteger(expectedRevision) ||
      expectedRevision < 0
    ) {
      return res.status(400).json({ error: 'expectedRevision must be a non-negative integer' });
    }
    try {
      const result = await deps.updateCollabDraft(req.params.roomId, access.userId, {
        content,
        expectedRevision,
      });
      if (result.status === 'not_found') {
        return res.status(404).json({ error: ROOM_NOT_FOUND });
      }
      if (result.status === 'conflict') {
        return res.status(409).json({
          error: 'Draft revision conflict',
          code: 'DRAFT_CONFLICT',
          draft: serializeDraft(result.room.draft),
        });
      }
      const draft: CollabDraftDTO = serializeDraft(result.room.draft);
      await recordEvent(req.params.roomId, access.userId, 'draft.updated', { draft });
      return res.status(200).json({ draft });
    } catch (error) {
      logger.error('[collab] Error updating draft', error);
      return res.status(500).json({ error: 'Error updating draft' });
    }
  }

  async function postActivity(req: CollabRequest, res: Response): Promise<Response> {
    const access = await resolveAccess(req, res);
    if (!access) {
      return res;
    }
    if (!requireRole(access.role, 'commenter', res)) {
      return res;
    }
    const kind = typeof req.body?.kind === 'string' ? req.body.kind.trim() : '';
    if (!kind) {
      return res.status(400).json({ error: 'kind is required' });
    }
    if (kind.length > MAX_ACTIVITY_KIND) {
      return res
        .status(400)
        .json({ error: `kind must be at most ${MAX_ACTIVITY_KIND} characters` });
    }
    let data: Record<string, unknown> | undefined;
    if (req.body?.data !== undefined && req.body?.data !== null) {
      if (typeof req.body.data !== 'object' || Array.isArray(req.body.data)) {
        return res.status(400).json({ error: 'data must be an object' });
      }
      try {
        if (JSON.stringify(req.body.data).length > MAX_ACTIVITY_PAYLOAD_BYTES) {
          return res.status(400).json({ error: 'data is too large' });
        }
      } catch {
        return res.status(400).json({ error: 'data must be JSON-serializable' });
      }
      data = req.body.data as Record<string, unknown>;
    }
    try {
      const activity = await deps.appendCollabActivity(
        req.params.roomId,
        access.userId,
        'activity',
        { kind, ...(data ? { data } : {}) },
      );
      if (!activity) {
        return res.status(404).json({ error: ROOM_NOT_FOUND });
      }
      const dto = serializeActivity(activity);
      deps.hub.publish(req.params.roomId, activityToStreamEvent(activity));
      return res.status(201).json({ event: dto });
    } catch (error) {
      logger.error('[collab] Error posting activity', error);
      return res.status(500).json({ error: 'Error posting activity' });
    }
  }

  async function listActivity(req: CollabRequest, res: Response): Promise<Response> {
    const access = await resolveAccess(req, res);
    if (!access) {
      return res;
    }
    const rawAfter = req.query?.afterSeq;
    let afterSeq = 0;
    if (rawAfter != null && rawAfter !== '') {
      const parsed = Number.parseInt(String(rawAfter), 10);
      if (Number.isFinite(parsed) && parsed > 0) {
        afterSeq = Math.floor(parsed);
      }
    }
    const limit = parseLimit(req.query?.limit, 100, 500);
    try {
      const events = await deps.listCollabActivity(req.params.roomId, { afterSeq, limit });
      const lastSeq = events.length > 0 ? events[events.length - 1].seq : afterSeq;
      return res.status(200).json({
        events: events.map(serializeActivity),
        lastSeq,
        roomSeq: access.room.eventSeq ?? lastSeq,
      });
    } catch (error) {
      logger.error('[collab] Error listing activity', error);
      return res.status(500).json({ error: 'Error listing activity' });
    }
  }

  async function updatePresence(req: CollabRequest, res: Response): Promise<Response> {
    const access = await resolveAccess(req, res);
    if (!access) {
      return res;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const input: UpsertCollabPresenceRequest = {};
    if (body.status !== undefined) {
      if (!PRESENCE_STATUSES.includes(body.status as CollabPresenceStatus)) {
        return res.status(400).json({ error: 'Invalid presence status' });
      }
      input.status = body.status as CollabPresenceStatus;
    }
    if (body.displayName !== undefined && body.displayName !== null) {
      if (typeof body.displayName !== 'string') {
        return res.status(400).json({ error: 'displayName must be a string' });
      }
      input.displayName = body.displayName.trim().slice(0, MAX_DISPLAY_NAME);
    } else if (typeof req.user?.name === 'string') {
      input.displayName = req.user.name.slice(0, MAX_DISPLAY_NAME);
    }
    const anchor = parsePresenceAnchor(body.anchor);
    if ('error' in anchor) {
      return res.status(400).json({ error: anchor.error });
    }
    input.anchor = anchor.value;
    try {
      const presence = await deps.upsertCollabPresence(req.params.roomId, access.userId, input);
      deps.hub.publish(req.params.roomId, presenceToStreamEvent(req.params.roomId, presence));
      const dto: CollabPresenceDTO = serializePresence(presence);
      return res.status(200).json({ presence: dto });
    } catch (error) {
      logger.error('[collab] Error updating presence', error);
      return res.status(500).json({ error: 'Error updating presence' });
    }
  }

  async function leaveRoom(req: CollabRequest, res: Response): Promise<Response> {
    const access = await resolveAccess(req, res);
    if (!access) {
      return res;
    }
    try {
      const deleted = await deps.deleteCollabPresence(req.params.roomId, access.userId);
      deps.hub.publish(
        req.params.roomId,
        presenceToStreamEvent(
          req.params.roomId,
          {
            roomId: req.params.roomId,
            userId: access.userId,
            status: 'idle',
            lastSeenAt: new Date(),
          },
          'presence.left',
        ),
      );
      return res.status(200).json({ left: deleted });
    } catch (error) {
      logger.error('[collab] Error leaving room', error);
      return res.status(500).json({ error: 'Error leaving room' });
    }
  }

  async function resolveInviteTarget(
    body: InviteCollabMemberRequest,
    res: Response,
    req?: CollabRequest,
  ): Promise<string | null> {
    const userId = typeof body.userId === 'string' ? body.userId.trim() : '';
    const tenantId = req ? getTenantId(req) : undefined;
    if (userId) {
      if (typeof deps.findUserById === 'function') {
        try {
          const user = await deps.findUserById(userId, tenantId);
          if (!user) {
            res.status(404).json({ error: USER_NOT_FOUND });
            return null;
          }
          return String(user.id);
        } catch (error) {
          logger.error('[collab] Error looking up user', error);
          res.status(500).json({ error: 'Error looking up user' });
          return null;
        }
      }
      return userId;
    }
    const query =
      (typeof body.user === 'string' && body.user.trim()) ||
      (typeof body.email === 'string' && body.email.trim()) ||
      (typeof body.username === 'string' && body.username.trim()) ||
      '';
    if (!query) {
      res.status(400).json({ error: 'user (email or username) or userId is required' });
      return null;
    }
    if (typeof deps.findUserByEmailOrUsername !== 'function') {
      res.status(501).json({ error: 'Member invitations are not configured' });
      return null;
    }
    try {
      const target = await deps.findUserByEmailOrUsername(query, tenantId);
      if (!target) {
        res.status(404).json({ error: USER_NOT_FOUND });
        return null;
      }
      return String(target.id);
    } catch (error) {
      logger.error('[collab] Error looking up user', error);
      res.status(500).json({ error: 'Error looking up user' });
      return null;
    }
  }

  async function inviteMember(req: CollabRequest, res: Response): Promise<Response> {
    const access = await resolveAccess(req, res);
    if (!access) {
      return res;
    }
    if (!canManageMembers(access.role)) {
      return res.status(403).json({ error: INSUFFICIENT_PERMISSIONS });
    }
    const body = (req.body ?? {}) as InviteCollabMemberRequest;
    if (body.role !== undefined && !isMemberRole(body.role)) {
      return res.status(400).json({ error: 'role must be viewer, commenter or editor' });
    }
    const role: CollabMemberRole = body.role ?? 'viewer';
    const targetId = await resolveInviteTarget(body, res, req);
    if (!targetId) {
      return res;
    }
    if (targetId === access.room.owner || targetId === access.userId) {
      return res.status(400).json({ error: 'The owner is already in the room' });
    }
    try {
      const room = await deps.addCollabMember(req.params.roomId, access.userId, targetId, role);
      if (!room) {
        return res.status(404).json({ error: ROOM_NOT_FOUND });
      }
      const dto = await serializeRoomDetail(room, 'owner');
      await recordEvent(req.params.roomId, access.userId, 'member.added', {
        userId: targetId,
        role,
        members: dto.members,
      });
      return res.status(201).json({ room: dto, members: dto.members });
    } catch (error) {
      logger.error('[collab] Error inviting member', error);
      return res.status(500).json({ error: 'Error inviting member' });
    }
  }

  async function removeMember(req: CollabRequest, res: Response): Promise<Response> {
    const access = await resolveAccess(req, res);
    if (!access) {
      return res;
    }
    if (!canManageMembers(access.role)) {
      return res.status(403).json({ error: INSUFFICIENT_PERMISSIONS });
    }
    const targetId = req.params.userId;
    if (!targetId) {
      return res.status(404).json({ error: USER_NOT_FOUND });
    }
    if (targetId === access.room.owner) {
      return res.status(400).json({ error: 'The owner cannot be removed' });
    }
    try {
      const room = await deps.removeCollabMember(req.params.roomId, access.userId, targetId);
      if (!room) {
        return res.status(404).json({ error: ROOM_NOT_FOUND });
      }
      const dto = await serializeRoomDetail(room, 'owner');
      await recordEvent(req.params.roomId, access.userId, 'member.removed', {
        userId: targetId,
        members: dto.members,
      });
      return res.status(200).json({ room: dto, members: dto.members });
    } catch (error) {
      logger.error('[collab] Error removing member', error);
      return res.status(500).json({ error: 'Error removing member' });
    }
  }

  async function updateRoom(req: CollabRequest, res: Response): Promise<Response> {
    const access = await resolveAccess(req, res);
    if (!access) {
      return res;
    }
    if (!canManageMembers(access.role)) {
      return res.status(403).json({ error: INSUFFICIENT_PERMISSIONS });
    }
    if (typeof deps.updateCollabRoom !== 'function') {
      return res.status(501).json({ error: 'Room updates are not configured' });
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const patch: { name?: string; description?: string } = {};
    if (body.name !== undefined) {
      if (typeof body.name !== 'string' || body.name.trim() === '') {
        return res.status(400).json({ error: 'name must be a non-empty string' });
      }
      const name = body.name.trim();
      if (name.length > MAX_ROOM_NAME) {
        return res.status(400).json({ error: `name must be at most ${MAX_ROOM_NAME} characters` });
      }
      patch.name = name;
    }
    if (body.description !== undefined) {
      if (body.description !== null && typeof body.description !== 'string') {
        return res.status(400).json({ error: 'description must be a string' });
      }
      const description = body.description == null ? '' : body.description.trim();
      if (description.length > MAX_ROOM_DESCRIPTION) {
        return res
          .status(400)
          .json({ error: `description must be at most ${MAX_ROOM_DESCRIPTION} characters` });
      }
      patch.description = description;
    }
    if (Object.keys(patch).length === 0) {
      return res.status(400).json({ error: 'No updatable fields provided' });
    }
    try {
      const room = await deps.updateCollabRoom(req.params.roomId, access.userId, patch);
      if (!room) {
        return res.status(404).json({ error: ROOM_NOT_FOUND });
      }
      const dto = await serializeRoomDetail(room, 'owner', req);
      await recordEvent(req.params.roomId, access.userId, 'room.updated', { room: dto });
      return res.status(200).json({ room: dto });
    } catch (error) {
      logger.error('[collab] Error updating room', error);
      return res.status(500).json({ error: 'Error updating room' });
    }
  }

  async function deleteRoom(req: CollabRequest, res: Response): Promise<Response> {
    const access = await resolveAccess(req, res);
    if (!access) {
      return res;
    }
    if (!canManageMembers(access.role)) {
      return res.status(403).json({ error: INSUFFICIENT_PERMISSIONS });
    }
    if (typeof deps.deleteCollabRoom !== 'function') {
      return res.status(501).json({ error: 'Room deletion is not configured' });
    }
    try {
      const deleted = await deps.deleteCollabRoom(req.params.roomId, access.userId);
      if (!deleted) {
        return res.status(404).json({ error: ROOM_NOT_FOUND });
      }
      return res.status(200).json({ deleted: true });
    } catch (error) {
      logger.error('[collab] Error deleting room', error);
      return res.status(500).json({ error: 'Error deleting room' });
    }
  }

  async function streamEvents(req: CollabRequest, res: Response): Promise<Response | void> {
    const userId = getUserId(req);
    if (!userId) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    const roomId = req.params?.roomId;
    if (!roomId) {
      return res.status(404).json({ error: ROOM_NOT_FOUND });
    }
    let room: CollabRoomRecord | null;
    try {
      room = await deps.getCollabRoomForUser(roomId, userId);
    } catch (error) {
      logger.error('[collab] Error loading room for stream', error);
      return res.status(500).json({ error: 'Failed to open collaboration stream' });
    }
    if (!room || !matchesTenant(room.tenantId, getTenantId(req))) {
      return res.status(404).json({ error: ROOM_NOT_FOUND });
    }
    if (!resolveCollabRole(room, userId)) {
      return res.status(404).json({ error: ROOM_NOT_FOUND });
    }
    const requestedSeq = parseLastEventId(req);
    const lastSeq = requestedSeq == null ? (room.eventSeq ?? 0) : requestedSeq;
    try {
      await deps.hub.subscribe({
        roomId,
        userId,
        res,
        lastSeq,
        loadMissed: async (afterSeq) => {
          const events = await deps.listCollabActivity(roomId, { afterSeq, limit: 1000 });
          return events.map(activityToStreamEvent);
        },
      });
      return undefined;
    } catch (error) {
      logger.error('[collab] Error opening collaboration stream', error);
      if (!res.headersSent) {
        return res.status(500).json({ error: 'Failed to open collaboration stream' });
      }
      res.end();
      return undefined;
    }
  }

  return {
    createRoom,
    listRooms,
    getRoom,
    listComments,
    addComment,
    resolveComment,
    deleteComment,
    getDraft,
    updateDraft,
    postActivity,
    listActivity,
    updatePresence,
    leaveRoom,
    inviteMember,
    removeMember,
    updateRoom,
    deleteRoom,
    streamEvents,
  };
}
