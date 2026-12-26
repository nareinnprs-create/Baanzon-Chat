export interface DataLabTable {
  columns: unknown[];
  rows: unknown[];
}

export type DataLabShareMode = 'live' | 'snapshot';

/** Frozen view state stored when a dashboard is shared in snapshot mode. */
export interface DataLabShareSnapshot {
  name: string;
  table: DataLabTable;
  filters: unknown[];
  derived: unknown[];
  chartKind: string;
}

export interface DataLabDashboardRecord {
  _id: unknown;
  userId: string;
  name: string;
  table: DataLabTable;
  filters: unknown[];
  derived: unknown[];
  chartKind: string;
  createdAt: Date;
  shareToken?: string | null;
  sharedAt?: Date | null;
  /** Missing on legacy shares, which read the current dashboard (live). */
  shareMode?: DataLabShareMode | null;
  shareSnapshot?: DataLabShareSnapshot | null;
}

export type NewDataLabDashboard = Omit<DataLabDashboardRecord, '_id'>;

export interface DataLabStore {
  listByUser(userId: string, limit: number): Promise<DataLabDashboardRecord[]>;
  countByUser(userId: string): Promise<number>;
  insert(record: NewDataLabDashboard): Promise<{ _id: unknown }>;
  findByIdForUser(userId: string, id: string): Promise<DataLabDashboardRecord | null>;
  deleteByIdForUser(userId: string, id: string): Promise<boolean>;
  findByShareToken(token: string): Promise<DataLabDashboardRecord | null>;
  setShareToken(
    userId: string,
    id: string,
    token: string,
    sharedAt: Date,
    mode?: DataLabShareMode,
    snapshot?: DataLabShareSnapshot | null,
  ): Promise<boolean>;
  clearShareToken(userId: string, id: string): Promise<boolean>;
}

interface MongoCursor {
  sort(spec: Record<string, number>): MongoCursor;
  limit(count: number): MongoCursor;
  toArray(): Promise<DataLabDashboardRecord[]>;
}

interface MongoCollection {
  find(filter: Record<string, unknown>): MongoCursor;
  findOne(filter: Record<string, unknown>): Promise<DataLabDashboardRecord | null>;
  insertOne(record: NewDataLabDashboard): Promise<{ insertedId: unknown }>;
  updateOne(
    filter: Record<string, unknown>,
    update: Record<string, unknown>,
  ): Promise<{ modifiedCount?: number; matchedCount?: number }>;
  deleteOne(filter: Record<string, unknown>): Promise<{ deletedCount?: number }>;
  countDocuments(filter: Record<string, unknown>): Promise<number>;
}

/** Minimal mongoose surface the store needs; keeps the package free of a mongoose import. */
export interface DataLabMongooseLike {
  connection: { db: { collection(name: string): unknown } };
  Types: { ObjectId: new (value: string) => unknown };
}

export function createMongoDataLabStore(mongoose: DataLabMongooseLike): DataLabStore {
  const collection = (): MongoCollection =>
    mongoose.connection.db.collection('datalab_dashboards') as MongoCollection;

  const objectId = (id: string): unknown | null => {
    try {
      return new mongoose.Types.ObjectId(id);
    } catch {
      return null;
    }
  };

  return {
    async listByUser(userId, limit) {
      return collection().find({ userId }).sort({ createdAt: -1 }).limit(limit).toArray();
    },
    async countByUser(userId) {
      return collection().countDocuments({ userId });
    },
    async insert(record) {
      const inserted = await collection().insertOne(record);
      return { _id: inserted.insertedId };
    },
    async findByIdForUser(userId, id) {
      const _id = objectId(id);
      if (_id == null) {
        return null;
      }
      return collection().findOne({ _id, userId });
    },
    async deleteByIdForUser(userId, id) {
      const _id = objectId(id);
      if (_id == null) {
        return false;
      }
      const result = await collection().deleteOne({ _id, userId });
      return result.deletedCount === 1;
    },
    async findByShareToken(token) {
      return collection().findOne({ shareToken: token });
    },
    async setShareToken(userId, id, token, sharedAt, mode = 'live', snapshot = null) {
      const _id = objectId(id);
      if (_id == null) {
        return false;
      }
      const result = await collection().updateOne(
        { _id, userId },
        { $set: { shareToken: token, sharedAt, shareMode: mode, shareSnapshot: snapshot } },
      );
      return (result.modifiedCount ?? result.matchedCount ?? 0) > 0;
    },
    async clearShareToken(userId, id) {
      const _id = objectId(id);
      if (_id == null) {
        return false;
      }
      const result = await collection().updateOne(
        { _id, userId },
        { $set: { shareToken: null, sharedAt: null, shareMode: null, shareSnapshot: null } },
      );
      return (result.modifiedCount ?? result.matchedCount ?? 0) > 0;
    },
  };
}
