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
});
