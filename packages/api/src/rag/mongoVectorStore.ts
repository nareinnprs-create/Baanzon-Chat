/**
 * Durable MongoDB `VectorStore`.
 *
 * The process-scoped `InMemoryVectorStore` starts empty on every restart, so a
 * knowledge collection's durable document/chunk ledger keeps counting chunks
 * whose vectors are gone. This store keeps the chunks in a collection instead,
 * keyed by `(collectionId, documentId, chunkIndex)`, and satisfies the same
 * {@link VectorStore} contract, so the knowledge route swaps a constructor
 * argument rather than a code path.
 *
 * The seam is an injected collection getter: this module imports no driver and
 * no app singleton. Candidate ranking mirrors the in-memory store (token
 * overlap); the semantic service re-scores candidates by cosine against the
 * query embedding, which is where real vector ranking happens.
 */
import { buildIndexWithRetry, getTenantId } from '@librechat/data-schemas';
import type { VectorChunk, VectorStore } from './types';
import { capacityExceeded } from './errors';

/** The subset of a MongoDB collection this store uses. */
export interface MongoChunkCollection {
  createIndex(
    spec: Record<string, 1 | -1>,
    options?: { unique?: boolean; name?: string },
  ): Promise<unknown>;
  bulkWrite(operations: unknown[], options?: { ordered?: boolean }): Promise<unknown>;
  find(
    filter: Record<string, unknown>,
    options?: { projection?: Record<string, 0 | 1>; limit?: number; sort?: Record<string, 1 | -1> },
  ): { toArray(): Promise<MongoChunkDoc[]> };
  deleteMany(filter: Record<string, unknown>): Promise<{ deletedCount?: number }>;
  countDocuments(filter: Record<string, unknown>): Promise<number>;
  distinct?(field: string, filter?: Record<string, unknown>): Promise<unknown[]>;
}

export interface MongoChunkDoc {
  collectionId: string;
  documentId: string;
  chunkIndex: number;
  text: string;
  /** Tenant that wrote the chunk; absent on legacy rows. */
  tenantId?: string;
  /** Inverted-index token list for candidate retrieval. */
  tokens?: string[];
  embedding?: number[];
  metadata?: Record<string, unknown>;
}

export interface MongoVectorStoreOptions {
  /** Resolved lazily: the database connection is not open at module load. */
  collection: () => MongoChunkCollection;
  /** Tenant resolver; defaults to the active request tenant context. */
  tenantId?: () => string | undefined;
  /** Refuse writes past this many chunks; 0 = unbounded. */
  maxChunks?: number;
  /** Refuse writes past this many collections; 0 = unbounded. */
  maxCollections?: number;
  /** Chunks loaded per semantic query; bounds memory on a large collection. */
  maxCandidates?: number;
}

export const DEFAULT_MONGO_VECTOR_COLLECTION = 'rag_chunks';
const DEFAULT_MAX_CANDIDATES = 2000;

function tokenize(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter(Boolean),
  );
}

function assertId(value: unknown, name: string): asserts value is string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`MongoVectorStore: ${name} must be a non-empty string`);
  }
}

function ceiling(value: number | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

export class MongoVectorStore implements VectorStore {
  private readonly getCollection: () => MongoChunkCollection;
  private readonly resolveTenant: () => string | undefined;
  private maxChunks: number;
  private maxCollections: number;
  private readonly maxCandidates: number;
  private indexes: Promise<unknown> | null = null;

  constructor(options: MongoVectorStoreOptions) {
    this.getCollection = options.collection;
    this.resolveTenant = options.tenantId ?? (() => getTenantId());
    this.maxChunks = ceiling(options.maxChunks);
    this.maxCollections = ceiling(options.maxCollections);
    this.maxCandidates = ceiling(options.maxCandidates) || DEFAULT_MAX_CANDIDATES;
  }

  private currentTenant(): string | undefined {
    const tenantId = this.resolveTenant();
    return typeof tenantId === 'string' && tenantId.trim() ? tenantId : undefined;
  }

  /**
   * Tenant-scoped reads include legacy rows written before chunks carried a
   * tenantId; collection ids are globally unique and only reachable through the
   * tenant-scoped KnowledgeCollection lookup, so legacy rows cannot cross tenants.
   */
  private scope(): Record<string, unknown> {
    const tenantId = this.currentTenant();
    if (!tenantId) {
      return {};
    }
    return { $or: [{ tenantId }, { tenantId: { $exists: false } }] };
  }

  /** Public startup/reindex hook so operators can build indexes without a write. */
  ensureIndexes(): Promise<unknown> {
    return this.ensureChunkIndexes();
  }

  /** Mirrors the in-memory store: per-request config can move the ceilings. */
  applyLimits(options: { maxCollections?: number; maxChunks?: number }): void {
    this.maxCollections = ceiling(options.maxCollections);
    this.maxChunks = ceiling(options.maxChunks);
  }

  private ensureChunkIndexes(): Promise<unknown> {
    if (this.indexes == null) {
      const collection = this.getCollection();
      this.indexes = Promise.all([
        buildIndexWithRetry(
          () =>
            collection.createIndex(
              { collectionId: 1, documentId: 1, chunkIndex: 1 },
              { unique: true, name: 'rag_chunk_identity' },
            ),
          'rag_chunk_identity',
        ),
        buildIndexWithRetry(
          () => collection.createIndex({ collectionId: 1 }, { name: 'rag_chunk_collection' }),
          'rag_chunk_collection',
        ),
        buildIndexWithRetry(
          () =>
            collection.createIndex({ collectionId: 1, tokens: 1 }, { name: 'rag_chunk_tokens' }),
          'rag_chunk_tokens',
        ),
        buildIndexWithRetry(
          () =>
            collection.createIndex(
              { tenantId: 1, collectionId: 1, tokens: 1 },
              { name: 'rag_chunk_tenant_tokens' },
            ),
          'rag_chunk_tenant_tokens',
        ),
        buildIndexWithRetry(
          () =>
            collection.createIndex(
              { tenantId: 1, collectionId: 1 },
              { name: 'rag_chunk_tenant_collection' },
            ),
          'rag_chunk_tenant_collection',
        ),
      ]).catch((error) => {
        this.indexes = null;
        throw error;
      });
    }
    return this.indexes;
  }

  async upsertChunk(collectionId: string, chunk: VectorChunk): Promise<void> {
    await this.upsertChunks(collectionId, [chunk]);
  }

  async upsertChunks(
    collectionId: string,
    chunks: VectorChunk[],
    options?: { skipCapacity?: boolean },
  ): Promise<void> {
    assertId(collectionId, 'collectionId');
    if (chunks.length === 0) {
      return;
    }
    await this.ensureChunkIndexes();
    const collection = this.getCollection();
    const tenantId = this.currentTenant();
    if (this.maxCollections > 0) {
      const existing = await collection.countDocuments({ collectionId });
      if (existing === 0) {
        const distinct = await collection.distinct?.('collectionId', this.scope());
        if (Array.isArray(distinct) && distinct.length >= this.maxCollections) {
          throw capacityExceeded(`Vector store is full (${this.maxCollections} collections)`);
        }
      }
    }
    if (this.maxChunks > 0 && options?.skipCapacity !== true) {
      const total = await collection.countDocuments({});
      if (total + chunks.length > this.maxChunks) {
        throw capacityExceeded(
          `Vector store is full (${this.maxChunks} chunks); raise the limit or prune old collections`,
        );
      }
    }
    const operations = chunks.map((chunk) => {
      assertId(chunk.documentId, 'documentId');
      return {
        updateOne: {
          filter: {
            collectionId,
            documentId: chunk.documentId,
            chunkIndex: chunk.chunkIndex,
          },
          update: {
            $set: {
              collectionId,
              documentId: chunk.documentId,
              chunkIndex: chunk.chunkIndex,
              text: chunk.text,
              tokens: [...tokenize(chunk.text ?? '')],
              ...(tenantId ? { tenantId } : {}),
              ...(chunk.embedding != null ? { embedding: chunk.embedding } : {}),
              ...(chunk.metadata != null ? { metadata: chunk.metadata } : {}),
            },
          },
          upsert: true,
        },
      };
    });
    await collection.bulkWrite(operations, { ordered: false });
  }

  async listChunks(collectionId: string, limit?: number): Promise<VectorChunk[]> {
    assertId(collectionId, 'collectionId');
    const docs = await this.getCollection()
      .find({ collectionId, ...this.scope() }, limit != null ? { limit } : undefined)
      .toArray();
    return docs.map((doc) => ({
      collectionId: doc.collectionId,
      documentId: doc.documentId,
      chunkIndex: doc.chunkIndex,
      text: doc.text,
      embedding: doc.embedding,
      metadata: doc.metadata,
    }));
  }

  async semanticSearch(collectionId: string, query: string, limit: number): Promise<VectorChunk[]> {
    assertId(collectionId, 'collectionId');
    const q = tokenize(query);
    if (q.size === 0 || limit <= 0) {
      return [];
    }
    const collection = this.getCollection();
    await this.ensureChunkIndexes().catch(() => undefined);
    const scope = this.scope();
    /**
     * Inverted-index candidate retrieval: the multikey `(collectionId, tokens)`
     * index narrows the scan to chunks sharing at least one query token instead
     * of loading up to `maxCandidates` arbitrary chunks. Legacy chunks written
     * before `tokens` existed are read by the bounded fallback below.
     */
    let docs = await collection
      .find({ collectionId, ...scope, tokens: { $in: [...q] } }, { limit: this.maxCandidates })
      .toArray();
    if (docs.length === 0) {
      docs = await collection
        .find({ collectionId, ...scope, tokens: { $exists: false } }, { limit: this.maxCandidates })
        .toArray();
    }
    const scored: Array<{ chunk: VectorChunk; score: number }> = [];
    for (const doc of docs) {
      const tokens = tokenize(doc.text ?? '');
      if (tokens.size === 0) {
        continue;
      }
      let inter = 0;
      for (const token of q) {
        if (tokens.has(token)) {
          inter += 1;
        }
      }
      const union = q.size + tokens.size - inter;
      scored.push({
        chunk: {
          collectionId: doc.collectionId,
          documentId: doc.documentId,
          chunkIndex: doc.chunkIndex,
          text: doc.text,
          embedding: doc.embedding,
          metadata: doc.metadata,
        },
        score: union === 0 ? 0 : inter / union,
      });
    }
    return scored
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map((entry) => entry.chunk);
  }

  async deleteDocument(collectionId: string, documentId: string): Promise<number> {
    assertId(collectionId, 'collectionId');
    assertId(documentId, 'documentId');
    const result = await this.getCollection().deleteMany({
      collectionId,
      documentId,
      ...this.scope(),
    });
    return result.deletedCount ?? 0;
  }

  async deleteCollection(collectionId: string): Promise<void> {
    assertId(collectionId, 'collectionId');
    await this.getCollection().deleteMany({ collectionId, ...this.scope() });
  }

  async countChunks(collectionId: string): Promise<number> {
    assertId(collectionId, 'collectionId');
    return this.getCollection().countDocuments({ collectionId, ...this.scope() });
  }
}
