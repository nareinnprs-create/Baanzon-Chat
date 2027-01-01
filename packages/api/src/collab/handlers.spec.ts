import type { Response } from 'express';
import type {
  CollabActivityRecord,
  CollabCommentRecord,
  CollabHandlerDeps,
  CollabPresenceRecord,
  CollabRequest,
  CollabRoomRecord,
} from './types';
import type { CollabStreamHub } from './events';
import { createCollabHandlers } from './handlers';

const OWNER = 'user-owner';
const EDITOR = 'user-editor';
const COMMENTER = 'user-commenter';
const VIEWER = 'user-viewer';
const OUTSIDER = 'user-outsider';
const ROOM_ID = '507f1f77bcf86cd799439011';
const COMMENT_ID = '507f1f77bcf86cd799439022';
const TENANT = 'tenant-1';

function mockResponse() {
  const state = {
    statusCode: 200,
    body: undefined as Record<string, unknown> | undefined,
    headersSent: false,
    ended: false,
  };
  const res = {
    status(code: number) {
      state.statusCode = code;
      return res;
    },
    json(value: Record<string, unknown>) {
      state.body = value;
      state.headersSent = true;
      return res;
    },
    end() {
      state.ended = true;
      state.headersSent = true;
      return res;
    },
  };
  return { res: res as unknown as Response, state };
}

function request(overrides: Record<string, unknown> = {}): CollabRequest {
  return {
    user: { id: OWNER, name: 'Owner' },
    headers: {},
    params: {},
    query: {},
    body: {},
    ...overrides,
  } as unknown as CollabRequest;
}

function room(overrides: Partial<CollabRoomRecord> = {}): CollabRoomRecord {
  return {
    _id: ROOM_ID,
    name: 'Launch room',
    description: 'Coordinate launch',
    conversationId: 'convo-1',
    projectId: null,
    workspaceId: null,
    owner: OWNER,
    members: [
      { userId: EDITOR, role: 'editor' },
      { userId: COMMENTER, role: 'commenter' },
      { userId: VIEWER, role: 'viewer' },
    ],
    draft: { content: 'v1', revision: 2, updatedBy: EDITOR, updatedAt: '2026-01-01T00:00:00.000Z' },
    eventSeq: 5,
    lastActivityAt: '2026-01-01T00:00:00.000Z',
    tenantId: TENANT,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function comment(overrides: Partial<CollabCommentRecord> = {}): CollabCommentRecord {
  return {
    _id: COMMENT_ID,
    roomId: ROOM_ID,
    author: COMMENTER,
    body: 'Looks good',
    parentId: null,
    anchor: { kind: 'message', messageId: 'msg-1' },
    resolved: false,
    resolvedBy: null,
    resolvedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function activity(seq = 6): CollabActivityRecord {
  return {
    _id: `activity-${seq}`,
    roomId: ROOM_ID,
    seq,
    type: 'comment.created',
    actor: COMMENTER,
    payload: { commentId: COMMENT_ID },
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

function hub(): jest.Mocked<CollabStreamHub> {
  return {
    subscribe: jest.fn().mockResolvedValue(undefined),
    publish: jest.fn(),
    connectionCount: jest.fn().mockReturnValue(0),
    close: jest.fn(),
  };
}

function dataSource(overrides: Partial<CollabHandlerDeps> = {}) {
  const deps: CollabHandlerDeps = {
    hub: hub(),
    createCollabRoom: jest.fn(async (_owner, input) =>
      room({ name: input.name, members: (input.members ?? []) as CollabRoomRecord['members'] }),
    ),
    getCollabRoomForUser: jest.fn(async (roomId, userId) =>
      roomId === ROOM_ID && userId !== OUTSIDER ? room() : null,
    ),
    listCollabRooms: jest.fn(async (userId) => (userId === OUTSIDER ? [] : [room()])),
    addCollabMember: jest.fn(async () => room({ members: [{ userId: OUTSIDER, role: 'viewer' }] })),
    removeCollabMember: jest.fn(async () =>
      room({ members: [{ userId: COMMENTER, role: 'commenter' }] }),
    ),
    createCollabComment: jest.fn(async () => comment()),
    listCollabComments: jest.fn(async () => [comment()]),
    getCollabComment: jest.fn(async () => comment()),
    resolveCollabComment: jest.fn(async (_roomId, _commentId, userId, resolved) =>
      comment({ resolved: resolved !== false, resolvedBy: userId }),
    ),
    deleteCollabComment: jest.fn(async () => ({
      deletedIds: [COMMENT_ID],
      deletedCount: 1,
    })),
    updateCollabDraft: jest.fn(async (_roomId, userId, input) => ({
      status: 'ok' as const,
      room: room({
        draft: {
          content: input.content,
          revision: input.expectedRevision + 1,
          updatedBy: userId,
          updatedAt: '2026-01-02T00:00:00.000Z',
        },
      }),
    })),
    upsertCollabPresence: jest.fn(async (roomId, userId, input) => ({
      roomId,
      userId,
      displayName: input.displayName ?? '',
      status: input.status ?? 'active',
      anchor: input.anchor ?? null,
      lastSeenAt: '2026-01-02T00:00:00.000Z',
    })),
    listCollabPresence: jest.fn(
      async (): Promise<CollabPresenceRecord[]> => [
        {
          roomId: ROOM_ID,
          userId: EDITOR,
          displayName: 'Editor',
          status: 'typing',
          anchor: null,
          lastSeenAt: '2026-01-02T00:00:00.000Z',
        },
      ],
    ),
    deleteCollabPresence: jest.fn(async () => true),
    appendCollabActivity: jest.fn(async (roomId, actor, type, payload) => ({
      _id: 'activity-1',
      roomId,
      seq: 6,
      type,
      actor,
      payload,
      createdAt: '2026-01-02T00:00:00.000Z',
    })),
    listCollabActivity: jest.fn(async () => [activity()]),
    ...overrides,
  };
  return deps;
}

function asUser(userId: string, extra: Record<string, unknown> = {}): CollabRequest {
  return request({
    user: { id: userId, name: userId, tenantId: TENANT },
    ...extra,
  });
}

describe('collab handlers access control', () => {
  it('requires authentication', async () => {
    const handlers = createCollabHandlers(dataSource());
    const { res, state } = mockResponse();
    await handlers.listRooms(request({ user: undefined }), res);
    expect(state.statusCode).toBe(401);

    const stream = mockResponse();
    await handlers.streamEvents(
      request({ user: undefined, params: { roomId: ROOM_ID } }),
      stream.res,
    );
    expect(stream.state.statusCode).toBe(401);
  });

  it('hides rooms from non-members and other tenants', async () => {
    const handlers = createCollabHandlers(dataSource());
    const outsider = mockResponse();
    await handlers.getRoom(asUser(OUTSIDER, { params: { roomId: ROOM_ID } }), outsider.res);
    expect(outsider.state.statusCode).toBe(404);

    const tenantMismatch = mockResponse();
    await handlers.getRoom(
      request({
        user: { id: OWNER, tenantId: 'other-tenant' },
        params: { roomId: ROOM_ID },
      }),
      tenantMismatch.res,
    );
    expect(tenantMismatch.state.statusCode).toBe(404);
  });

  it('returns room detail with presence and owner role for members', async () => {
    const handlers = createCollabHandlers(dataSource());
    const { res, state } = mockResponse();
    await handlers.getRoom(asUser(VIEWER, { params: { roomId: ROOM_ID } }), res);
    expect(state.statusCode).toBe(200);
    const body = state.body as {
      room: { role: string; members: Array<{ role: string }> };
      presence: unknown[];
    };
    expect(body.room.role).toBe('viewer');
    expect(body.room.members[0]).toMatchObject({ userId: OWNER, role: 'owner' });
    expect(body.presence).toHaveLength(1);
  });

  it('requires linked-resource access checks when creating a room', async () => {
    const denied = dataSource({
      assertProjectAccess: jest.fn().mockRejectedValue(new Error('denied')),
    });
    const handlers = createCollabHandlers(denied);
    const { res, state } = mockResponse();
    await handlers.createRoom(
      asUser(OWNER, { body: { name: 'Linked', projectId: 'proj-1' } }),
      res,
    );
    expect(state.statusCode).toBe(403);
    expect(denied.createCollabRoom).not.toHaveBeenCalled();

    const allowed = dataSource({
      assertProjectAccess: jest.fn().mockResolvedValue(undefined),
    });
    const ok = createCollabHandlers(allowed);
    const okRes = mockResponse();
    await ok.createRoom(
      asUser(OWNER, { body: { name: 'Linked', projectId: 'proj-1' } }),
      okRes.res,
    );
    expect(okRes.state.statusCode).toBe(201);
    expect(allowed.assertProjectAccess).toHaveBeenCalledWith('proj-1', OWNER);
  });
});

describe('collab comment handlers', () => {
  it('lets viewers read but not comment', async () => {
    const handlers = createCollabHandlers(dataSource());
    const list = mockResponse();
    await handlers.listComments(asUser(VIEWER, { params: { roomId: ROOM_ID } }), list.res);
    expect(list.state.statusCode).toBe(200);

    const add = mockResponse();
    await handlers.addComment(
      asUser(VIEWER, { params: { roomId: ROOM_ID }, body: { body: 'hello' } }),
      add.res,
    );
    expect(add.state.statusCode).toBe(403);
  });

  it('adds anchored comments for commenters and broadcasts the event', async () => {
    const deps = dataSource();
    const handlers = createCollabHandlers(deps);
    const { res, state } = mockResponse();
    await handlers.addComment(
      asUser(COMMENTER, {
        params: { roomId: ROOM_ID },
        body: {
          body: '  Fix this  ',
          anchor: { kind: 'block', blockId: 'block-1', excerpt: 'quote' },
        },
      }),
      res,
    );
    expect(state.statusCode).toBe(201);
    expect(deps.createCollabComment).toHaveBeenCalledWith(ROOM_ID, COMMENTER, {
      body: 'Fix this',
      parentId: null,
      anchor: { kind: 'block', blockId: 'block-1', excerpt: 'quote' },
    });
    expect(deps.appendCollabActivity).toHaveBeenCalledWith(
      ROOM_ID,
      COMMENTER,
      'comment.created',
      expect.objectContaining({ comment: expect.objectContaining({ id: COMMENT_ID }) }),
    );
    expect(deps.hub.publish).toHaveBeenCalledWith(
      ROOM_ID,
      expect.objectContaining({ seq: 6, type: 'comment.created' }),
    );
  });

  it('rejects malformed comment payloads and missing parents', async () => {
    const handlers = createCollabHandlers(dataSource());
    const empty = mockResponse();
    await handlers.addComment(
      asUser(COMMENTER, { params: { roomId: ROOM_ID }, body: { body: '  ' } }),
      empty.res,
    );
    expect(empty.state.statusCode).toBe(400);

    const anchor = mockResponse();
    await handlers.addComment(
      asUser(COMMENTER, {
        params: { roomId: ROOM_ID },
        body: { body: 'x', anchor: { kind: 'message' } },
      }),
      anchor.res,
    );
    expect(anchor.state.statusCode).toBe(400);

    const deps = dataSource({
      createCollabComment: jest.fn().mockRejectedValue(new Error('Parent comment not found')),
    });
    const missing = createCollabHandlers(deps);
    const parent = mockResponse();
    await missing.addComment(
      asUser(COMMENTER, {
        params: { roomId: ROOM_ID },
        body: { body: 'x', parentId: '507f1f77bcf86cd7994390ff' },
      }),
      parent.res,
    );
    expect(parent.state.statusCode).toBe(400);
  });

  it('resolves comments and enforces delete permissions', async () => {
    const deps = dataSource();
    const handlers = createCollabHandlers(deps);

    const resolve = mockResponse();
    await handlers.resolveComment(
      asUser(COMMENTER, {
        params: { roomId: ROOM_ID, commentId: COMMENT_ID },
        body: { resolved: true },
      }),
      resolve.res,
    );
    expect(resolve.state.statusCode).toBe(200);
    expect((resolve.state.body?.comment as { resolved: boolean }).resolved).toBe(true);

    const viewerDelete = mockResponse();
    await handlers.deleteComment(
      asUser(VIEWER, { params: { roomId: ROOM_ID, commentId: COMMENT_ID } }),
      viewerDelete.res,
    );
    expect(viewerDelete.state.statusCode).toBe(403);

    const otherComment = dataSource({
      getCollabComment: jest.fn(async () => comment({ author: OWNER })),
    });
    const commenterDeleteOther = mockResponse();
    await createCollabHandlers(otherComment).deleteComment(
      asUser(COMMENTER, { params: { roomId: ROOM_ID, commentId: COMMENT_ID } }),
      commenterDeleteOther.res,
    );
    expect(commenterDeleteOther.state.statusCode).toBe(403);

    const ownDelete = mockResponse();
    await handlers.deleteComment(
      asUser(COMMENTER, { params: { roomId: ROOM_ID, commentId: COMMENT_ID } }),
      ownDelete.res,
    );
    expect(ownDelete.state.statusCode).toBe(200);
    expect(deps.deleteCollabComment).toHaveBeenCalledWith(ROOM_ID, COMMENT_ID);

    const editorDelete = mockResponse();
    await createCollabHandlers(otherComment).deleteComment(
      asUser(EDITOR, { params: { roomId: ROOM_ID, commentId: COMMENT_ID } }),
      editorDelete.res,
    );
    expect(editorDelete.state.statusCode).toBe(200);
  });
});

describe('collab draft handlers', () => {
  it('requires editor role and handles revision conflicts', async () => {
    const deps = dataSource();
    const handlers = createCollabHandlers(deps);

    const viewer = mockResponse();
    await handlers.updateDraft(
      asUser(VIEWER, {
        params: { roomId: ROOM_ID },
        body: { content: 'v2', expectedRevision: 2 },
      }),
      viewer.res,
    );
    expect(viewer.state.statusCode).toBe(403);

    const ok = mockResponse();
    await handlers.updateDraft(
      asUser(EDITOR, {
        params: { roomId: ROOM_ID },
        body: { content: 'v2', expectedRevision: 2 },
      }),
      ok.res,
    );
    expect(ok.state.statusCode).toBe(200);
    expect(ok.state.body?.draft).toMatchObject({ content: 'v2', revision: 3, updatedBy: EDITOR });
    expect(deps.appendCollabActivity).toHaveBeenCalledWith(
      ROOM_ID,
      EDITOR,
      'draft.updated',
      expect.objectContaining({ draft: expect.objectContaining({ revision: 3 }) }),
    );

    const conflictDeps = dataSource({
      updateCollabDraft: jest.fn(async () => ({
        status: 'conflict' as const,
        room: room({ draft: { content: 'newer', revision: 4 } }),
      })),
    });
    const conflict = mockResponse();
    await createCollabHandlers(conflictDeps).updateDraft(
      asUser(EDITOR, {
        params: { roomId: ROOM_ID },
        body: { content: 'stale', expectedRevision: 2 },
      }),
      conflict.res,
    );
    expect(conflict.state.statusCode).toBe(409);
    expect(conflict.state.body).toMatchObject({
      code: 'DRAFT_CONFLICT',
      draft: { content: 'newer', revision: 4 },
    });
    expect(conflictDeps.appendCollabActivity).not.toHaveBeenCalled();
  });

  it('validates draft payloads', async () => {
    const handlers = createCollabHandlers(dataSource());
    const invalid = mockResponse();
    await handlers.updateDraft(
      asUser(EDITOR, {
        params: { roomId: ROOM_ID },
        body: { content: 'v2', expectedRevision: -1 },
      }),
      invalid.res,
    );
    expect(invalid.state.statusCode).toBe(400);
  });
});

describe('collab member and activity handlers', () => {
  it('lets only the owner invite and remove members', async () => {
    const deps = dataSource({
      findUserByEmailOrUsername: jest.fn(async (query) =>
        query === 'missing@example.com' ? null : { id: OUTSIDER, name: 'Outsider' },
      ),
      findUserById: jest.fn(async (id) => ({ id, name: 'Member', email: `${id}@example.com` })),
    });
    const handlers = createCollabHandlers(deps);

    const editorInvite = mockResponse();
    await handlers.inviteMember(
      asUser(EDITOR, {
        params: { roomId: ROOM_ID },
        body: { user: 'new@example.com', role: 'viewer' },
      }),
      editorInvite.res,
    );
    expect(editorInvite.state.statusCode).toBe(403);

    const missing = mockResponse();
    await handlers.inviteMember(
      asUser(OWNER, {
        params: { roomId: ROOM_ID },
        body: { user: 'missing@example.com' },
      }),
      missing.res,
    );
    expect(missing.state.statusCode).toBe(404);

    const ownerTarget = mockResponse();
    await handlers.inviteMember(
      asUser(OWNER, {
        params: { roomId: ROOM_ID },
        body: { userId: OWNER, role: 'viewer' },
      }),
      ownerTarget.res,
    );
    expect(ownerTarget.state.statusCode).toBe(400);

    const invited = mockResponse();
    await handlers.inviteMember(
      asUser(OWNER, {
        params: { roomId: ROOM_ID },
        body: { user: 'new@example.com', role: 'commenter' },
      }),
      invited.res,
    );
    expect(invited.state.statusCode).toBe(201);
    expect(deps.addCollabMember).toHaveBeenCalledWith(ROOM_ID, OWNER, OUTSIDER, 'commenter');
    expect(deps.appendCollabActivity).toHaveBeenCalledWith(
      ROOM_ID,
      OWNER,
      'member.added',
      expect.objectContaining({ userId: OUTSIDER, role: 'commenter' }),
    );

    const removeOwner = mockResponse();
    await handlers.removeMember(
      asUser(OWNER, { params: { roomId: ROOM_ID, userId: OWNER } }),
      removeOwner.res,
    );
    expect(removeOwner.state.statusCode).toBe(400);

    const removed = mockResponse();
    await handlers.removeMember(
      asUser(OWNER, { params: { roomId: ROOM_ID, userId: COMMENTER } }),
      removed.res,
    );
    expect(removed.state.statusCode).toBe(200);
    expect(deps.removeCollabMember).toHaveBeenCalledWith(ROOM_ID, OWNER, COMMENTER);
  });

  it('posts and lists activity, and updates presence', async () => {
    const deps = dataSource();
    const handlers = createCollabHandlers(deps);

    const viewerActivity = mockResponse();
    await handlers.postActivity(
      asUser(VIEWER, { params: { roomId: ROOM_ID }, body: { kind: 'note' } }),
      viewerActivity.res,
    );
    expect(viewerActivity.state.statusCode).toBe(403);

    const posted = mockResponse();
    await handlers.postActivity(
      asUser(COMMENTER, {
        params: { roomId: ROOM_ID },
        body: { kind: 'typing', data: { anchor: 'msg-1' } },
      }),
      posted.res,
    );
    expect(posted.state.statusCode).toBe(201);
    expect(deps.appendCollabActivity).toHaveBeenCalledWith(ROOM_ID, COMMENTER, 'activity', {
      kind: 'typing',
      data: { anchor: 'msg-1' },
    });

    const listed = mockResponse();
    await handlers.listActivity(
      asUser(VIEWER, { params: { roomId: ROOM_ID }, query: { afterSeq: '5', limit: '10' } }),
      listed.res,
    );
    expect(listed.state.statusCode).toBe(200);
    expect(deps.listCollabActivity).toHaveBeenCalledWith(ROOM_ID, { afterSeq: 5, limit: 10 });
    expect(listed.state.body).toMatchObject({ lastSeq: 6, roomSeq: 5 });

    const presence = mockResponse();
    await handlers.updatePresence(
      asUser(VIEWER, {
        params: { roomId: ROOM_ID },
        body: { status: 'typing', anchor: { blockId: 'block-1' } },
      }),
      presence.res,
    );
    expect(presence.state.statusCode).toBe(200);
    expect(presence.state.body?.presence).toMatchObject({
      userId: VIEWER,
      status: 'typing',
      anchor: { blockId: 'block-1' },
    });
    expect(deps.hub.publish).toHaveBeenCalledWith(
      ROOM_ID,
      expect.objectContaining({ seq: null, type: 'presence.updated' }),
    );

    const invalid = mockResponse();
    await handlers.updatePresence(
      asUser(VIEWER, { params: { roomId: ROOM_ID }, body: { status: 'invisible' } }),
      invalid.res,
    );
    expect(invalid.state.statusCode).toBe(400);
  });
});

describe('collab stream handler', () => {
  it('streams from the current sequence without Last-Event-ID', async () => {
    const deps = dataSource();
    const handlers = createCollabHandlers(deps);
    const { res } = mockResponse();
    await handlers.streamEvents(asUser(VIEWER, { params: { roomId: ROOM_ID } }), res);

    expect(deps.hub.subscribe).toHaveBeenCalledTimes(1);
    const call = (deps.hub.subscribe as jest.Mock).mock.calls[0][0];
    expect(call).toMatchObject({ roomId: ROOM_ID, userId: VIEWER, lastSeq: 5, res });
    const missed = await call.loadMissed?.(1);
    expect(missed).toEqual([
      expect.objectContaining({ seq: 6, roomId: ROOM_ID, type: 'comment.created' }),
    ]);
  });

  it('replays from Last-Event-ID header and query fallback', async () => {
    const deps = dataSource();
    const handlers = createCollabHandlers(deps);

    const header = mockResponse();
    await handlers.streamEvents(
      asUser(VIEWER, {
        params: { roomId: ROOM_ID },
        headers: { 'last-event-id': '2' },
      }),
      header.res,
    );
    expect((deps.hub.subscribe as jest.Mock).mock.calls[0][0].lastSeq).toBe(2);

    const query = mockResponse();
    await handlers.streamEvents(
      asUser(VIEWER, {
        params: { roomId: ROOM_ID },
        query: { lastEventId: '3' },
      }),
      query.res,
    );
    expect((deps.hub.subscribe as jest.Mock).mock.calls[1][0].lastSeq).toBe(3);

    const invalid = mockResponse();
    await handlers.streamEvents(
      asUser(VIEWER, {
        params: { roomId: ROOM_ID },
        headers: { 'last-event-id': 'not-a-number' },
      }),
      invalid.res,
    );
    expect((deps.hub.subscribe as jest.Mock).mock.calls[2][0].lastSeq).toBe(5);
  });

  it('rejects non-members before opening the stream', async () => {
    const deps = dataSource();
    const handlers = createCollabHandlers(deps);
    const { res, state } = mockResponse();
    await handlers.streamEvents(asUser(OUTSIDER, { params: { roomId: ROOM_ID } }), res);
    expect(state.statusCode).toBe(404);
    expect(deps.hub.subscribe).not.toHaveBeenCalled();
  });

  it('scopes member lookups to the request tenant (COL-01)', async () => {
    const deps = dataSource({
      findUserByEmailOrUsername: jest.fn(async () => ({ id: OUTSIDER, name: 'Outsider' })),
      findUserById: jest.fn(async (id) => ({ id, name: 'Member' })),
    });
    const handlers = createCollabHandlers(deps);
    const { res, state } = mockResponse();
    await handlers.inviteMember(
      asUser(OWNER, {
        params: { roomId: ROOM_ID },
        body: { user: 'new@example.com' },
      }),
      res,
    );
    expect(state.statusCode).toBe(201);
    expect(deps.findUserByEmailOrUsername).toHaveBeenCalledWith('new@example.com', TENANT);
  });

  it('lets only the owner update or delete a room (COL-02)', async () => {
    const updateCollabRoom = jest.fn(async (_roomId, _actor, patch) =>
      room({ name: patch.name ?? 'Launch room', description: patch.description ?? '' }),
    );
    const deleteCollabRoom = jest.fn(async () => true);
    const deps = dataSource({ updateCollabRoom, deleteCollabRoom });
    const handlers = createCollabHandlers(deps);

    const editorUpdate = mockResponse();
    await handlers.updateRoom(
      asUser(EDITOR, { params: { roomId: ROOM_ID }, body: { name: 'Nope' } }),
      editorUpdate.res,
    );
    expect(editorUpdate.state.statusCode).toBe(403);
    expect(updateCollabRoom).not.toHaveBeenCalled();

    const editorDelete = mockResponse();
    await handlers.deleteRoom(asUser(EDITOR, { params: { roomId: ROOM_ID } }), editorDelete.res);
    expect(editorDelete.state.statusCode).toBe(403);
    expect(deleteCollabRoom).not.toHaveBeenCalled();

    const ownerUpdate = mockResponse();
    await handlers.updateRoom(
      asUser(OWNER, {
        params: { roomId: ROOM_ID },
        body: { name: 'Renamed', description: 'Updated' },
      }),
      ownerUpdate.res,
    );
    expect(ownerUpdate.state.statusCode).toBe(200);
    expect(updateCollabRoom).toHaveBeenCalledWith(ROOM_ID, OWNER, {
      name: 'Renamed',
      description: 'Updated',
    });

    const ownerDelete = mockResponse();
    await handlers.deleteRoom(asUser(OWNER, { params: { roomId: ROOM_ID } }), ownerDelete.res);
    expect(ownerDelete.state.statusCode).toBe(200);
    expect(ownerDelete.state.body).toEqual({ deleted: true });
    expect(deleteCollabRoom).toHaveBeenCalledWith(ROOM_ID, OWNER);
  });

  it('passes a presence TTL when reading room presence (COL-03)', async () => {
    const deps = dataSource();
    const handlers = createCollabHandlers(deps);
    const { res } = mockResponse();
    await handlers.getRoom(asUser(OWNER, { params: { roomId: ROOM_ID } }), res);
    expect(deps.listCollabPresence).toHaveBeenCalledWith(ROOM_ID, { staleAfterMs: 60000 });
  });
});
