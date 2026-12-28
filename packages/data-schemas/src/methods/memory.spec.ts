import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import type { IMemoryEntry } from '~/types';
import { createMemoryMethods, type MemoryMethods } from './memory';
import { tenantStorage } from '~/config/tenantContext';
import { createModels } from '~/models';

jest.mock('~/config/winston', () => ({
  error: jest.fn(),
  warn: jest.fn(),
  info: jest.fn(),
  debug: jest.fn(),
}));

let mongoServer: InstanceType<typeof MongoMemoryServer>;
let MemoryEntry: mongoose.Model<IMemoryEntry>;
let methods: MemoryMethods;

const userId = new mongoose.Types.ObjectId();
const otherUserId = new mongoose.Types.ObjectId();
const agentId = 'agent_partition_a';
const otherAgentId = 'agent_partition_b';

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  createModels(mongoose);
  MemoryEntry = mongoose.models.MemoryEntry as mongoose.Model<IMemoryEntry>;
  methods = createMemoryMethods(mongoose);
  await mongoose.connect(mongoServer.getUri());
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

beforeEach(async () => {
  await MemoryEntry.deleteMany({});
});

describe('memory partitions', () => {
  it('writes to the shared personal pool when agentId is omitted', async () => {
    await methods.setMemory({ userId, key: 'preference', value: 'likes tea', tokenCount: 3 });

    const personal = await methods.getUserMemories({ userId });
    expect(personal).toHaveLength(1);
    expect(personal[0].agentId == null).toBe(true);

    const agentScoped = await methods.getUserMemories({ userId, agentId });
    expect(agentScoped).toHaveLength(0);
  });

  it('isolates the same key across partitions', async () => {
    await methods.setMemory({ userId, key: 'context', value: 'personal', tokenCount: 1 });
    await methods.setMemory({ userId, key: 'context', value: 'agent a', tokenCount: 2, agentId });
    await methods.setMemory({
      userId,
      key: 'context',
      value: 'agent b',
      tokenCount: 3,
      agentId: otherAgentId,
    });

    const personal = await methods.getUserMemories({ userId });
    const partitionA = await methods.getUserMemories({ userId, agentId });
    const partitionB = await methods.getUserMemories({ userId, agentId: otherAgentId });

    expect(personal.map((m) => m.value)).toEqual(['personal']);
    expect(partitionA.map((m) => m.value)).toEqual(['agent a']);
    expect(partitionB.map((m) => m.value)).toEqual(['agent b']);
    expect(await MemoryEntry.countDocuments({ userId })).toBe(3);
  });

  it('upserts within a partition instead of duplicating', async () => {
    await methods.setMemory({ userId, key: 'context', value: 'first', tokenCount: 1, agentId });
    await methods.setMemory({ userId, key: 'context', value: 'second', tokenCount: 2, agentId });

    const partitionA = await methods.getUserMemories({ userId, agentId });
    expect(partitionA).toHaveLength(1);
    expect(partitionA[0].value).toBe('second');
  });

  it('treats legacy entries without an agentId field as the personal pool', async () => {
    await MemoryEntry.collection.insertOne({
      userId,
      key: 'legacy',
      value: 'pre-partition entry',
      tokenCount: 4,
      updated_at: new Date(),
    });

    const personal = await methods.getUserMemories({ userId });
    expect(personal.map((m) => m.key)).toEqual(['legacy']);

    await methods.setMemory({ userId, key: 'legacy', value: 'updated', tokenCount: 4 });
    expect(await MemoryEntry.countDocuments({ userId })).toBe(1);
    expect((await methods.getUserMemories({ userId }))[0].value).toBe('updated');
  });

  it('deletes only within the targeted partition', async () => {
    await methods.setMemory({ userId, key: 'context', value: 'personal', tokenCount: 1 });
    await methods.setMemory({ userId, key: 'context', value: 'agent a', tokenCount: 2, agentId });

    const agentDelete = await methods.deleteMemory({ userId, key: 'context', agentId });
    expect(agentDelete.ok).toBe(true);
    expect(await methods.getUserMemories({ userId })).toHaveLength(1);
    expect(await methods.getUserMemories({ userId, agentId })).toHaveLength(0);

    const missingDelete = await methods.deleteMemory({ userId, key: 'context', agentId });
    expect(missingDelete.ok).toBe(false);
  });

  it('updates by opaque id only for the owning user and selected partition', async () => {
    await methods.setMemory({
      userId,
      key: 'private_key',
      value: 'before',
      tokenCount: 1,
      agentId,
    });
    const [stored] = await methods.getUserMemories({ userId, agentId });
    const id = stored._id.toString();

    await expect(
      methods.setMemoryById({
        userId: otherUserId,
        id,
        value: 'wrong owner',
        tokenCount: 2,
        agentId,
      }),
    ).resolves.toEqual({ ok: false });
    await expect(
      methods.setMemoryById({
        userId,
        id,
        value: 'wrong partition',
        tokenCount: 2,
        agentId: otherAgentId,
      }),
    ).resolves.toEqual({ ok: false });

    const result = await methods.setMemoryById({
      userId,
      id,
      value: 'after',
      tokenCount: 2,
      agentId,
    });

    expect(result).toMatchObject({
      ok: true,
      memory: { key: 'private_key', value: 'after', tokenCount: 2, agentId },
    });
    expect(await methods.getUserMemories({ userId, agentId })).toHaveLength(1);
  });

  it('renames by opaque id without creating a duplicate record', async () => {
    await methods.setMemory({ userId, key: 'first', value: 'one', agentId });
    await methods.setMemory({ userId, key: 'second', value: 'two', agentId });
    const first = (await methods.getUserMemories({ userId, agentId })).find(
      (memory) => memory.key === 'first',
    );
    expect(first).toBeDefined();

    const conflict = await methods.setMemoryById({
      userId,
      id: first?._id.toString() ?? '',
      key: 'second',
      value: 'updated',
      agentId,
    });
    expect(conflict).toEqual({ ok: false, conflict: true });

    const renamed = await methods.setMemoryById({
      userId,
      id: first?._id.toString() ?? '',
      key: 'renamed',
      value: 'updated',
      agentId,
    });
    expect(renamed).toMatchObject({ ok: true, memory: { key: 'renamed', value: 'updated' } });
    expect(await MemoryEntry.countDocuments({ userId, agentId })).toBe(2);
  });

  it('updates and deletes by opaque id only in the owning tenant', async () => {
    const id = await tenantStorage.run({ tenantId: 'tenant-a' }, async () => {
      await methods.setMemory({ userId, key: 'private_key', value: 'stored', agentId });
      const [stored] = await methods.getUserMemories({ userId, agentId });
      return stored._id.toString();
    });

    await expect(
      tenantStorage.run({ tenantId: 'tenant-b' }, async () =>
        methods.setMemoryById({ userId, id, value: 'wrong tenant', agentId }),
      ),
    ).resolves.toEqual({ ok: false });
    await expect(
      tenantStorage.run({ tenantId: 'tenant-a' }, async () =>
        methods.getUserMemories({ userId, agentId }),
      ),
    ).resolves.toEqual([expect.objectContaining({ value: 'stored' })]);
    await expect(
      tenantStorage.run({ tenantId: 'tenant-b' }, async () =>
        methods.deleteMemoryById({ userId, id, agentId }),
      ),
    ).resolves.toEqual({ ok: false });
    await expect(
      tenantStorage.run({ tenantId: 'tenant-a' }, async () =>
        methods.deleteMemoryById({ userId: otherUserId, id, agentId }),
      ),
    ).resolves.toEqual({ ok: false });
    await expect(
      tenantStorage.run({ tenantId: 'tenant-a' }, async () =>
        methods.deleteMemoryById({ userId, id, agentId: otherAgentId }),
      ),
    ).resolves.toEqual({ ok: false });
    await expect(
      tenantStorage.run({ tenantId: 'tenant-a' }, async () =>
        methods.deleteMemoryById({ userId, id, agentId }),
      ),
    ).resolves.toEqual({ ok: true });
  });

  it('scopes createMemory duplicate detection to the partition', async () => {
    await methods.createMemory({ userId, key: 'context', value: 'personal', tokenCount: 1 });

    await expect(
      methods.createMemory({ userId, key: 'context', value: 'dupe', tokenCount: 1 }),
    ).rejects.toThrow('already exists');

    const created = await methods.createMemory({
      userId,
      key: 'context',
      value: 'agent a',
      tokenCount: 2,
      agentId,
    });
    expect(created.ok).toBe(true);
  });

  it('formats memories per partition with partition-scoped totals', async () => {
    await methods.setMemory({ userId, key: 'one', value: 'personal one', tokenCount: 5 });
    await methods.setMemory({ userId, key: 'two', value: 'agent two', tokenCount: 7, agentId });

    const personal = await methods.getFormattedMemories({ userId });
    expect(personal.totalTokens).toBe(5);
    expect(personal.tokenCountsByKey).toEqual(new Map([['one', 5]]));
    expect(personal.withoutKeys).toContain('personal one');
    expect(personal.withoutKeys).not.toContain('agent two');

    const partitionA = await methods.getFormattedMemories({ userId, agentId });
    expect(partitionA.totalTokens).toBe(7);
    expect(partitionA.tokenCountsByKey).toEqual(new Map([['two', 7]]));
    expect(partitionA.withKeys).toContain('"key": "two"');
    expect(partitionA.withKeys).not.toContain('personal one');
  });

  it('returns every partition from getAllUserMemories and wipes them all on deleteAllUserMemories', async () => {
    await methods.setMemory({ userId, key: 'one', value: 'personal', tokenCount: 1 });
    await methods.setMemory({ userId, key: 'two', value: 'agent a', tokenCount: 1, agentId });
    await methods.setMemory({ userId: otherUserId, key: 'three', value: 'other', tokenCount: 1 });

    const all = await methods.getAllUserMemories(userId);
    expect(all).toHaveLength(2);

    const deleted = await methods.deleteAllUserMemories(userId);
    expect(deleted).toBe(2);
    expect(await MemoryEntry.countDocuments({ userId: otherUserId })).toBe(1);
  });
});

describe('memory depth metadata and search', () => {
  it('persists source, confidence and metadata through create, set and update-by-id', async () => {
    await methods.createMemory({
      userId,
      key: 'preference',
      value: 'prefers Hindi replies',
      source: 'agent',
      confidence: 0.75,
      metadata: { conversationId: 'convo-1', tags: ['language'] },
    });
    const [created] = await methods.getUserMemories({ userId });
    expect(created.source).toBe('agent');
    expect(created.confidence).toBe(0.75);
    expect(created.metadata).toEqual({ conversationId: 'convo-1', tags: ['language'] });

    await methods.setMemory({
      userId,
      key: 'preference',
      value: 'prefers English replies',
      source: 'user',
      confidence: 1,
    });
    const [updated] = await methods.getUserMemories({ userId });
    expect(updated.source).toBe('user');
    expect(updated.confidence).toBe(1);
    expect(updated.metadata).toEqual({ conversationId: 'convo-1', tags: ['language'] });

    const byId = await methods.setMemoryById({
      userId,
      id: created._id.toString(),
      value: 'prefers Marathi replies',
      metadata: { tags: ['language', 'edited'] },
    });
    expect(byId.memory).toMatchObject({
      source: 'user',
      confidence: 1,
      metadata: { tags: ['language', 'edited'] },
    });
  });

  it('clears source, confidence and metadata when null is passed', async () => {
    await methods.createMemory({
      userId,
      key: 'clearable',
      value: 'first',
      source: 'agent',
      confidence: 0.6,
      metadata: { tag: 'x' },
    });
    const [created] = await methods.getUserMemories({ userId });
    expect(created.source).toBe('agent');

    await methods.setMemory({
      userId,
      key: 'clearable',
      value: 'second',
      source: null,
      confidence: null,
      metadata: null,
    });
    const [cleared] = await methods.getUserMemories({ userId });
    expect(cleared.source).toBeUndefined();
    expect(cleared.confidence).toBeUndefined();
    expect(cleared.metadata).toBeUndefined();

    await methods.setMemoryById({
      userId,
      id: created._id.toString(),
      value: 'third',
      source: 'user',
      confidence: 0.9,
      metadata: { tag: 'y' },
    });
    const byId = await methods.setMemoryById({
      userId,
      id: created._id.toString(),
      value: 'fourth',
      source: null,
      confidence: null,
      metadata: null,
    });
    expect(byId.ok).toBe(true);
    expect(byId.memory?.source).toBeUndefined();
    expect(byId.memory?.confidence).toBeUndefined();
    expect(byId.memory?.metadata).toBeUndefined();
  });

  it('rejects confidence outside [0, 1] and unknown sources', async () => {
    await expect(
      methods.createMemory({ userId, key: 'bad_confidence', value: 'x', confidence: 2 }),
    ).rejects.toThrow();
    await expect(
      methods.createMemory({
        userId,
        key: 'bad_source',
        value: 'x',
        // @ts-expect-error -- runtime validation of an invalid enum value
        source: 'unknown',
      }),
    ).rejects.toThrow();
  });

  it('searches live memories by key or value, user-scoped, with escaped literals', async () => {
    await methods.setMemory({
      userId,
      key: 'timezone',
      value: 'Asia/Kolkata (IST)',
      tokenCount: 2,
    });
    await methods.setMemory({ userId, key: 'favourite_food', value: 'masala dosa', tokenCount: 2 });
    await methods.setMemory({ userId: otherUserId, key: 'timezone', value: 'UTC', tokenCount: 1 });
    await methods.setMemory({
      userId,
      key: 'expired_memory',
      value: 'timezone old',
      expiresAt: new Date(Date.now() - 60_000),
    });

    const byValue = await methods.searchMemoriesByKeyOrValue(userId, 'KOLKATA');
    expect(byValue).toHaveLength(1);
    expect(byValue[0]).toMatchObject({ key: 'timezone', value: 'Asia/Kolkata (IST)' });
    expect(typeof byValue[0].id).toBe('string');
    expect(typeof byValue[0].updatedAt).toBe('string');

    const byKey = await methods.searchMemoriesByKeyOrValue(userId, 'timezone');
    expect(byKey.map((hit) => hit.key)).toEqual(['timezone']);

    const literal = await methods.searchMemoriesByKeyOrValue(userId, '(IST)');
    expect(literal).toHaveLength(1);

    const regexAttempt = await methods.searchMemoriesByKeyOrValue(userId, '.*');
    expect(regexAttempt).toEqual([]);

    expect(await methods.searchMemoriesByKeyOrValue(userId, '   ')).toEqual([]);

    const capped = await methods.searchMemoriesByKeyOrValue(userId, 'a', 1);
    expect(capped.length).toBeLessThanOrEqual(1);
  });
});

describe('memory embeddings', () => {
  it('records a durable vector pointer for an owned memory', async () => {
    await methods.setMemory({ userId, key: 'context', value: 'to embed', tokenCount: 2 });
    const [stored] = await methods.getUserMemories({ userId });

    const result = await methods.setMemoryEmbedding({
      userId,
      id: stored._id.toString(),
      vectorId: 'vec-1',
      model: 'text-embedding-3-small',
      dimensions: 1536,
    });

    expect(result).toMatchObject({
      ok: true,
      memory: {
        embedding: { vectorId: 'vec-1', model: 'text-embedding-3-small', dimensions: 1536 },
      },
    });
    expect(result.memory?.embedding?.embeddedAt).toBeInstanceOf(Date);
  });

  it('refuses to embed another user’s memory or an unknown id', async () => {
    await methods.setMemory({ userId, key: 'context', value: 'to embed' });
    const [stored] = await methods.getUserMemories({ userId });

    await expect(
      methods.setMemoryEmbedding({
        userId: otherUserId,
        id: stored._id.toString(),
        vectorId: 'vec-1',
      }),
    ).resolves.toEqual({ ok: false });
    await expect(
      methods.setMemoryEmbedding({ userId, id: 'not-an-id', vectorId: 'vec-1' }),
    ).resolves.toEqual({ ok: false });
    await expect(
      methods.setMemoryEmbedding({
        userId,
        id: new mongoose.Types.ObjectId().toString(),
        vectorId: 'vec-1',
      }),
    ).resolves.toEqual({ ok: false });
    await expect(
      methods.setMemoryEmbedding({ userId, id: stored._id.toString(), vectorId: '' }),
    ).resolves.toEqual({ ok: false });
  });

  it('clears a stale embedding when the memory value changes', async () => {
    await methods.setMemory({ userId, key: 'context', value: 'v1' });
    const [stored] = await methods.getUserMemories({ userId });
    await methods.setMemoryEmbedding({ userId, id: stored._id.toString(), vectorId: 'vec-1' });
    expect((await methods.getUserMemories({ userId }))[0].embedding?.vectorId).toBe('vec-1');

    await methods.setMemory({ userId, key: 'context', value: 'v2' });
    expect((await methods.getUserMemories({ userId }))[0].embedding).toBeUndefined();
  });

  it('persists the embedding vector and serves it only through the vector query', async () => {
    await methods.setMemory({ userId, key: 'context', value: 'persisted vector' });
    const [stored] = await methods.getUserMemories({ userId });

    await methods.setMemoryEmbedding({
      userId,
      id: stored._id.toString(),
      vectorId: `memory:${stored._id.toString()}`,
      model: 'embed-small',
      vector: [0.5, 0.25, 0.75],
    });

    expect((await methods.getUserMemories({ userId }))[0].embeddingVector).toBeUndefined();
    const withVectors = await methods.getMemoriesWithVectors({ userId });
    expect(withVectors).toHaveLength(1);
    expect(withVectors[0].embeddingVector).toEqual([0.5, 0.25, 0.75]);
    expect(withVectors[0].embedding?.dimensions).toBe(3);
    expect(withVectors[0].embedding?.model).toBe('embed-small');

    const raw = await MemoryEntry.findOne({ _id: stored._id })
      .select('+embeddingVector')
      .lean();
    expect(raw?.embeddingVector).toEqual([0.5, 0.25, 0.75]);
  });

  it('lists only active memories missing an embedding vector for backfill', async () => {
    await methods.setMemory({ userId, key: 'missing', value: 'needs embedding' });
    await methods.setMemory({ userId, key: 'embedded', value: 'has vector' });
    await methods.setMemory({
      userId,
      key: 'expired',
      value: 'expired memory',
      expiresAt: new Date('2026-01-01T00:00:00.000Z'),
    });
    const all = await methods.getAllUserMemories(userId);
    const embedded = all.find((row) => row.key === 'embedded');
    await methods.setMemoryEmbedding({
      userId,
      id: embedded!._id.toString(),
      vectorId: 'vec-embedded',
      vector: [1, 0],
    });

    const missing = await methods.getMemoriesMissingEmbeddings({ userId, limit: 10 });
    expect(missing.map((row) => row.key)).toEqual(['missing']);

    await methods.setMemory({ userId, key: 'missing', value: 'updated value' });
    const cleared = await methods.getMemoriesWithVectors({ userId });
    expect(cleared.map((row) => row.key)).toEqual(['embedded']);
  });

  it('isolates persisted vectors per user', async () => {
    await methods.setMemory({ userId, key: 'mine', value: 'user one' });
    await methods.setMemory({ userId: otherUserId, key: 'theirs', value: 'user two' });
    const [mine] = await methods.getUserMemories({ userId });
    const [theirs] = await methods.getUserMemories({ userId: otherUserId });
    await methods.setMemoryEmbedding({
      userId,
      id: mine._id.toString(),
      vectorId: 'vec-mine',
      vector: [1, 0],
    });
    await methods.setMemoryEmbedding({
      userId: otherUserId,
      id: theirs._id.toString(),
      vectorId: 'vec-theirs',
      vector: [0, 1],
    });

    const mineVectors = await methods.getMemoriesWithVectors({ userId });
    expect(mineVectors.map((row) => row.key)).toEqual(['mine']);
    expect(mineVectors[0].embeddingVector).toEqual([1, 0]);
  });
});
