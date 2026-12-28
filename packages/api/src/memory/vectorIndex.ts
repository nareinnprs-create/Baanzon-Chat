import type { MemoryRelevanceRecord } from './relevance';
import type { MemoryRecallEmbeddingProvider, MemoryVectorRecallFn } from './recall';
import { isMemoryActive } from './relevance';
import { cosineSimilarity } from '../rag/semanticSearch';

/**
 * Persistent memory vector index helpers.
 *
 * Memories keep their embedding vector on the row (`embeddingVector`), so a
 * recall embeds only the query once and scores stored vectors. When the store
 * exposes a native `searchByVector` (pgvector / Atlas) that path runs first and
 * the stored-vector scan is the fallback. Both are bounded.
 */

export const MEMORY_VECTOR_INDEX_DEFAULT_LIMIT = 200;
export const MEMORY_VECTOR_INDEX_MAX_LIMIT = 500;
export const MEMORY_BACKFILL_DEFAULT_LIMIT = 50;
export const MEMORY_BACKFILL_MAX_LIMIT = 200;

export type MemoryVectorRecord<T> = T & { embeddingVector?: number[] };

export interface MemoryVectorStore<T extends MemoryRelevanceRecord> {
  /** Stored vectors for one user, bounded. */
  listWithVectors?(params: { userId: string; limit: number }): Promise<MemoryVectorRecord<T>[]>;
  /** Optional native vector search (pgvector/Atlas); null/throw falls back to the scan. */
  searchByVector?(params: {
    userId: string;
    queryVector: number[];
    limit: number;
    minSimilarity: number;
  }): Promise<MemoryVectorRecord<T>[] | null>;
}

export interface CreateMemoryVectorRecallOptions<T extends MemoryRelevanceRecord> {
  userId: string;
  embedder: MemoryRecallEmbeddingProvider;
  store: MemoryVectorStore<T>;
  minSimilarity?: number;
  maxCandidates?: number;
}

function usableVector(vector: unknown): vector is number[] {
  return (
    Array.isArray(vector) &&
    vector.length > 0 &&
    vector.every((value) => typeof value === 'number' && Number.isFinite(value))
  );
}

function memoryText(memory: MemoryRelevanceRecord): string {
  return `${memory.key}: ${memory.value}`;
}

function clampLimit(value: number | undefined, fallback: number, max: number): number {
  if (value == null || !Number.isFinite(value) || value <= 0) {
    return fallback;
  }
  return Math.min(Math.floor(value), max);
}

/**
 * Builds a `MemoryVectorRecallFn` backed by persisted memory vectors.
 * Returns null when the query cannot be embedded, the store has no stored
 * vectors, or the provider/store fails — `recallMemories` then falls back.
 */
export function createMemoryVectorRecall<T extends MemoryRelevanceRecord>(
  options: CreateMemoryVectorRecallOptions<T>,
): MemoryVectorRecallFn<T> {
  const { userId, embedder, store } = options;
  const minSimilarity = options.minSimilarity ?? 0.2;
  const maxCandidates = clampLimit(
    options.maxCandidates,
    MEMORY_VECTOR_INDEX_DEFAULT_LIMIT,
    MEMORY_VECTOR_INDEX_MAX_LIMIT,
  );

  return async ({ query, limit, now }) => {
    const trimmed = String(query ?? '').trim();
    if (!trimmed) {
      return [];
    }
    try {
      const vectors = await embedder.embed([trimmed]);
      const queryVector = Array.isArray(vectors) ? vectors[0] : undefined;
      if (!usableVector(queryVector)) {
        return null;
      }

      if (typeof store.searchByVector === 'function') {
        try {
          const native = await store.searchByVector({
            userId,
            queryVector,
            limit,
            minSimilarity,
          });
          if (Array.isArray(native)) {
            return native
              .filter((memory) => isMemoryActive(memory, now))
              .slice(0, limit)
              .map((memory) => memory as T);
          }
        } catch {
          // Native index unavailable; the stored-vector scan below is the fallback.
        }
      }

      if (typeof store.listWithVectors !== 'function') {
        return null;
      }
      const rows = await store.listWithVectors({ userId, limit: maxCandidates });
      const scored: Array<{ memory: T; score: number; index: number }> = [];
      for (let index = 0; index < rows.length; index += 1) {
        const row = rows[index];
        if (!isMemoryActive(row, now) || !usableVector(row.embeddingVector)) {
          continue;
        }
        if (row.embeddingVector.length !== queryVector.length) {
          continue;
        }
        const score = cosineSimilarity(queryVector, row.embeddingVector);
        if (score >= minSimilarity) {
          const { embeddingVector: _vector, ...memory } = row;
          scored.push({ memory: memory as T, score, index });
        }
      }
      scored.sort((a, b) => {
        if (b.score !== a.score) {
          return b.score - a.score;
        }
        return a.index - b.index;
      });
      return scored.slice(0, limit).map((entry) => entry.memory);
    } catch {
      return null;
    }
  };
}

export interface BackfillMemoryEmbeddingsStore {
  listMissing(params: { userId: string; limit: number }): Promise<
    Array<{
      _id?: unknown;
      id?: string;
      key: string;
      value: string;
    }>
  >;
  setEmbedding(params: {
    userId: string;
    id: string;
    vectorId: string;
    model?: string;
    dimensions?: number;
    vector: number[];
  }): Promise<{ ok: boolean }>;
}

export interface BackfillMemoryEmbeddingsParams {
  userId: string;
  embedder: MemoryRecallEmbeddingProvider;
  store: BackfillMemoryEmbeddingsStore;
  limit?: number;
  batchSize?: number;
  model?: string;
}

export interface BackfillMemoryEmbeddingsResult {
  scanned: number;
  embedded: number;
  skipped: number;
  failed: number;
}

function memoryIdOf(memory: { _id?: unknown; id?: string }): string {
  if (memory.id != null) {
    return String(memory.id);
  }
  return memory._id == null ? '' : String(memory._id);
}

/**
 * Embeds memories that have no persisted vector yet, in bounded batches.
 * One bad row is counted and skipped; it never aborts the whole backfill.
 */
export async function backfillMemoryEmbeddings(
  params: BackfillMemoryEmbeddingsParams,
): Promise<BackfillMemoryEmbeddingsResult> {
  const limit = clampLimit(
    params.limit,
    MEMORY_BACKFILL_DEFAULT_LIMIT,
    MEMORY_BACKFILL_MAX_LIMIT,
  );
  const batchSize = clampLimit(params.batchSize, 20, limit);
  const rows = await params.store.listMissing({ userId: params.userId, limit });
  const result: BackfillMemoryEmbeddingsResult = {
    scanned: rows.length,
    embedded: 0,
    skipped: 0,
    failed: 0,
  };
  const pending = rows.filter((row) => {
    const id = memoryIdOf(row);
    if (!id || !String(row.key ?? '').trim() || !String(row.value ?? '').trim()) {
      result.skipped += 1;
      return false;
    }
    return true;
  });

  for (let start = 0; start < pending.length; start += batchSize) {
    const batch = pending.slice(start, start + batchSize);
    let vectors: number[][];
    try {
      vectors = await params.embedder.embed(batch.map(memoryText));
    } catch {
      result.failed += batch.length;
      continue;
    }
    if (!Array.isArray(vectors) || vectors.length !== batch.length) {
      result.failed += batch.length;
      continue;
    }
    for (let index = 0; index < batch.length; index += 1) {
      const vector = vectors[index];
      const id = memoryIdOf(batch[index]);
      if (!usableVector(vector)) {
        result.failed += 1;
        continue;
      }
      try {
        const saved = await params.store.setEmbedding({
          userId: params.userId,
          id,
          vectorId: `memory:${id}`,
          ...(params.model ? { model: params.model } : {}),
          dimensions: vector.length,
          vector,
        });
        if (saved?.ok) {
          result.embedded += 1;
        } else {
          result.failed += 1;
        }
      } catch {
        result.failed += 1;
      }
    }
  }
  return result;
}
