import type { Model } from 'mongoose';

export interface AcquireDigestLockParams {
  key: string;
  owner: string;
  ttlMs: number;
  now?: Date;
}

export interface ReleaseDigestLockParams {
  key: string;
  owner: string;
}

export interface DigestLockMethods {
  acquireDigestLock(params: AcquireDigestLockParams): Promise<boolean>;
  releaseDigestLock(params: ReleaseDigestLockParams): Promise<boolean>;
}

interface DigestLockDocument {
  key: string;
  owner: string;
  expiresAt: Date;
}

/**
 * DB-backed scheduler lock for digest delivery. One document per lock key;
 * acquire steals an expired lock or inserts a fresh one atomically (unique key
 * index), release only deletes when the caller still owns the token.
 */
export function createDigestLockMethods(mongoose: typeof import('mongoose')): DigestLockMethods {
  const schema = new mongoose.Schema(
    {
      key: { type: String, required: true, unique: true },
      owner: { type: String, required: true },
      expiresAt: { type: Date, required: true },
    },
    { timestamps: true, collection: 'digestlocks' },
  );
  schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

  const DigestLockModel = (): Model<DigestLockDocument> =>
    (mongoose.models.DigestLock as Model<DigestLockDocument> | undefined) ??
    mongoose.model<DigestLockDocument>('DigestLock', schema);

  async function acquireDigestLock(params: AcquireDigestLockParams): Promise<boolean> {
    const key = String(params.key ?? '').trim();
    const owner = String(params.owner ?? '').trim();
    if (!key || !owner || !Number.isFinite(params.ttlMs) || params.ttlMs <= 0 || key.length > 200) {
      return false;
    }
    const now = params.now ?? new Date();
    const expiresAt = new Date(now.getTime() + Math.floor(params.ttlMs));
    try {
      const doc = await DigestLockModel()
        .findOneAndUpdate(
          { key, expiresAt: { $lte: now } },
          { $set: { key, owner, expiresAt } },
          { upsert: true, new: true },
        )
        .lean<DigestLockDocument>();
      return doc != null && doc.owner === owner;
    } catch (error) {
      if ((error as { code?: number }).code === 11000) {
        return false;
      }
      throw new Error(
        `Failed to acquire digest lock: ${error instanceof Error ? error.message : 'Unknown error'}`,
      );
    }
  }

  async function releaseDigestLock(params: ReleaseDigestLockParams): Promise<boolean> {
    const key = String(params.key ?? '').trim();
    const owner = String(params.owner ?? '').trim();
    if (!key || !owner) {
      return false;
    }
    try {
      const result = await DigestLockModel().deleteOne({ key, owner });
      return (result.deletedCount ?? 0) > 0;
    } catch (error) {
      throw new Error(
        `Failed to release digest lock: ${error instanceof Error ? error.message : 'Unknown error'}`,
      );
    }
  }

  return { acquireDigestLock, releaseDigestLock };
}
