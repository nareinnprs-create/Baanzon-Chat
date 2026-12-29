import { Schema } from 'mongoose';
import type { IMemoryEntry, MemoryEmbedding } from '~/types/memory';

const MEMORY_KEY_REGEX = /^[a-z_]+$/;

export function isValidMemoryKey(key: string): boolean {
  return MEMORY_KEY_REGEX.test(key);
}

const MemoryEmbeddingSchema = new Schema<MemoryEmbedding>(
  {
    vectorId: {
      type: String,
      required: true,
    },
    model: {
      type: String,
    },
    dimensions: {
      type: Number,
      min: 0,
    },
    embeddedAt: {
      type: Date,
    },
  },
  { _id: false },
);

const MemoryEntrySchema: Schema<IMemoryEntry> = new Schema({
  userId: {
    type: Schema.Types.ObjectId,
    ref: 'User',
    index: true,
    required: true,
  },
  key: {
    type: String,
    required: true,
    validate: {
      validator: isValidMemoryKey,
      message: 'Key must only contain lowercase letters and underscores',
    },
  },
  value: {
    type: String,
    required: true,
  },
  /** Agent partition; null/absent = shared personal pool */
  agentId: {
    type: String,
    default: undefined,
  },
  tokenCount: {
    type: Number,
    default: 0,
  },
  updated_at: {
    type: Date,
    default: Date.now,
  },
  /** When the memory stops being used; absent = it never expires. */
  expiresAt: {
    type: Date,
    default: undefined,
  },
  /** Where the memory came from: user-authored, assistant-extracted, imported, or system. */
  source: {
    type: String,
    enum: ['user', 'agent', 'import', 'system'],
    default: undefined,
  },
  /** Caller/model confidence in [0, 1]; absent when not provided. */
  confidence: {
    type: Number,
    min: 0,
    max: 1,
    default: undefined,
  },
  /** Free-form structured context (tags, conversationId, ...); opaque to storage. */
  metadata: {
    type: Schema.Types.Mixed,
    default: undefined,
  },
  tenantId: {
    type: String,
    index: true,
  },
  /** Durable vector-store pointer; absent until the memory has been embedded. */
  embedding: {
    type: MemoryEmbeddingSchema,
    default: undefined,
  },
  /**
   * Persisted embedding vector for the memory text. Kept on the row (and out of
   * default projections) so recall scores stored vectors with one query
   * embedding instead of re-embedding every candidate on each request.
   */
  embeddingVector: {
    type: [Number],
    default: undefined,
    select: false,
  },
});

MemoryEntrySchema.index({ userId: 1, agentId: 1, key: 1 });
MemoryEntrySchema.index({ userId: 1, 'embedding.vectorId': 1 });
/** Tenant-scoped recall/backfill scans; mirrors the tenant isolation filter. */
MemoryEntrySchema.index({ tenantId: 1, userId: 1, updated_at: -1, _id: -1 });
MemoryEntrySchema.index({ tenantId: 1, userId: 1, 'embedding.vectorId': 1 });
/** Expired memories are removed by MongoDB itself (TTL sweep runs every ~60s). */
MemoryEntrySchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default MemoryEntrySchema;
