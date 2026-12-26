import type { MemoryRelevanceRecord } from './relevance';
import { rankMemoriesForQuery } from './relevance';

/**
 * Deterministic memory recall with an explicit fallback. No vector provider is
 * shipped; callers may inject an external `vectorSearch` seam. When that seam
 * is absent, null, or throws, recall ranks live memories with the existing
 * relevance helpers and reports why it fell back.
 */
export const MEMORY_RECALL_DEFAULT_LIMIT = 5;
export const MEMORY_RECALL_MAX_LIMIT = 20;
export const MEMORY_RECALL_MAX_QUERY_LENGTH = 200;

export type MemoryRecallMode = 'vector' | 'deterministic';
export type MemoryRecallFallbackReason = 'vector_not_configured' | 'vector_unavailable';

export interface MemoryRecallResult<T> {
  memories: T[];
  mode: MemoryRecallMode;
  fallback: boolean;
  fallbackReason?: MemoryRecallFallbackReason;
  query: string;
  limit: number;
}

export type MemoryVectorRecallFn<T> = (params: {
  query: string;
  limit: number;
  now: Date;
}) => Promise<readonly T[] | null>;

export interface RecallMemoriesParams<T extends MemoryRelevanceRecord> {
  memories: readonly T[];
  query: string;
  limit?: number;
  now?: Date;
  vectorSearch?: MemoryVectorRecallFn<T> | null;
}

function normalizeLimit(limit: number | undefined): number {
  if (limit == null || !Number.isFinite(limit) || limit <= 0) {
    return MEMORY_RECALL_DEFAULT_LIMIT;
  }
  return Math.min(Math.floor(limit), MEMORY_RECALL_MAX_LIMIT);
}

export async function recallMemories<T extends MemoryRelevanceRecord>(
  params: RecallMemoriesParams<T>,
): Promise<MemoryRecallResult<T>> {
  const now = params.now ?? new Date();
  const query = String(params.query ?? '')
    .trim()
    .slice(0, MEMORY_RECALL_MAX_QUERY_LENGTH);
  const limit = normalizeLimit(params.limit);

  if (params.vectorSearch != null) {
    try {
      const vectorHits = await params.vectorSearch({ query, limit, now });
      if (Array.isArray(vectorHits)) {
        return {
          memories: vectorHits.slice(0, limit),
          mode: 'vector',
          fallback: false,
          query,
          limit,
        };
      }
    } catch {
      // External recall is optional; deterministic ranking below is the guarantee.
    }
    return {
      memories: rankMemoriesForQuery(params.memories, query, now).slice(0, limit),
      mode: 'deterministic',
      fallback: true,
      fallbackReason: 'vector_unavailable',
      query,
      limit,
    };
  }

  return {
    memories: rankMemoriesForQuery(params.memories, query, now).slice(0, limit),
    mode: 'deterministic',
    fallback: true,
    fallbackReason: 'vector_not_configured',
    query,
    limit,
  };
}
