import type { MemoryRelevanceRecord } from './relevance';
import {
  RAG_EMBEDDING_API_KEY,
  RAG_EMBEDDING_API_URL,
  RAG_EMBEDDING_DIMENSION,
  RAG_EMBEDDING_MODEL,
  DEFAULT_EMBEDDING_DIMENSION,
  DEFAULT_EMBEDDING_MODEL,
} from '../rag/wiring';
import { isMemoryActive, rankMemoriesForQuery } from './relevance';
import { createOpenAIEmbeddings } from '../rag/openaiEmbeddings';
import { cosineSimilarity } from '../rag/semanticSearch';

/**
 * Memory recall: an injected vector seam first, then an optional embedding
 * similarity reranker over a bounded candidate set (configured from the same
 * RAG_EMBEDDING_* env as knowledge retrieval), and finally deterministic
 * relevance ranking with an explicit fallback reason.
 */
export const MEMORY_RECALL_DEFAULT_LIMIT = 5;
export const MEMORY_RECALL_MAX_LIMIT = 20;
export const MEMORY_RECALL_MAX_QUERY_LENGTH = 200;
/** Candidate memories embedded per recall; bounds the provider call size. */
export const MEMORY_RECALL_MAX_CANDIDATES = 50;
export const MEMORY_RECALL_MIN_SIMILARITY = 0.2;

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

/** Batch embedder shape (same as the RAG ingest `ChunkEmbedder`). */
export interface MemoryRecallEmbeddingProvider {
  embed(texts: string[]): Promise<number[][]>;
}

export interface RecallMemoriesParams<T extends MemoryRelevanceRecord> {
  memories: readonly T[];
  query: string;
  limit?: number;
  now?: Date;
  vectorSearch?: MemoryVectorRecallFn<T> | null;
  embeddings?: MemoryRecallEmbeddingProvider | null;
  minSimilarity?: number;
}

export interface CreateMemoryRecallEmbeddingProviderOptions {
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
}

function normalizeLimit(limit: number | undefined): number {
  if (limit == null || !Number.isFinite(limit) || limit <= 0) {
    return MEMORY_RECALL_DEFAULT_LIMIT;
  }
  return Math.min(Math.floor(limit), MEMORY_RECALL_MAX_LIMIT);
}

function positiveDimension(raw: string | undefined, fallback: number): number {
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * Build an embedding provider from the RAG embedding env, or null when
 * `RAG_EMBEDDING_API_URL` is unset. Any OpenAI-compatible `/embeddings`
 * endpoint works; no provider is bundled or reached without configuration.
 */
export function createMemoryRecallEmbeddingProvider(
  options: CreateMemoryRecallEmbeddingProviderOptions = {},
): MemoryRecallEmbeddingProvider | null {
  const env = options.env ?? process.env;
  const baseURL = (env[RAG_EMBEDDING_API_URL] ?? '').trim();
  if (baseURL.length === 0) {
    return null;
  }
  const { chunkEmbedder } = createOpenAIEmbeddings({
    baseURL,
    apiKey: env[RAG_EMBEDDING_API_KEY] ?? '',
    model: (env[RAG_EMBEDDING_MODEL] ?? '').trim() || DEFAULT_EMBEDDING_MODEL,
    dimension: positiveDimension(env[RAG_EMBEDDING_DIMENSION], DEFAULT_EMBEDDING_DIMENSION),
    fetchImpl: options.fetchImpl,
  });
  return { embed: (texts) => chunkEmbedder.embed(texts) };
}

function isUsableVector(vector: unknown): vector is number[] {
  return (
    Array.isArray(vector) &&
    vector.length > 0 &&
    vector.every((value) => typeof value === 'number' && Number.isFinite(value))
  );
}

function memoryText(memory: MemoryRelevanceRecord): string {
  return `${memory.key}: ${memory.value}`;
}

function deterministicResult<T extends MemoryRelevanceRecord>(
  params: RecallMemoriesParams<T>,
  query: string,
  limit: number,
  now: Date,
  fallbackReason: MemoryRecallFallbackReason,
): MemoryRecallResult<T> {
  return {
    memories: rankMemoriesForQuery(params.memories, query, now).slice(0, limit),
    mode: 'deterministic',
    fallback: true,
    fallbackReason,
    query,
    limit,
  };
}

function boundedCandidates<T extends MemoryRelevanceRecord>(
  memories: readonly T[],
  now: Date,
): T[] {
  return memories
    .filter((memory) => isMemoryActive(memory, now))
    .map((memory, index) => ({ memory, index }))
    .sort((a, b) => {
      const aUpdated = a.memory.updated_at ? new Date(a.memory.updated_at).getTime() : 0;
      const bUpdated = b.memory.updated_at ? new Date(b.memory.updated_at).getTime() : 0;
      const aTime = Number.isFinite(aUpdated) ? aUpdated : 0;
      const bTime = Number.isFinite(bUpdated) ? bUpdated : 0;
      if (bTime !== aTime) {
        return bTime - aTime;
      }
      const keyDiff = String(a.memory.key ?? '').localeCompare(String(b.memory.key ?? ''));
      return keyDiff !== 0 ? keyDiff : a.index - b.index;
    })
    .slice(0, MEMORY_RECALL_MAX_CANDIDATES)
    .map((entry) => entry.memory);
}

async function embeddingRecall<T extends MemoryRelevanceRecord>(
  params: RecallMemoriesParams<T>,
  query: string,
  limit: number,
  now: Date,
): Promise<MemoryRecallResult<T> | null> {
  const provider = params.embeddings;
  if (provider == null) {
    return null;
  }
  if (query === '') {
    return { memories: [], mode: 'vector', fallback: false, query, limit };
  }
  const candidates = boundedCandidates(params.memories, now);
  if (candidates.length === 0) {
    return { memories: [], mode: 'vector', fallback: false, query, limit };
  }

  try {
    const vectors = await provider.embed([query, ...candidates.map(memoryText)]);
    if (!Array.isArray(vectors) || vectors.length !== candidates.length + 1) {
      return null;
    }
    const queryVector = vectors[0];
    if (!isUsableVector(queryVector)) {
      return null;
    }
    const minSimilarity =
      params.minSimilarity != null && Number.isFinite(params.minSimilarity)
        ? params.minSimilarity
        : MEMORY_RECALL_MIN_SIMILARITY;

    const scored: Array<{ memory: T; score: number; index: number }> = [];
    for (let i = 0; i < candidates.length; i += 1) {
      const vector = vectors[i + 1];
      if (!isUsableVector(vector) || vector.length !== queryVector.length) {
        return null;
      }
      const score = cosineSimilarity(queryVector, vector);
      if (score >= minSimilarity) {
        scored.push({ memory: candidates[i], score, index: i });
      }
    }
    scored.sort((a, b) => {
      if (b.score !== a.score) {
        return b.score - a.score;
      }
      return a.index - b.index;
    });
    return {
      memories: scored.slice(0, limit).map((entry) => entry.memory),
      mode: 'vector',
      fallback: false,
      query,
      limit,
    };
  } catch {
    return null;
  }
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
    return deterministicResult(params, query, limit, now, 'vector_unavailable');
  }

  if (params.embeddings != null) {
    const result = await embeddingRecall(params, query, limit, now);
    if (result != null) {
      return result;
    }
    return deterministicResult(params, query, limit, now, 'vector_unavailable');
  }

  return deterministicResult(params, query, limit, now, 'vector_not_configured');
}
