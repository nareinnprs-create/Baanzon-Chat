import type { KnowledgeCollection } from './types';
import type { ChunkEmbedder } from './embeddings';
import { createKnowledgeConnectorSync, extractConnectorItems } from './connectorSync';
import { InMemoryVectorStore } from './vectorStores';
import { createRagService } from './service';
import { createRagRoutes } from './routes';

function makeKnowledgeStore(collection: KnowledgeCollection) {
  const rows = new Map<string, KnowledgeCollection>([[collection.id, collection]]);
  return {
    rows,
    createCollection: jest.fn(async (input: KnowledgeCollection) => {
      rows.set(input.id, input);
      return input;
    }),
    getCollection: jest.fn(async (userId: string, id: string) => {
      const row = rows.get(id);
      return row && (row.userId === userId || row.scope === 'global') ? row : null;
    }),
    listCollections: jest.fn(async (userId: string) =>
      [...rows.values()].filter((row) => row.userId === userId || row.scope === 'global'),
    ),
    updateCollection: jest.fn(async () => null),
    bumpCollectionStats: jest.fn(async (userId: string, id: string, delta) => {
      const row = rows.get(id);
      if (!row || row.userId !== userId) return null;
      const next = {
        ...row,
        documentCount: row.documentCount + delta.documentDelta,
        chunkCount: row.chunkCount + delta.chunkDelta,
      };
      rows.set(id, next);
      return next;
    }),
    deleteCollection: jest.fn(async () => false),
  };
}

function baseCollection(overrides: Partial<KnowledgeCollection> = {}): KnowledgeCollection {
  return {
    id: 'col-1',
    userId: 'u-1',
    name: 'Handbook',
    scope: 'private',
    chunkSize: 200,
    chunkOverlap: 0,
    documentCount: 0,
    chunkCount: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

const CONFIG = {
  chunkSize: 200,
  chunkOverlap: 0,
  hybridAlpha: 0.5,
  candidateK: 10,
  topK: 5,
  minScore: 0.1,
};

describe('RagService reindexCollection', () => {
  it('re-embeds stored chunks and reports counts', async () => {
    const vectorStore = new InMemoryVectorStore();
    const knowledgeStore = makeKnowledgeStore(baseCollection());
    const embedder: ChunkEmbedder = {
      embed: jest.fn(async (texts: string[]) => texts.map(() => [0.5, 0.5])),
    };
    const service = createRagService({ config: CONFIG, knowledgeStore, vectorStore, embedder });
    const added = await service.addDocument({
      userId: 'u-1',
      collectionId: 'col-1',
      content: 'the invoice total is 1250 rupees',
    });

    // Wipe stored vectors to simulate legacy chunks that need backfilling.
    const chunks = await vectorStore.listChunks('col-1');
    await vectorStore.upsertChunks(
      'col-1',
      chunks.map(({ embedding: _embedding, ...chunk }) => chunk),
    );

    const result = await service.reindexCollection!('u-1', 'col-1');
    expect(result).toMatchObject({ collectionId: 'col-1', chunks: added.chunkCount });
    expect(result?.embedded).toBeGreaterThan(0);
    const reindexed = await vectorStore.listChunks('col-1');
    expect(reindexed.every((chunk) => Array.isArray(chunk.embedding))).toBe(true);
  });

  it('returns null for a missing collection and 409 when no embedder is configured', async () => {
    const vectorStore = new InMemoryVectorStore();
    const knowledgeStore = makeKnowledgeStore(baseCollection());
    const withoutEmbedder = createRagService({ config: CONFIG, knowledgeStore, vectorStore });
    await expect(withoutEmbedder.reindexCollection!('u-1', 'missing')).resolves.toBeNull();
    await expect(withoutEmbedder.reindexCollection!('u-1', 'col-1')).rejects.toMatchObject({
      status: 409,
    });

    const withEmbedder = createRagService({
      config: CONFIG,
      knowledgeStore,
      vectorStore,
      embedder: { embed: jest.fn(async (texts: string[]) => texts.map(() => [1, 0])) },
    });
    await expect(withEmbedder.reindexCollection!('u-2', 'col-1')).resolves.toBeNull();
  });

  it('refuses a non-owner write on a global collection', async () => {
    const vectorStore = new InMemoryVectorStore();
    const knowledgeStore = makeKnowledgeStore(baseCollection({ scope: 'global' }));
    const service = createRagService({
      config: CONFIG,
      knowledgeStore,
      vectorStore,
      embedder: { embed: jest.fn(async (texts: string[]) => texts.map(() => [1, 0])) },
    });
    await expect(service.reindexCollection!('u-2', 'col-1')).rejects.toMatchObject({
      status: 403,
    });
  });
});

describe('RagService syncConnector', () => {
  it('ingests connector items and skips empty ones', async () => {
    const vectorStore = new InMemoryVectorStore();
    const knowledgeStore = makeKnowledgeStore(baseCollection());
    const connectorSync = jest.fn(async () => ({
      items: [
        {
          content: 'Drive doc about invoices',
          source: 'Invoices',
          metadata: { url: 'https://d/1' },
        },
        { content: '   ' },
      ],
      skipped: 1,
    }));
    const service = createRagService({
      config: CONFIG,
      knowledgeStore,
      vectorStore,
      connectorSync,
    });

    const result = await service.syncConnector!({
      userId: 'u-1',
      collectionId: 'col-1',
      provider: 'google-drive',
      operation: 'search',
      params: { query: 'invoices' },
    });

    expect(connectorSync).toHaveBeenCalledWith({
      userId: 'u-1',
      provider: 'google-drive',
      operation: 'search',
      params: { query: 'invoices' },
      limit: 20,
    });
    expect(result).toMatchObject({
      collectionId: 'col-1',
      provider: 'google-drive',
      operation: 'search',
      documents: 1,
      skipped: 2,
    });
    expect(result?.chunks).toBeGreaterThan(0);
    const snippets = await service.retrieve({
      userId: 'u-1',
      collectionId: 'col-1',
      query: 'invoices',
    });
    expect(snippets?.[0].metadata).toMatchObject({ connector: 'google-drive' });
  });

  it('returns null for a missing collection and 409 when sync is not configured', async () => {
    const vectorStore = new InMemoryVectorStore();
    const knowledgeStore = makeKnowledgeStore(baseCollection());
    const service = createRagService({ config: CONFIG, knowledgeStore, vectorStore });
    await expect(
      service.syncConnector!({ userId: 'u-1', collectionId: 'missing', provider: 'slack' }),
    ).resolves.toBeNull();
    await expect(
      service.syncConnector!({ userId: 'u-1', collectionId: 'col-1', provider: 'slack' }),
    ).rejects.toMatchObject({ status: 409 });
  });
});

describe('connector sync adapter', () => {
  it('flattens connector results into bounded documents', () => {
    const result = extractConnectorItems(
      {
        result: {
          files: [
            {
              id: 'f1',
              name: 'Report',
              webViewLink: 'https://drive/f1',
              description: 'Quarterly report text',
            },
            { id: 'f2', name: 'Empty' },
          ],
        },
      },
      10,
    );
    expect(result.items).toEqual([
      {
        content: 'Quarterly report text',
        source: 'Report',
        metadata: {
          connectorItemId: 'f1',
          title: 'Report',
          url: 'https://drive/f1',
        },
      },
    ]);
    expect(result.skipped).toBe(1);
  });

  it('maps connector errors to a RAG error status', async () => {
    const sync = createKnowledgeConnectorSync({
      executeTool: jest.fn(async () => {
        throw Object.assign(new Error('Not connected'), { status: 404 });
      }),
    });
    await expect(
      sync({ userId: 'u-1', provider: 'slack', operation: 'search', params: {}, limit: 5 }),
    ).rejects.toMatchObject({ status: 404, message: 'Not connected' });
  });
});

describe('RAG maintenance routes', () => {
  function createResponse() {
    const res: Record<string, unknown> = {};
    res.status = jest.fn(() => res);
    res.json = jest.fn(() => res);
    return res as unknown as import('express').Response;
  }

  it('POST reindex and sync route through the handlers', async () => {
    const ks = makeKnowledgeStore(baseCollection());
    const knowledgeMethods = {
      createKnowledgeCollection: ks.createCollection,
      getKnowledgeCollection: ks.getCollection,
      listKnowledgeCollections: ks.listCollections,
      countKnowledgeCollections: jest.fn(async () => 1),
      updateKnowledgeCollection: ks.updateCollection,
      bumpKnowledgeCollectionStats: ks.bumpCollectionStats,
      deleteKnowledgeCollection: ks.deleteCollection,
    };
    const routes = createRagRoutes({
      knowledgeMethods: knowledgeMethods as never,
      vectorStore: new InMemoryVectorStore(),
      embedder: { embed: jest.fn(async (texts: string[]) => texts.map(() => [1, 0])) },
      connectorSync: jest.fn(async () => ({
        items: [{ content: 'Slack message content', source: 'general' }],
        skipped: 0,
      })),
    });
    const request = (overrides: Record<string, unknown>) =>
      ({
        body: {},
        params: {},
        config: { rag: { disabled: false } },
        user: { id: 'u-1', role: 'USER' },
        ...overrides,
      }) as never;

    const syncRes = createResponse();
    await routes.syncConnector(
      request({
        params: { collectionId: 'col-1' },
        body: { provider: 'slack', operation: 'search', params: { query: 'hello' } },
      }),
      syncRes,
    );
    expect(syncRes.status).toHaveBeenCalledWith(200);
    expect(syncRes.json).toHaveBeenCalledWith(
      expect.objectContaining({ synced: true, documents: 1, provider: 'slack' }),
    );

    const reindexRes = createResponse();
    await routes.reindexCollection(request({ params: { collectionId: 'col-1' } }), reindexRes);
    expect(reindexRes.status).toHaveBeenCalledWith(200);
    expect(reindexRes.json).toHaveBeenCalledWith(
      expect.objectContaining({ reindexed: true, collectionId: 'col-1', chunks: 1 }),
    );

    const invalidRes = createResponse();
    await routes.syncConnector(
      request({ params: { collectionId: 'col-1' }, body: {} }),
      invalidRes,
    );
    expect(invalidRes.status).toHaveBeenCalledWith(400);
  });
});
