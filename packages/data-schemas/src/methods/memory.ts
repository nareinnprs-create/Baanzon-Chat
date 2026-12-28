import { Types } from 'mongoose';
import type * as t from '~/types';
import logger from '~/config/winston';

/**
 * Formats a date in YYYY-MM-DD format
 */
const formatDate = (date: Date): string => {
  return date.toISOString().split('T')[0];
};

/** Partition filter: `agentId: null` matches both null and missing fields,
 *  so pre-partition entries remain part of the shared personal pool. */
const partitionFilter = (agentId?: string) => ({ agentId: agentId ?? null });

/** A memory is live while it has no expiry or its expiry is still in the future. */
const activeMemoryFilter = () => ({
  $or: [{ expiresAt: { $exists: false } }, { expiresAt: null }, { expiresAt: { $gt: new Date() } }],
});

// Factory function that takes mongoose instance and returns the methods
export function createMemoryMethods(mongoose: typeof import('mongoose')): {
  setMemory: ({
    userId,
    key,
    value,
    tokenCount,
    agentId,
  }: t.SetMemoryParams) => Promise<t.MemoryResult>;
  createMemory: ({
    userId,
    key,
    value,
    tokenCount,
    agentId,
  }: t.SetMemoryParams) => Promise<t.MemoryResult>;
  deleteMemory: ({ userId, key, agentId }: t.DeleteMemoryParams) => Promise<t.MemoryResult>;
  setMemoryById: (params: t.SetMemoryByIdParams) => Promise<t.SetMemoryByIdResult>;
  setMemoryEmbedding: (params: t.SetMemoryEmbeddingParams) => Promise<t.SetMemoryEmbeddingResult>;
  getMemoriesWithVectors: (params: t.GetMemoriesWithVectorsParams) => Promise<t.IMemoryEntryLean[]>;
  getMemoriesMissingEmbeddings: (
    params: t.GetMemoriesWithVectorsParams,
  ) => Promise<t.IMemoryEntryLean[]>;
  deleteMemoryById: (params: t.MemoryByIdParams) => Promise<t.MemoryResult>;
  getAllUserMemories: (userId: string | Types.ObjectId) => Promise<t.IMemoryEntryLean[]>;
  getUserMemories: ({ userId, agentId }: t.GetUserMemoriesParams) => Promise<t.IMemoryEntryLean[]>;
  searchMemoriesByKeyOrValue: (
    userId: string | Types.ObjectId,
    query: string,
    limit?: number,
  ) => Promise<t.MemorySearchHit[]>;
  getFormattedMemories: ({
    userId,
    agentId,
  }: t.GetFormattedMemoriesParams) => Promise<t.FormattedMemoriesResult>;
  deleteAllUserMemories: (userId: string | Types.ObjectId) => Promise<number>;
} {
  /**
   * Creates a new memory entry for a user
   * Throws an error if a memory with the same key already exists
   */
  async function createMemory({
    userId,
    key,
    value,
    tokenCount = 0,
    agentId,
    expiresAt,
    source,
    confidence,
    metadata,
  }: t.SetMemoryParams): Promise<t.MemoryResult> {
    try {
      if (key?.toLowerCase() === 'nothing') {
        return { ok: false };
      }

      const MemoryEntry = mongoose.models.MemoryEntry;
      const existingMemory = await MemoryEntry.findOne({
        userId,
        key,
        ...partitionFilter(agentId),
      });
      if (existingMemory) {
        throw new Error('Memory with this key already exists');
      }

      await MemoryEntry.create({
        userId,
        key,
        value,
        tokenCount,
        ...(agentId ? { agentId } : {}),
        ...(expiresAt ? { expiresAt } : {}),
        ...(source != null ? { source } : {}),
        ...(confidence != null ? { confidence } : {}),
        ...(metadata != null ? { metadata } : {}),
        updated_at: new Date(),
      });

      return { ok: true };
    } catch (error) {
      throw new Error(
        `Failed to create memory: ${error instanceof Error ? error.message : 'Unknown error'}`,
      );
    }
  }

  /**
   * Sets or updates a memory entry for a user
   */
  async function setMemory({
    userId,
    key,
    value,
    tokenCount = 0,
    agentId,
    expiresAt,
    source,
    confidence,
    metadata,
  }: t.SetMemoryParams): Promise<t.MemoryResult> {
    try {
      if (key?.toLowerCase() === 'nothing') {
        return { ok: false };
      }

      const MemoryEntry = mongoose.models.MemoryEntry;
      const unset: Record<string, ''> = { embedding: '', embeddingVector: '' };
      if (expiresAt === null) unset.expiresAt = '';
      if (source === null) unset.source = '';
      if (confidence === null) unset.confidence = '';
      if (metadata === null) unset.metadata = '';
      await MemoryEntry.findOneAndUpdate(
        { userId, key, ...partitionFilter(agentId) },
        {
          $set: {
            value,
            tokenCount,
            ...(agentId ? { agentId } : {}),
            ...(expiresAt instanceof Date ? { expiresAt } : {}),
            ...(source != null ? { source } : {}),
            ...(confidence != null ? { confidence } : {}),
            ...(metadata != null ? { metadata } : {}),
            updated_at: new Date(),
          },
          /** A changed value invalidates the stored vector; null clears a field. */
          $unset: unset,
        },
        {
          upsert: true,
          new: true,
        },
      );

      return { ok: true };
    } catch (error) {
      throw new Error(
        `Failed to set memory: ${error instanceof Error ? error.message : 'Unknown error'}`,
      );
    }
  }

  /**
   * Deletes a specific memory entry for a user
   */
  async function deleteMemory({
    userId,
    key,
    agentId,
  }: t.DeleteMemoryParams): Promise<t.MemoryResult> {
    try {
      const MemoryEntry = mongoose.models.MemoryEntry;
      const result = await MemoryEntry.findOneAndDelete({
        userId,
        key,
        ...partitionFilter(agentId),
      });
      return { ok: !!result };
    } catch (error) {
      throw new Error(
        `Failed to delete memory: ${error instanceof Error ? error.message : 'Unknown error'}`,
      );
    }
  }

  /** Updates an existing memory without requiring its authored key. */
  async function setMemoryById({
    userId,
    id,
    key,
    value,
    tokenCount = 0,
    agentId,
    expiresAt,
    source,
    confidence,
    metadata,
  }: t.SetMemoryByIdParams): Promise<t.SetMemoryByIdResult> {
    try {
      if (!mongoose.Types.ObjectId.isValid(id) || key?.toLowerCase() === 'nothing') {
        return { ok: false };
      }

      const MemoryEntry = mongoose.models.MemoryEntry;
      const recordFilter = { _id: id, userId, ...partitionFilter(agentId) };
      const existingMemory = (await MemoryEntry.findOne(
        recordFilter,
      ).lean()) as t.IMemoryEntryLean | null;
      if (!existingMemory) {
        return { ok: false };
      }

      if (key != null && key !== existingMemory.key) {
        const duplicate = await MemoryEntry.exists({
          userId,
          key,
          ...partitionFilter(agentId),
          _id: { $ne: existingMemory._id },
        });
        if (duplicate) {
          return { ok: false, conflict: true };
        }
      }

      const unset: Record<string, ''> = { embedding: '', embeddingVector: '' };
      if (expiresAt === null) unset.expiresAt = '';
      if (source === null) unset.source = '';
      if (confidence === null) unset.confidence = '';
      if (metadata === null) unset.metadata = '';
      const updatedMemory = (await MemoryEntry.findOneAndUpdate(
        recordFilter,
        {
          $set: {
            ...(key != null ? { key } : {}),
            value,
            tokenCount,
            ...(expiresAt instanceof Date ? { expiresAt } : {}),
            ...(source != null ? { source } : {}),
            ...(confidence != null ? { confidence } : {}),
            ...(metadata != null ? { metadata } : {}),
            updated_at: new Date(),
          },
          /** A changed value invalidates the stored vector; null clears a field. */
          $unset: unset,
        },
        { new: true, runValidators: true },
      ).lean()) as t.IMemoryEntryLean | null;

      return updatedMemory ? { ok: true, memory: updatedMemory } : { ok: false };
    } catch (error) {
      throw new Error(
        `Failed to update memory: ${error instanceof Error ? error.message : 'Unknown error'}`,
      );
    }
  }

  /**
   * Records the durable vector-store pointer for an existing memory. The vector
   * itself lives in the vector store (Decision A4); this keeps only its id on
   * the memory row so it can be re-embedded or dropped independently.
   */
  async function setMemoryEmbedding({
    userId,
    id,
    vectorId,
    model,
    dimensions,
    vector,
  }: t.SetMemoryEmbeddingParams): Promise<t.SetMemoryEmbeddingResult> {
    try {
      if (!mongoose.Types.ObjectId.isValid(id) || !vectorId) {
        return { ok: false };
      }
      const usableVector =
        Array.isArray(vector) &&
        vector.length > 0 &&
        vector.every((value) => typeof value === 'number' && Number.isFinite(value))
          ? vector
          : undefined;

      const embedding: t.MemoryEmbedding = { vectorId, embeddedAt: new Date() };
      if (model !== undefined) {
        embedding.model = model;
      }
      const resolvedDimensions = dimensions ?? usableVector?.length;
      if (resolvedDimensions !== undefined) {
        embedding.dimensions = resolvedDimensions;
      }

      const MemoryEntry = mongoose.models.MemoryEntry;
      const update: Record<string, unknown> = { embedding };
      if (usableVector) {
        update.embeddingVector = usableVector;
      }
      const updatedMemory = (await MemoryEntry.findOneAndUpdate(
        { _id: id, userId },
        usableVector ? { $set: update } : { $set: update, $unset: { embeddingVector: '' } },
        { new: true, runValidators: true },
      ).lean()) as t.IMemoryEntryLean | null;

      return updatedMemory ? { ok: true, memory: updatedMemory } : { ok: false };
    } catch (error) {
      throw new Error(
        `Failed to set memory embedding: ${error instanceof Error ? error.message : 'Unknown error'}`,
      );
    }
  }

  /** Active memories that carry a persisted vector, newest first, bounded. */
  async function getMemoriesWithVectors({
    userId,
    limit,
  }: t.GetMemoriesWithVectorsParams): Promise<t.IMemoryEntryLean[]> {
    try {
      const MemoryEntry = mongoose.models.MemoryEntry;
      const capped = Number.isFinite(limit)
        ? Math.min(Math.max(Math.floor(limit as number), 1), 500)
        : 200;
      return (await MemoryEntry.find({
        userId,
        embeddingVector: { $exists: true, $ne: [] },
        ...activeMemoryFilter(),
      })
        .select('+embeddingVector')
        .sort({ updated_at: -1, _id: -1 })
        .limit(capped)
        .lean()) as t.IMemoryEntryLean[];
    } catch (error) {
      throw new Error(
        `Failed to get memories with vectors: ${error instanceof Error ? error.message : 'Unknown error'}`,
      );
    }
  }

  /** Active memories still missing a persisted embedding vector (backfill queue). */
  async function getMemoriesMissingEmbeddings({
    userId,
    limit,
  }: t.GetMemoriesWithVectorsParams): Promise<t.IMemoryEntryLean[]> {
    try {
      const MemoryEntry = mongoose.models.MemoryEntry;
      const capped = Number.isFinite(limit)
        ? Math.min(Math.max(Math.floor(limit as number), 1), 200)
        : 50;
      return (await MemoryEntry.find({
        userId,
        $and: [
          activeMemoryFilter(),
          {
            $or: [
              { 'embedding.vectorId': { $exists: false } },
              { 'embedding.vectorId': null },
              { embeddingVector: { $exists: false } },
              { embeddingVector: { $size: 0 } },
            ],
          },
        ],
      })
        .sort({ updated_at: -1, _id: -1 })
        .limit(capped)
        .lean()) as t.IMemoryEntryLean[];
    } catch (error) {
      throw new Error(
        `Failed to get memories missing embeddings: ${error instanceof Error ? error.message : 'Unknown error'}`,
      );
    }
  }

  /** Deletes an existing memory without requiring its authored key. */
  async function deleteMemoryById({
    userId,
    id,
    agentId,
  }: t.MemoryByIdParams): Promise<t.MemoryResult> {
    try {
      if (!mongoose.Types.ObjectId.isValid(id)) {
        return { ok: false };
      }

      const MemoryEntry = mongoose.models.MemoryEntry;
      const result = await MemoryEntry.findOneAndDelete({
        _id: id,
        userId,
        ...partitionFilter(agentId),
      });
      return { ok: !!result };
    } catch (error) {
      throw new Error(
        `Failed to delete memory: ${error instanceof Error ? error.message : 'Unknown error'}`,
      );
    }
  }

  /**
   * Gets all memory entries for a user across every partition
   */
  async function getAllUserMemories(
    userId: string | Types.ObjectId,
  ): Promise<t.IMemoryEntryLean[]> {
    try {
      const MemoryEntry = mongoose.models.MemoryEntry;
      return (await MemoryEntry.find({
        userId,
        ...activeMemoryFilter(),
      }).lean()) as t.IMemoryEntryLean[];
    } catch (error) {
      throw new Error(
        `Failed to get all memories: ${error instanceof Error ? error.message : 'Unknown error'}`,
      );
    }
  }

  /**
   * Gets a user's memory entries for a single partition
   * (the shared personal pool when `agentId` is omitted)
   */
  async function getUserMemories({
    userId,
    agentId,
  }: t.GetUserMemoriesParams): Promise<t.IMemoryEntryLean[]> {
    try {
      const MemoryEntry = mongoose.models.MemoryEntry;
      return (await MemoryEntry.find({
        userId,
        ...partitionFilter(agentId),
        ...activeMemoryFilter(),
      }).lean()) as t.IMemoryEntryLean[];
    } catch (error) {
      throw new Error(
        `Failed to get memories: ${error instanceof Error ? error.message : 'Unknown error'}`,
      );
    }
  }

  /**
   * Cross-entity palette search over a user's live memories. Matches `key` or
   * `value` case-insensitively with a literal (regex-escaped) query, scoped to
   * the owning user and capped to a small bounded result set.
   */
  async function searchMemoriesByKeyOrValue(
    userId: string | Types.ObjectId,
    query: string,
    limit = 10,
  ): Promise<t.MemorySearchHit[]> {
    try {
      const trimmed = typeof query === 'string' ? query.trim() : '';
      if (!trimmed) {
        return [];
      }
      const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const pattern = new RegExp(escaped, 'i');
      const capped = Number.isFinite(limit) ? Math.min(Math.max(Math.floor(limit), 1), 20) : 10;
      const MemoryEntry = mongoose.models.MemoryEntry;
      const rows = (await MemoryEntry.find({
        userId,
        $and: [activeMemoryFilter(), { $or: [{ key: pattern }, { value: pattern }] }],
      })
        .sort({ updated_at: -1 })
        .limit(capped)
        .lean()) as t.IMemoryEntryLean[];
      return rows.map((row) => ({
        id: String(row._id),
        key: row.key,
        value: row.value,
        updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
      }));
    } catch (error) {
      throw new Error(
        `Failed to search memories: ${error instanceof Error ? error.message : 'Unknown error'}`,
      );
    }
  }

  /**
   * Gets and formats a partition's memories for a user in two different formats
   */
  async function getFormattedMemories({
    userId,
    agentId,
  }: t.GetFormattedMemoriesParams): Promise<t.FormattedMemoriesResult> {
    try {
      const memories = await getUserMemories({ userId, agentId });

      if (!memories || memories.length === 0) {
        return {
          withKeys: '',
          withoutKeys: '',
          totalTokens: 0,
          tokenCountsByKey: new Map<string, number>(),
        };
      }

      const sortedMemories = memories.sort(
        (a, b) => new Date(a.updated_at!).getTime() - new Date(b.updated_at!).getTime(),
      );

      const { totalTokens, tokenCountsByKey } = sortedMemories.reduce(
        (counts, memory) => {
          const tokenCount = memory.tokenCount || 0;
          counts.totalTokens += tokenCount;
          counts.tokenCountsByKey.set(memory.key, tokenCount);
          return counts;
        },
        { totalTokens: 0, tokenCountsByKey: new Map<string, number>() },
      );

      const withKeys = sortedMemories
        .map((memory, index) => {
          const date = formatDate(new Date(memory.updated_at!));
          const tokenInfo = memory.tokenCount ? ` [${memory.tokenCount} tokens]` : '';
          return `${index + 1}. [${date}]. ["key": "${memory.key}"]${tokenInfo}. ["value": "${memory.value}"]`;
        })
        .join('\n\n');

      const withoutKeys = sortedMemories
        .map((memory, index) => {
          const date = formatDate(new Date(memory.updated_at!));
          return `${index + 1}. [${date}]. ${memory.value}`;
        })
        .join('\n\n');

      return { withKeys, withoutKeys, totalTokens, tokenCountsByKey };
    } catch (error) {
      logger.error('Failed to get formatted memories:', error);
      return {
        withKeys: '',
        withoutKeys: '',
        totalTokens: 0,
        tokenCountsByKey: new Map<string, number>(),
      };
    }
  }

  /**
   * Deletes all memory entries for a user
   */
  async function deleteAllUserMemories(userId: string | Types.ObjectId): Promise<number> {
    try {
      const MemoryEntry = mongoose.models.MemoryEntry;
      const result = await MemoryEntry.deleteMany({ userId });
      return result.deletedCount;
    } catch (error) {
      throw new Error(
        `Failed to delete all user memories: ${error instanceof Error ? error.message : 'Unknown error'}`,
      );
    }
  }

  return {
    setMemory,
    createMemory,
    deleteMemory,
    setMemoryById,
    setMemoryEmbedding,
    getMemoriesWithVectors,
    getMemoriesMissingEmbeddings,
    deleteMemoryById,
    getAllUserMemories,
    getUserMemories,
    searchMemoriesByKeyOrValue,
    getFormattedMemories,
    deleteAllUserMemories,
  };
}

export type MemoryMethods = ReturnType<typeof createMemoryMethods>;
