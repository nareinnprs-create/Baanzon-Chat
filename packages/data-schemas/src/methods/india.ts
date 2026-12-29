import type { Model } from 'mongoose';
import { decodeCursor, encodeCursor } from '~/utils/cursor';
import { isValidObjectIdString } from '~/utils/objectId';

export interface IndiaRecord {
  id: string;
  user: string;
  kind: string;
  data: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

interface IndiaRecordDocument {
  _id: unknown;
  user: unknown;
  kind: string;
  data: Record<string, unknown>;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface IndiaRecordListOptions {
  limit?: number;
  filter?: Record<string, unknown>;
  sort?: 'asc' | 'desc';
  /** Opaque cursor from a previous page's `nextCursor`. */
  cursor?: string;
}

export interface IndiaRecordPage {
  items: IndiaRecord[];
  nextCursor: string | null;
}

export interface IndiaRecordMethods {
  createIndiaRecord(
    userId: string,
    kind: string,
    data: Record<string, unknown>,
  ): Promise<IndiaRecord>;
  listIndiaRecords(
    userId: string,
    kind: string,
    options?: IndiaRecordListOptions,
  ): Promise<IndiaRecord[]>;
  listIndiaRecordsPage(
    userId: string,
    kind: string,
    options?: IndiaRecordListOptions,
  ): Promise<IndiaRecordPage>;
  getIndiaRecord(userId: string, kind: string, id: string): Promise<IndiaRecord | null>;
  updateIndiaRecord(
    userId: string,
    kind: string,
    id: string,
    patch: Record<string, unknown>,
  ): Promise<IndiaRecord | null>;
  updateIndiaRecordIf(
    userId: string,
    kind: string,
    id: string,
    expected: Record<string, unknown>,
    patch: Record<string, unknown>,
  ): Promise<IndiaRecord | null>;
  deleteIndiaRecord(userId: string, kind: string, id: string): Promise<boolean>;
  countIndiaRecords(userId: string, kind: string): Promise<number>;
}

function normalizeKind(kind: string): string {
  const trimmed = String(kind ?? '').trim();
  if (!trimmed) {
    throw new Error('India record kind is required');
  }
  return trimmed.slice(0, 80);
}

function toRecord(doc: IndiaRecordDocument): IndiaRecord {
  return {
    id: String(doc._id),
    user: String(doc.user),
    kind: doc.kind,
    data: doc.data ?? {},
    createdAt: (doc.createdAt ?? new Date()).toISOString(),
    updatedAt: (doc.updatedAt ?? doc.createdAt ?? new Date()).toISOString(),
  };
}

function buildFilter(filter?: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!filter) {
    return out;
  }
  for (const [key, value] of Object.entries(filter)) {
    if (value === undefined) {
      continue;
    }
    out[`data.${key}`] = value;
  }
  return out;
}

/**
 * Generic user-scoped store for the India-first and role-pack features.
 * Each feature owns its `kind` namespace and stores its own JSON document in
 * `data`, which keeps persistence additive without a migration per feature.
 */
export function createIndiaRecordMethods(mongoose: typeof import('mongoose')): IndiaRecordMethods {
  const schema = new mongoose.Schema(
    {
      user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
      kind: { type: String, required: true, index: true, maxlength: 80 },
      data: { type: mongoose.Schema.Types.Mixed, default: {} },
    },
    { timestamps: true, collection: 'indiarecords' },
  );
  schema.index({ user: 1, kind: 1, createdAt: -1 });
  // A verified UPI provider reference (UTR) can settle at most one payment
  // across all accounts. Payments without a reference (null/missing) are
  // excluded by the partial filter.
  schema.index(
    { kind: 1, 'data.providerTxnId': 1 },
    {
      unique: true,
      name: 'india_payment_providerTxnId_unique',
      partialFilterExpression: {
        kind: 'india_payment',
        'data.providerTxnId': { $type: 'string' },
      },
    },
  );

  const IndiaRecordModel = (): Model<IndiaRecordDocument> =>
    (mongoose.models.IndiaRecord as Model<IndiaRecordDocument> | undefined) ??
    mongoose.model<IndiaRecordDocument>('IndiaRecord', schema);

  async function createIndiaRecord(
    userId: string,
    kind: string,
    data: Record<string, unknown>,
  ): Promise<IndiaRecord> {
    if (!isValidObjectIdString(userId)) {
      throw new Error('A valid user is required');
    }
    const doc = await IndiaRecordModel().create({
      user: userId,
      kind: normalizeKind(kind),
      data: data ?? {},
    });
    return toRecord(doc.toObject() as IndiaRecordDocument);
  }

  async function listIndiaRecords(
    userId: string,
    kind: string,
    options: IndiaRecordListOptions = {},
  ): Promise<IndiaRecord[]> {
    if (!isValidObjectIdString(userId)) {
      return [];
    }
    const limit = Math.min(Math.max(Math.floor(options.limit ?? 50), 1), 200);
    const filter: Record<string, unknown> = {
      user: userId,
      kind: normalizeKind(kind),
      ...buildFilter(options.filter),
    };
    const cursor = decodeCursor(options.cursor);
    if (cursor) {
      const dir = options.sort === 'asc' ? '$gt' : '$lt';
      filter.$or = [
        { createdAt: { [dir]: cursor.createdAt } },
        { createdAt: cursor.createdAt, _id: { [dir]: cursor.id } },
      ];
    }
    const dir = options.sort === 'asc' ? 1 : -1;
    const docs = await IndiaRecordModel()
      .find(filter)
      .sort({ createdAt: dir, _id: dir })
      .limit(limit)
      .lean<IndiaRecordDocument[]>();
    return docs.map(toRecord);
  }

  async function listIndiaRecordsPage(
    userId: string,
    kind: string,
    options: IndiaRecordListOptions = {},
  ): Promise<IndiaRecordPage> {
    const limit = Math.min(Math.max(Math.floor(options.limit ?? 50), 1), 200);
    const rows = await listIndiaRecords(userId, kind, { ...options, limit: limit + 1 });
    const hasMore = rows.length > limit;
    const items = hasMore ? rows.slice(0, limit) : rows;
    const last = items[items.length - 1];
    return {
      items,
      nextCursor: hasMore && last ? encodeCursor(last.createdAt, last.id) : null,
    };
  }

  async function getIndiaRecord(
    userId: string,
    kind: string,
    id: string,
  ): Promise<IndiaRecord | null> {
    if (!isValidObjectIdString(userId) || !isValidObjectIdString(id)) {
      return null;
    }
    const doc = await IndiaRecordModel()
      .findOne({ _id: id, user: userId, kind: normalizeKind(kind) })
      .lean<IndiaRecordDocument>();
    return doc ? toRecord(doc) : null;
  }

  async function updateIndiaRecord(
    userId: string,
    kind: string,
    id: string,
    patch: Record<string, unknown>,
  ): Promise<IndiaRecord | null> {
    if (!isValidObjectIdString(userId) || !isValidObjectIdString(id)) {
      return null;
    }
    const update: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(patch ?? {})) {
      update[`data.${key}`] = value;
    }
    if (Object.keys(update).length === 0) {
      return await getIndiaRecord(userId, kind, id);
    }
    const doc = await IndiaRecordModel()
      .findOneAndUpdate(
        { _id: id, user: userId, kind: normalizeKind(kind) },
        { $set: update },
        { new: true },
      )
      .lean<IndiaRecordDocument>();
    return doc ? toRecord(doc) : null;
  }

  async function updateIndiaRecordIf(
    userId: string,
    kind: string,
    id: string,
    expected: Record<string, unknown>,
    patch: Record<string, unknown>,
  ): Promise<IndiaRecord | null> {
    if (!isValidObjectIdString(userId) || !isValidObjectIdString(id)) {
      return null;
    }
    const update: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(patch ?? {})) {
      update[`data.${key}`] = value;
    }
    if (Object.keys(update).length === 0) {
      return null;
    }
    const doc = await IndiaRecordModel()
      .findOneAndUpdate(
        {
          _id: id,
          user: userId,
          kind: normalizeKind(kind),
          ...buildFilter(expected),
        },
        { $set: update },
        { new: true },
      )
      .lean<IndiaRecordDocument>();
    return doc ? toRecord(doc) : null;
  }

  async function deleteIndiaRecord(userId: string, kind: string, id: string): Promise<boolean> {
    if (!isValidObjectIdString(userId) || !isValidObjectIdString(id)) {
      return false;
    }
    const result = await IndiaRecordModel().deleteOne({
      _id: id,
      user: userId,
      kind: normalizeKind(kind),
    });
    return (result.deletedCount ?? 0) > 0;
  }

  async function countIndiaRecords(userId: string, kind: string): Promise<number> {
    if (!isValidObjectIdString(userId)) {
      return 0;
    }
    return await IndiaRecordModel().countDocuments({ user: userId, kind: normalizeKind(kind) });
  }

  return {
    createIndiaRecord,
    listIndiaRecords,
    listIndiaRecordsPage,
    getIndiaRecord,
    updateIndiaRecord,
    updateIndiaRecordIf,
    deleteIndiaRecord,
    countIndiaRecords,
  };
}
