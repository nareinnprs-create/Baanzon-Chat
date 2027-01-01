import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import type { ICollabActivity, ICollabComment, ICollabPresence, ICollabRoom } from '~/types/collab';
import { createCollabMethods, type CollabMethods } from './collab';
import { tenantStorage } from '~/config/tenantContext';

jest.setTimeout(60000);

jest.mock('~/config/winston', () => ({
  error: jest.fn(),
  warn: jest.fn(),
  info: jest.fn(),
  debug: jest.fn(),
}));

const OWNER = '507f1f77bcf86cd7994390a1';
const MEMBER = '507f1f77bcf86cd7994390a2';
const OUTSIDER = '507f1f77bcf86cd7994390a3';
const TENANT_A = 'tenant-aaaaaaaaaaaaaaaaaaaa';
const TENANT_B = 'tenant-bbbbbbbbbbbbbbbbbbbb';

let mongoServer: MongoMemoryServer;
let methods: CollabMethods;
let Room: mongoose.Model<ICollabRoom>;
let Comment: mongoose.Model<ICollabComment>;
let Presence: mongoose.Model<ICollabPresence>;
let Activity: mongoose.Model<ICollabActivity>;

function runAs<T>(tenantId: string, fn: () => Promise<T>): Promise<T> {
  return tenantStorage.run({ tenantId }, fn);
}

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create({ instance: { launchTimeout: 60000 } });
  await mongoose.connect(mongoServer.getUri());
  methods = createCollabMethods(mongoose);
  Room = mongoose.models.CollabRoom as mongoose.Model<ICollabRoom>;
  Comment = mongoose.models.CollabComment as mongoose.Model<ICollabComment>;
  Presence = mongoose.models.CollabPresence as mongoose.Model<ICollabPresence>;
  Activity = mongoose.models.CollabActivity as mongoose.Model<ICollabActivity>;
  await Promise.all([Room.init(), Comment.init(), Presence.init(), Activity.init()]);
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
  for (const name of ['CollabRoom', 'CollabComment', 'CollabPresence', 'CollabActivity']) {
    if (mongoose.models[name]) {
      delete mongoose.models[name];
    }
  }
});

beforeEach(async () => {
  await Promise.all([
    Room.deleteMany({}),
    Comment.deleteMany({}),
    Presence.deleteMany({}),
    Activity.deleteMany({}),
  ]);
});

describe('collab room methods', () => {
  it('creates, lists and reads rooms only for their members', async () => {
    const room = await methods.createCollabRoom(OWNER, {
      name: 'Launch room',
      description: 'Coordinate launch',
      projectId: '507f1f77bcf86cd799439099',
      conversationId: 'convo-1',
      members: [{ userId: MEMBER, role: 'commenter' }],
    });

    expect(room.name).toBe('Launch room');
    expect(room.owner).toBe(OWNER);
    expect(room.draft?.revision).toBe(0);
    expect(room.members?.[0]).toMatchObject({ userId: MEMBER, role: 'commenter' });

    const ownerRooms = await methods.listCollabRooms(OWNER);
    expect(ownerRooms.map((entry) => String(entry._id))).toEqual([String(room._id)]);

    const memberRooms = await methods.listCollabRooms(MEMBER, {
      projectId: '507f1f77bcf86cd799439099',
    });
    expect(memberRooms).toHaveLength(1);

    expect(await methods.getCollabRoomForUser(String(room._id), MEMBER)).not.toBeNull();
    expect(await methods.getCollabRoomForUser(String(room._id), OUTSIDER)).toBeNull();
    expect(await methods.listCollabRooms(OUTSIDER)).toHaveLength(0);
  });

  it('lets the owner add, update and remove members', async () => {
    const room = await methods.createCollabRoom(OWNER, { name: 'Team room' });
    const roomId = String(room._id);

    const added = await methods.addCollabMember(roomId, OWNER, MEMBER, 'viewer');
    expect(added?.members?.[0]).toMatchObject({ userId: MEMBER, role: 'viewer' });

    const updated = await methods.addCollabMember(roomId, OWNER, MEMBER, 'editor');
    expect(updated?.members).toHaveLength(1);
    expect(updated?.members?.[0]).toMatchObject({ userId: MEMBER, role: 'editor' });

    expect(await methods.addCollabMember(roomId, MEMBER, OUTSIDER, 'viewer')).toBeNull();
    expect(await methods.addCollabMember(roomId, OWNER, OWNER, 'viewer')).toBeNull();

    const removed = await methods.removeCollabMember(roomId, OWNER, MEMBER);
    expect(removed?.members).toHaveLength(0);
    expect(await methods.getCollabRoomForUser(roomId, MEMBER)).toBeNull();
  });

  it('lets only the owner update or delete a room and cascades room data', async () => {
    const room = await methods.createCollabRoom(OWNER, {
      name: 'Rename me',
      members: [{ userId: MEMBER, role: 'editor' }],
    });
    const roomId = String(room._id);

    expect(
      await methods.updateCollabRoom(roomId, MEMBER, { name: 'Hijacked', description: 'nope' }),
    ).toBeNull();
    expect(await methods.deleteCollabRoom(roomId, MEMBER)).toBe(false);

    const updated = await methods.updateCollabRoom(roomId, OWNER, {
      name: 'Renamed',
      description: 'Updated',
    });
    expect(updated).toMatchObject({ name: 'Renamed', description: 'Updated' });

    const archivedAt = new Date('2026-01-02T00:00:00.000Z');
    const archived = await methods.updateCollabRoom(roomId, OWNER, { archivedAt });
    expect(archived?.archivedAt?.getTime()).toBe(archivedAt.getTime());

    await methods.createCollabComment(roomId, OWNER, { body: 'Hello' });
    await methods.upsertCollabPresence(roomId, OWNER, { displayName: 'Owner' });
    await methods.appendCollabActivity(roomId, OWNER, 'activity', { kind: 'note' });

    expect(await methods.deleteCollabRoom(roomId, OWNER)).toBe(true);
    expect(await methods.getCollabRoomForUser(roomId, OWNER)).toBeNull();
    expect(await Comment.countDocuments({ roomId })).toBe(0);
    expect(await Presence.countDocuments({ roomId })).toBe(0);
    expect(await Activity.countDocuments({ roomId })).toBe(0);
    expect(await methods.deleteCollabRoom(roomId, OWNER)).toBe(false);
  });

  it('isolates rooms by tenant', async () => {
    const room = await runAs(TENANT_A, () =>
      methods.createCollabRoom(OWNER, { name: 'Tenant A room' }),
    );
    const roomId = String(room._id);

    expect(await runAs(TENANT_A, () => methods.getCollabRoomForUser(roomId, OWNER))).not.toBeNull();
    expect(await runAs(TENANT_B, () => methods.getCollabRoomForUser(roomId, OWNER))).toBeNull();
    expect(await runAs(TENANT_B, () => methods.listCollabRooms(OWNER))).toHaveLength(0);
  });
});

describe('collab comment methods', () => {
  it('creates threaded comments with anchors, resolves and cascade-deletes replies', async () => {
    const room = await methods.createCollabRoom(OWNER, { name: 'Comments room' });
    const roomId = String(room._id);

    const parent = await methods.createCollabComment(roomId, OWNER, {
      body: 'First thought',
      anchor: { kind: 'message', messageId: 'msg-1', excerpt: 'quoted text' },
    });
    const reply = await methods.createCollabComment(roomId, MEMBER, {
      body: 'Reply',
      parentId: String(parent._id),
      anchor: { kind: 'block', blockId: 'block-2' },
    });

    const comments = await methods.listCollabComments(roomId);
    expect(comments.map((entry) => entry.body)).toEqual(['First thought', 'Reply']);
    expect(comments[0].anchor).toMatchObject({ kind: 'message', messageId: 'msg-1' });
    expect(comments[1].anchor).toMatchObject({ kind: 'block', blockId: 'block-2' });

    await expect(
      methods.createCollabComment(roomId, OWNER, {
        body: 'Orphan',
        parentId: '507f1f77bcf86cd7994390ff',
      }),
    ).rejects.toThrow('Parent comment not found');

    const resolved = await methods.resolveCollabComment(roomId, String(parent._id), MEMBER, true);
    expect(resolved?.resolved).toBe(true);
    expect(resolved?.resolvedBy).toBe(MEMBER);
    expect(resolved?.resolvedAt).toBeInstanceOf(Date);

    const deleted = await methods.deleteCollabComment(roomId, String(parent._id));
    expect(deleted.deletedCount).toBe(2);
    expect(deleted.deletedIds).toEqual([String(parent._id), String(reply._id)]);
    expect(await methods.listCollabComments(roomId)).toHaveLength(0);
  });

  it('filters resolved comments when requested', async () => {
    const room = await methods.createCollabRoom(OWNER, { name: 'Filter room' });
    const roomId = String(room._id);
    const open = await methods.createCollabComment(roomId, OWNER, { body: 'Open' });
    const closed = await methods.createCollabComment(roomId, OWNER, { body: 'Closed' });
    await methods.resolveCollabComment(roomId, String(closed._id), OWNER, true);

    const visible = await methods.listCollabComments(roomId, { includeResolved: false });
    expect(visible.map((entry) => String(entry._id))).toEqual([String(open._id)]);
  });
});

describe('collab draft methods', () => {
  it('increments revisions and reports conflicts on stale writes', async () => {
    const room = await methods.createCollabRoom(OWNER, { name: 'Draft room' });
    const roomId = String(room._id);

    const first = await methods.updateCollabDraft(roomId, OWNER, {
      content: 'v1',
      expectedRevision: 0,
    });
    expect(first.status).toBe('ok');
    if (first.status === 'ok') {
      expect(first.room.draft?.content).toBe('v1');
      expect(first.room.draft?.revision).toBe(1);
      expect(first.room.draft?.updatedBy).toBe(OWNER);
    }

    const conflict = await methods.updateCollabDraft(roomId, MEMBER, {
      content: 'stale write',
      expectedRevision: 0,
    });
    expect(conflict.status).toBe('conflict');
    if (conflict.status === 'conflict') {
      expect(conflict.room.draft?.content).toBe('v1');
      expect(conflict.room.draft?.revision).toBe(1);
    }

    const second = await methods.updateCollabDraft(roomId, MEMBER, {
      content: 'v2',
      expectedRevision: 1,
    });
    expect(second.status).toBe('ok');
    if (second.status === 'ok') {
      expect(second.room.draft?.revision).toBe(2);
      expect(second.room.draft?.updatedBy).toBe(MEMBER);
    }

    expect(
      await methods.updateCollabDraft('507f1f77bcf86cd7994390ff', OWNER, {
        content: 'x',
        expectedRevision: 0,
      }),
    ).toEqual({ status: 'not_found' });
  });
});

describe('collab activity and presence methods', () => {
  it('assigns monotonic room sequence numbers and lists events after a sequence', async () => {
    const room = await methods.createCollabRoom(OWNER, { name: 'Activity room' });
    const roomId = String(room._id);

    const first = await methods.appendCollabActivity(roomId, OWNER, 'activity', { kind: 'note' });
    const second = await methods.appendCollabActivity(roomId, MEMBER, 'comment.created', {
      commentId: 'c1',
    });
    expect(first?.seq).toBe(1);
    expect(second?.seq).toBe(2);

    const afterFirst = await methods.listCollabActivity(roomId, { afterSeq: 1 });
    expect(afterFirst.map((event) => event.seq)).toEqual([2]);

    const refreshed = await methods.getCollabRoomForUser(roomId, OWNER);
    expect(refreshed?.eventSeq).toBe(2);

    await expect(
      methods.appendCollabActivity(roomId, OWNER, 'activity', { blob: 'x'.repeat(20000) }),
    ).rejects.toThrow('Activity payload is too large');
  });

  it('upserts presence, filters stale records and deletes on leave', async () => {
    const room = await methods.createCollabRoom(OWNER, { name: 'Presence room' });
    const roomId = String(room._id);

    const active = await methods.upsertCollabPresence(roomId, OWNER, {
      displayName: 'Owner',
      status: 'typing',
      anchor: { messageId: 'msg-1' },
    });
    expect(active).toMatchObject({ status: 'typing', displayName: 'Owner' });
    expect(active.anchor).toEqual({ messageId: 'msg-1' });

    const updated = await methods.upsertCollabPresence(roomId, OWNER, {
      displayName: 'Owner',
      status: 'active',
    });
    expect(updated.status).toBe('active');

    const stale = await methods.upsertCollabPresence(roomId, MEMBER, { status: 'active' });
    await Presence.updateOne(
      { _id: (stale as unknown as { _id: mongoose.Types.ObjectId })._id },
      { $set: { lastSeenAt: new Date(Date.now() - 120000) } },
    );

    const visible = await methods.listCollabPresence(roomId);
    expect(visible.map((entry) => entry.userId)).toEqual([OWNER]);

    expect(await methods.deleteCollabPresence(roomId, OWNER)).toBe(true);
    expect(await methods.listCollabPresence(roomId)).toHaveLength(0);
  });
});
