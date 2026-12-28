import { backfillMemoryEmbeddings, createMemoryVectorRecall } from './vectorIndex';

const NOW = new Date('2026-12-26T12:00:00.000Z');

describe('createMemoryVectorRecall', () => {
  it('embeds only the query once and scores persisted vectors', async () => {
    const embedder = { embed: jest.fn(async () => [[1, 0]]) };
    const listWithVectors = jest.fn(async () => [
      { key: 'city', value: 'Pune', embeddingVector: [1, 0], updated_at: NOW },
      { key: 'drink', value: 'chai', embeddingVector: [0, 1], updated_at: NOW },
      {
        key: 'expired',
        value: 'Pune',
        embeddingVector: [1, 0],
        expiresAt: '2026-01-01T00:00:00.000Z',
      },
    ]);
    const recall = createMemoryVectorRecall({
      userId: 'u-1',
      embedder,
      store: { listWithVectors },
    });

    const hits = await recall({ query: 'where do i live', limit: 5, now: NOW });

    expect(embedder.embed).toHaveBeenCalledTimes(1);
    expect(embedder.embed).toHaveBeenCalledWith(['where do i live']);
    expect(hits?.map((hit) => hit.key)).toEqual(['city']);
    expect(hits?.[0]).not.toHaveProperty('embeddingVector');
  });

  it('prefers a native vector search and falls back to stored vectors when it throws', async () => {
    const embedder = { embed: jest.fn(async () => [[1, 0]]) };
    const nativeHit = { key: 'native', value: 'hit', updated_at: NOW };
    const searchByVector = jest.fn(async () => [nativeHit]);
    const listWithVectors = jest.fn(async () => [
      { key: 'stored', value: 'hit', embeddingVector: [1, 0], updated_at: NOW },
    ]);
    const nativeRecall = createMemoryVectorRecall({
      userId: 'u-1',
      embedder,
      store: { searchByVector, listWithVectors },
    });
    expect((await nativeRecall({ query: 'q', limit: 5, now: NOW }))?.map((m) => m.key)).toEqual([
      'native',
    ]);
    expect(listWithVectors).not.toHaveBeenCalled();

    searchByVector.mockRejectedValueOnce(new Error('index down'));
    const fallbackRecall = createMemoryVectorRecall({
      userId: 'u-1',
      embedder,
      store: { searchByVector, listWithVectors },
    });
    expect((await fallbackRecall({ query: 'q', limit: 5, now: NOW }))?.map((m) => m.key)).toEqual([
      'stored',
    ]);
  });

  it('returns null when embedding fails so recall falls back deterministically', async () => {
    const recall = createMemoryVectorRecall({
      userId: 'u-1',
      embedder: {
        embed: jest.fn(async () => {
          throw new Error('provider down');
        }),
      },
      store: { listWithVectors: jest.fn(async () => []) },
    });
    await expect(recall({ query: 'city', limit: 5, now: NOW })).resolves.toBeNull();
  });
});

describe('backfillMemoryEmbeddings', () => {
  it('embeds missing memories in batches and persists vectors', async () => {
    const embedder = {
      embed: jest.fn(async (texts: string[]) => texts.map(() => [1, 0])),
    };
    const setEmbedding = jest.fn(async () => ({ ok: true }));
    const listMissing = jest.fn(async () => [
      { _id: 'm1', key: 'city', value: 'Pune' },
      { _id: 'm2', key: 'drink', value: 'chai' },
      { _id: 'm3', key: 'broken', value: '' },
    ]);
    const result = await backfillMemoryEmbeddings({
      userId: 'u-1',
      embedder,
      store: { listMissing, setEmbedding },
      batchSize: 1,
    });

    expect(result).toEqual({ scanned: 3, embedded: 2, skipped: 1, failed: 0 });
    expect(embedder.embed).toHaveBeenCalledTimes(2);
    expect(setEmbedding).toHaveBeenCalledWith({
      userId: 'u-1',
      id: 'm1',
      vectorId: 'memory:m1',
      dimensions: 2,
      vector: [1, 0],
    });
  });

  it('counts a failed batch without aborting the rest', async () => {
    const embedder = {
      embed: jest
        .fn()
        .mockRejectedValueOnce(new Error('batch down'))
        .mockResolvedValueOnce([[1, 0]]),
    };
    const setEmbedding = jest.fn(async () => ({ ok: true }));
    const result = await backfillMemoryEmbeddings({
      userId: 'u-1',
      embedder,
      store: {
        listMissing: async () => [
          { _id: 'm1', key: 'a', value: 'one' },
          { _id: 'm2', key: 'b', value: 'two' },
        ],
        setEmbedding,
      },
      batchSize: 1,
    });
    expect(result).toEqual({ scanned: 2, embedded: 1, skipped: 0, failed: 1 });
  });
});
