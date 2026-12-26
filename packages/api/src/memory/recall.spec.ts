import { MEMORY_RECALL_MAX_LIMIT, recallMemories } from './recall';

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
});
