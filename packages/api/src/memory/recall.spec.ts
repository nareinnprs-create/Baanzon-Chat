import {
  MEMORY_RECALL_MAX_CANDIDATES,
  MEMORY_RECALL_MAX_LIMIT,
  createMemoryRecallEmbeddingProvider,
  recallMemories,
} from './recall';

const NOW = new Date('2026-12-26T12:00:00.000Z');

const memories = [
  { key: 'city', value: 'Pune', updated_at: '2026-12-20T00:00:00.000Z' },
  { key: 'old_city', value: 'Pune', updated_at: '2026-01-01T00:00:00.000Z' },
  { key: 'drink', value: 'masala chai', updated_at: NOW },
  { key: 'expired_city', value: 'Pune', expiresAt: '2026-12-01T00:00:00.000Z' },
];

describe('recallMemories', () => {
  it('falls back to deterministic relevance ranking with an explicit reason', async () => {
    const result = await recallMemories({ memories, query: 'city', now: NOW });

    expect(result.mode).toBe('deterministic');
    expect(result.fallback).toBe(true);
    expect(result.fallbackReason).toBe('vector_not_configured');
    expect(result.query).toBe('city');
    expect(result.limit).toBe(5);
    expect(result.memories.map((memory) => memory.key)).toEqual(['city', 'old_city']);
  });

  it('returns no matches for blank or unrelated queries and respects limit bounds', async () => {
    expect((await recallMemories({ memories, query: '   ', now: NOW })).memories).toEqual([]);
    expect((await recallMemories({ memories, query: 'zebra', now: NOW })).memories).toEqual([]);

    const capped = await recallMemories({ memories, query: 'city', limit: 1, now: NOW });
    expect(capped.memories).toHaveLength(1);

    const huge = await recallMemories({ memories, query: 'city', limit: 500, now: NOW });
    expect(huge.limit).toBe(MEMORY_RECALL_MAX_LIMIT);

    const invalid = await recallMemories({ memories, query: 'city', limit: -3, now: NOW });
    expect(invalid.limit).toBe(5);
  });

  it('uses an injected vector seam when it returns hits', async () => {
    const vectorSearch = jest.fn(async () => [
      { key: 'semantic', value: 'found by vector', updated_at: NOW },
    ]);
    const result = await recallMemories({
      memories,
      query: 'city',
      now: NOW,
      limit: 3,
      vectorSearch,
    });

    expect(vectorSearch).toHaveBeenCalledWith({ query: 'city', limit: 3, now: NOW });
    expect(result.mode).toBe('vector');
    expect(result.fallback).toBe(false);
    expect(result.fallbackReason).toBeUndefined();
    expect(result.memories.map((memory) => memory.key)).toEqual(['semantic']);
  });

  it('falls back deterministically when the vector seam returns null or throws', async () => {
    const nullSeam = await recallMemories({
      memories,
      query: 'city',
      now: NOW,
      vectorSearch: jest.fn(async () => null),
    });
    expect(nullSeam.mode).toBe('deterministic');
    expect(nullSeam.fallback).toBe(true);
    expect(nullSeam.fallbackReason).toBe('vector_unavailable');
    expect(nullSeam.memories.map((memory) => memory.key)).toEqual(['city', 'old_city']);

    const failing = await recallMemories({
      memories,
      query: 'city',
      now: NOW,
      vectorSearch: jest.fn(async () => {
        throw new Error('vector down');
      }),
    });
    expect(failing.mode).toBe('deterministic');
    expect(failing.fallbackReason).toBe('vector_unavailable');
    expect(failing.memories.map((memory) => memory.key)).toEqual(['city', 'old_city']);
  });

  it('reranks bounded candidates by embedding similarity when a provider is supplied', async () => {
    const provider = {
      embed: jest.fn(async (texts: string[]) =>
        texts.map((text) => {
          if (text === 'where do i live') return [1, 0];
          if (text.includes('Pune')) return [1, 0];
          if (text.includes('masala chai')) return [0, 1];
          return [0.5, 0.5];
        }),
      ),
    };
    const result = await recallMemories({
      memories,
      query: 'where do i live',
      now: NOW,
      limit: 2,
      embeddings: provider,
    });

    expect(provider.embed).toHaveBeenCalledTimes(1);
    const embeddedTexts = provider.embed.mock.calls[0][0];
    expect(embeddedTexts[0]).toBe('where do i live');
    expect(embeddedTexts).toHaveLength(1 + 3);
    expect(result.mode).toBe('vector');
    expect(result.fallback).toBe(false);
    expect(result.fallbackReason).toBeUndefined();
    expect(result.memories.map((memory) => memory.key)).toEqual(['city', 'old_city']);
  });

  it('bounds the number of candidates embedded per recall', async () => {
    const many = Array.from({ length: MEMORY_RECALL_MAX_CANDIDATES + 10 }, (_, i) => ({
      key: `memory_${i}`,
      value: `value ${i}`,
      updated_at: NOW,
    }));
    const provider = { embed: jest.fn(async (texts: string[]) => texts.map(() => [1, 0])) };
    const result = await recallMemories({
      memories: many,
      query: 'anything',
      now: NOW,
      embeddings: provider,
    });

    expect(provider.embed.mock.calls[0][0]).toHaveLength(1 + MEMORY_RECALL_MAX_CANDIDATES);
    expect(result.mode).toBe('vector');
  });

  it('falls back deterministically when embeddings throw or return unusable vectors', async () => {
    const throwing = await recallMemories({
      memories,
      query: 'city',
      now: NOW,
      embeddings: {
        embed: jest.fn(async () => {
          throw new Error('embedding down');
        }),
      },
    });
    expect(throwing.mode).toBe('deterministic');
    expect(throwing.fallbackReason).toBe('vector_unavailable');
    expect(throwing.memories.map((memory) => memory.key)).toEqual(['city', 'old_city']);

    const wrongCount = await recallMemories({
      memories,
      query: 'city',
      now: NOW,
      embeddings: { embed: jest.fn(async () => [[1, 0]]) },
    });
    expect(wrongCount.mode).toBe('deterministic');
    expect(wrongCount.fallbackReason).toBe('vector_unavailable');

    const dimensionMismatch = await recallMemories({
      memories,
      query: 'city',
      now: NOW,
      embeddings: {
        embed: jest.fn(async (texts: string[]) =>
          texts.map((_, index) => (index === 0 ? [1, 0] : [1])),
        ),
      },
    });
    expect(dimensionMismatch.mode).toBe('deterministic');
    expect(dimensionMismatch.fallbackReason).toBe('vector_unavailable');
  });

  it('builds an env-configured provider and calls an OpenAI-compatible endpoint', async () => {
    expect(createMemoryRecallEmbeddingProvider({ env: {} })).toBeNull();
    expect(
      createMemoryRecallEmbeddingProvider({ env: { RAG_EMBEDDING_API_URL: '  ' } }),
    ).toBeNull();

    const fetchImpl = jest.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}'));
      return {
        ok: true,
        status: 200,
        statusText: 'OK',
        json: async () => ({
          data: body.input.map((text: string, index: number) => ({
            index,
            embedding: text === 'where do i live' || text.includes('Pune') ? [1, 0] : [0, 1],
          })),
        }),
      } as unknown as Response;
    });
    const provider = createMemoryRecallEmbeddingProvider({
      env: {
        RAG_EMBEDDING_API_URL: 'https://embed.example/v1',
        RAG_EMBEDDING_API_KEY: 'secret',
        RAG_EMBEDDING_MODEL: 'embed-small',
      },
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(provider).not.toBeNull();

    const result = await recallMemories({
      memories,
      query: 'where do i live',
      now: NOW,
      embeddings: provider,
    });

    expect(fetchImpl).toHaveBeenCalledWith(
      'https://embed.example/v1/embeddings',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: 'Bearer secret' }),
      }),
    );
    const requestBody = JSON.parse(
      String(
        (fetchImpl.mock.calls[0] as unknown[])[1] &&
          (fetchImpl.mock.calls[0] as [string, RequestInit])[1].body,
      ),
    );
    expect(requestBody.model).toBe('embed-small');
    expect(requestBody.input[0]).toBe('where do i live');
    expect(result.mode).toBe('vector');
    expect(result.memories.map((memory) => memory.key)).toEqual(['city', 'old_city']);
  });
});
