import {
  MongoVectorStore,
  type MongoChunkCollection,
  type MongoChunkDoc,
} from './mongoVectorStore';

function fakeCollection() {
  const docs = new Map<string, MongoChunkDoc>();
  const key = (d: { collectionId: string; documentId: string; chunkIndex: number }) =>
    `${d.collectionId}|${d.documentId}|${d.chunkIndex}`;
  const collection: MongoChunkCollection = {
    createIndex: jest.fn().mockResolvedValue('ok'),
    bulkWrite: jest.fn(async (ops: unknown[]) => {
      for (const op of ops as Array<{ updateOne: { update: { $set: MongoChunkDoc } } }>) {
        const doc = op.updateOne.update.$set;
        docs.set(key(doc), doc);
      }
      return { ok: 1 };
    }),
    find: jest.fn((filter: Record<string, unknown>) => ({
      toArray: async () =>
        [...docs.values()].filter((doc) => doc.collectionId === filter.collectionId),
    })),
    deleteMany: jest.fn(async (filter: Record<string, unknown>) => {
      let deletedCount = 0;
      for (const [k, doc] of docs) {
        const matches =
          doc.collectionId === filter.collectionId &&
          (filter.documentId === undefined || doc.documentId === filter.documentId);
        if (matches) {
          docs.delete(k);
          deletedCount += 1;
        }
      }
      return { deletedCount };
    }),
    countDocuments: jest.fn(async (filter: Record<string, unknown>) => {
      if (filter.collectionId === undefined) {
        return docs.size;
      }
      return [...docs.values()].filter((doc) => doc.collectionId === filter.collectionId).length;
    }),
    distinct: jest.fn(async () => [...new Set([...docs.values()].map((d) => d.collectionId))]),
  };
  return { collection, docs };
}

describe('MongoVectorStore', () => {
  it('upserts chunks and finds them by token overlap', async () => {
    const { collection } = fakeCollection();
    const store = new MongoVectorStore({ collection: () => collection });

    await store.upsertChunks('c1', [
      {
        collectionId: 'c1',
        documentId: 'd1',
        chunkIndex: 0,
        text: 'the invoice total is 1250 rupees',
      },
      { collectionId: 'c1', documentId: 'd1', chunkIndex: 1, text: 'tamil nadu rainfall report' },
    ]);

    const hits = await store.semanticSearch('c1', 'invoice total', 5);
    expect(hits).toHaveLength(2);
    expect(hits[0].text).toContain('invoice');
    expect(await store.countChunks('c1')).toBe(2);
  });

  it('replaces a chunk on re-upsert rather than duplicating it', async () => {
    const { collection } = fakeCollection();
    const store = new MongoVectorStore({ collection: () => collection });

    await store.upsertChunk('c1', {
      collectionId: 'c1',
      documentId: 'd1',
      chunkIndex: 0,
      text: 'old text',
    });
    await store.upsertChunk('c1', {
      collectionId: 'c1',
      documentId: 'd1',
      chunkIndex: 0,
      text: 'new text',
    });

    expect(await store.countChunks('c1')).toBe(1);
    const hits = await store.semanticSearch('c1', 'new text', 5);
    expect(hits[0].text).toBe('new text');
  });

  it('deletes one document and one collection without touching the other', async () => {
    const { collection } = fakeCollection();
    const store = new MongoVectorStore({ collection: () => collection });
    await store.upsertChunks('c1', [
      { collectionId: 'c1', documentId: 'd1', chunkIndex: 0, text: 'a' },
      { collectionId: 'c1', documentId: 'd2', chunkIndex: 0, text: 'b' },
    ]);
    await store.upsertChunks('c2', [
      { collectionId: 'c2', documentId: 'd1', chunkIndex: 0, text: 'c' },
    ]);

    expect(await store.deleteDocument('c1', 'd1')).toBe(1);
    expect(await store.countChunks('c1')).toBe(1);
    expect(await store.countChunks('c2')).toBe(1);

    await store.deleteCollection('c1');
    expect(await store.countChunks('c1')).toBe(0);
    expect(await store.countChunks('c2')).toBe(1);
  });

  it('keeps its chunks across store instances, which is the point', async () => {
    const { collection } = fakeCollection();
    const first = new MongoVectorStore({ collection: () => collection });
    await first.upsertChunk('c1', {
      collectionId: 'c1',
      documentId: 'd1',
      chunkIndex: 0,
      text: 'durable text',
    });

    const second = new MongoVectorStore({ collection: () => collection });
    expect(await second.countChunks('c1')).toBe(1);
    expect((await second.semanticSearch('c1', 'durable', 5))[0].text).toBe('durable text');
  });

  it('uses the inverted token index for candidates and supports listing chunks', async () => {
    const { collection } = fakeCollection();
    const store = new MongoVectorStore({ collection: () => collection });
    await store.upsertChunks('c1', [
      { collectionId: 'c1', documentId: 'd1', chunkIndex: 0, text: 'invoice total rupees' },
      { collectionId: 'c1', documentId: 'd2', chunkIndex: 0, text: 'rainfall report' },
    ]);

    const upsertOps = (collection.bulkWrite as jest.Mock).mock.calls[0][0] as Array<{
      updateOne: { update: { $set: { tokens: string[] } } };
    }>;
    expect(upsertOps[0].updateOne.update.$set.tokens).toEqual(
      expect.arrayContaining(['invoice', 'total', 'rupees']),
    );

    (collection.find as jest.Mock).mockClear();
    const hits = await store.semanticSearch('c1', 'invoice total', 5);
    expect((collection.find as jest.Mock).mock.calls[0][0]).toEqual({
      collectionId: 'c1',
      tokens: { $in: expect.arrayContaining(['invoice', 'total']) },
    });
    expect(hits[0].text).toContain('invoice');

    const listed = await store.listChunks('c1');
    expect(listed).toHaveLength(2);
    expect(listed[0].text).toContain('invoice');
  });

  it('falls back to legacy chunks without a tokens field when the index finds nothing', async () => {
    const docs: MongoChunkDoc[] = [
      { collectionId: 'c1', documentId: 'legacy', chunkIndex: 0, text: 'legacy invoice text' },
    ];
    const find = jest.fn((filter: Record<string, unknown>) => ({
      toArray: async () =>
        docs.filter((doc) => {
          if (doc.collectionId !== filter.collectionId) return false;
          if (filter.tokens && typeof filter.tokens === 'object') {
            const tokensFilter = filter.tokens as { $in?: string[]; $exists?: boolean };
            if (tokensFilter.$exists === false) {
              return doc.tokens === undefined;
            }
            if (Array.isArray(tokensFilter.$in)) {
              return (doc.tokens ?? []).some((token) => tokensFilter.$in?.includes(token));
            }
          }
          return true;
        }),
    }));
    const collection: MongoChunkCollection = {
      createIndex: jest.fn().mockResolvedValue('ok'),
      bulkWrite: jest.fn().mockResolvedValue({ ok: 1 }),
      find,
      deleteMany: jest.fn(),
      countDocuments: jest.fn(async () => docs.length),
    };
    const store = new MongoVectorStore({ collection: () => collection });
    const hits = await store.semanticSearch('c1', 'invoice', 5);
    expect(hits[0].text).toContain('legacy invoice');
    expect(find).toHaveBeenCalledTimes(2);
  });

  it('refuses a write past the chunk ceiling', async () => {
    const { collection } = fakeCollection();
    const store = new MongoVectorStore({ collection: () => collection, maxChunks: 1 });
    await store.upsertChunk('c1', {
      collectionId: 'c1',
      documentId: 'd1',
      chunkIndex: 0,
      text: 'one',
    });

    await expect(
      store.upsertChunk('c1', {
        collectionId: 'c1',
        documentId: 'd1',
        chunkIndex: 1,
        text: 'two',
      }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('creates tenant-scoped token/vector lookup indexes on startup ensure', async () => {
    const { collection } = fakeCollection();
    const store = new MongoVectorStore({ collection: () => collection });
    await store.ensureIndexes();
    const specs = (collection.createIndex as jest.Mock).mock.calls.map(([keys, options]) => ({
      keys,
      name: options?.name,
    }));
    expect(specs).toEqual(
      expect.arrayContaining([
        { keys: { collectionId: 1, documentId: 1, chunkIndex: 1 }, name: 'rag_chunk_identity' },
        { keys: { collectionId: 1, tokens: 1 }, name: 'rag_chunk_tokens' },
        {
          keys: { tenantId: 1, collectionId: 1, tokens: 1 },
          name: 'rag_chunk_tenant_tokens',
        },
        {
          keys: { tenantId: 1, collectionId: 1 },
          name: 'rag_chunk_tenant_collection',
        },
      ]),
    );
  });

  it('scopes chunk writes and searches to the active tenant', async () => {
    const docs: MongoChunkDoc[] = [];
    const matches = (doc: MongoChunkDoc, filter: Record<string, unknown>) => {
      if (doc.collectionId !== filter.collectionId) return false;
      const tenantId = filter.tenantId;
      if (typeof tenantId === 'string' && doc.tenantId !== tenantId) return false;
      const or = filter.$or as Array<Record<string, unknown>> | undefined;
      if (Array.isArray(or)) {
        const ok = or.some((clause) => {
          if ('tenantId' in clause && typeof clause.tenantId === 'string') {
            return doc.tenantId === clause.tenantId;
          }
          if (clause.tenantId && typeof clause.tenantId === 'object') {
            return (clause.tenantId as { $exists?: boolean }).$exists === false
              ? doc.tenantId === undefined
              : false;
          }
          return false;
        });
        if (!ok) return false;
      }
      if (filter.tokens && typeof filter.tokens === 'object') {
        const tokensFilter = filter.tokens as { $in?: string[]; $exists?: boolean };
        if (tokensFilter.$exists === false) return doc.tokens === undefined;
        if (Array.isArray(tokensFilter.$in)) {
          return (doc.tokens ?? []).some((token) => tokensFilter.$in?.includes(token));
        }
      }
      return true;
    };
    const collection: MongoChunkCollection = {
      createIndex: jest.fn().mockResolvedValue('ok'),
      bulkWrite: jest.fn(async (ops: unknown[]) => {
        for (const op of ops as Array<{ updateOne: { update: { $set: MongoChunkDoc } } }>) {
          const doc = op.updateOne.update.$set;
          const index = docs.findIndex(
            (entry) =>
              entry.collectionId === doc.collectionId &&
              entry.documentId === doc.documentId &&
              entry.chunkIndex === doc.chunkIndex,
          );
          if (index >= 0) docs[index] = doc;
          else docs.push(doc);
        }
        return { ok: 1 };
      }),
      find: jest.fn((filter: Record<string, unknown>) => ({
        toArray: async () => docs.filter((doc) => matches(doc, filter)),
      })),
      deleteMany: jest.fn(async (filter: Record<string, unknown>) => {
        const before = docs.length;
        for (let i = docs.length - 1; i >= 0; i -= 1) {
          if (matches(docs[i], filter)) docs.splice(i, 1);
        }
        return { deletedCount: before - docs.length };
      }),
      countDocuments: jest.fn(async (filter: Record<string, unknown>) => {
        if (filter.collectionId === undefined) return docs.length;
        return docs.filter((doc) => matches(doc, filter)).length;
      }),
    };
    let activeTenant = 'tenant-a';
    const store = new MongoVectorStore({
      collection: () => collection,
      tenantId: () => activeTenant,
    });
    await store.upsertChunk('shared-collection-id', {
      collectionId: 'shared-collection-id',
      documentId: 'doc-a',
      chunkIndex: 0,
      text: 'alpha secret',
    });
    activeTenant = 'tenant-b';
    await store.upsertChunk('shared-collection-id', {
      collectionId: 'shared-collection-id',
      documentId: 'doc-b',
      chunkIndex: 0,
      text: 'beta secret',
    });

    const tenantBHits = await store.semanticSearch('shared-collection-id', 'secret', 10);
    expect(tenantBHits.map((chunk) => chunk.documentId)).toEqual(['doc-b']);
    expect(await store.countChunks('shared-collection-id')).toBe(1);
    activeTenant = 'tenant-a';
    const tenantAHits = await store.semanticSearch('shared-collection-id', 'secret', 10);
    expect(tenantAHits.map((chunk) => chunk.documentId)).toEqual(['doc-a']);
  });
});
