import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import type { Response } from 'express';
import type { ServerRequest } from '~/types/http';
import { recordQueueJob, recordQueueSweep, setQueueBacklog } from '../app/metrics';

export type UserExportStatus = 'pending' | 'processing' | 'completed' | 'failed' | 'expired';

export interface UserExportRecord {
  id: string;
  userId: string;
  tenantId?: string;
  status: UserExportStatus;
  createdAt: string;
  updatedAt: string;
  startedAt?: string;
  completedAt?: string;
  expiresAt?: string;
  fileName?: string;
  sizeBytes?: number;
  error?: string;
  downloadedAt?: string;
}

export interface UserExportStore {
  insert(record: UserExportRecord): Promise<void> | void;
  get(userId: string, id: string): Promise<UserExportRecord | null> | UserExportRecord | null;
  update(
    userId: string,
    id: string,
    patch: Partial<UserExportRecord>,
  ): Promise<UserExportRecord | null> | UserExportRecord | null;
  findActive?(userId: string): Promise<UserExportRecord | null> | UserExportRecord | null;
  listByStatus?(
    status: UserExportStatus,
    limit?: number,
  ): Promise<UserExportRecord[]> | UserExportRecord[];
  listExpired?(nowIso: string): Promise<UserExportRecord[]> | UserExportRecord[];
  deleteOlderThan?(beforeIso: string): Promise<number> | number;
}

export interface UserExportStorage {
  write(
    fileName: string,
    content: string,
  ): Promise<{ fileName: string; sizeBytes: number }> | { fileName: string; sizeBytes: number };
  read(fileName: string): Promise<string> | string;
  remove(fileName: string): Promise<void> | void;
}

export interface UserExportLogger {
  warn?: (...args: unknown[]) => void;
  error?: (...args: unknown[]) => void;
}

export interface UserExportQueueOptions {
  store: UserExportStore;
  storage: UserExportStorage;
  collect: (userId: string, record: UserExportRecord) => Promise<Record<string, unknown>>;
  now?: () => Date;
  /** How long a completed export remains downloadable; defaults to 24h. */
  ttlMs?: number;
  /** How long failed/expired metadata rows are kept before deletion; defaults to 7d. */
  metadataRetentionMs?: number;
  newId?: () => string;
  logger?: UserExportLogger;
}

export interface UserExportDownload {
  record: UserExportRecord;
  content: string;
}

const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000;
const DEFAULT_METADATA_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_ERROR_LENGTH = 500;

function errorMessage(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).slice(0, MAX_ERROR_LENGTH);
}

/** Safe filename for a per-user export; never trusts caller-provided names. */
export function buildUserExportFileName(userId: string, exportId: string): string {
  const safeUser =
    String(userId)
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 64) || 'user';
  const safeId =
    String(exportId)
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 64) || 'export';
  return `${safeUser}-${safeId}.json`;
}

/** Filesystem-backed export storage under a single configured directory. */
export function createFileUserExportStorage(dir: string): UserExportStorage {
  const root = path.resolve(dir);

  function resolvePath(fileName: string): string {
    const base = path.basename(String(fileName));
    if (!base || base !== fileName || base.includes('..')) {
      throw new Error('Invalid user export file name');
    }
    const resolved = path.resolve(root, base);
    if (resolved !== path.join(root, base)) {
      throw new Error('Invalid user export file path');
    }
    return resolved;
  }

  return {
    async write(fileName, content) {
      await fs.mkdir(root, { recursive: true, mode: 0o700 });
      const filePath = resolvePath(fileName);
      await fs.writeFile(filePath, content, { mode: 0o600 });
      return { fileName, sizeBytes: Buffer.byteLength(content) };
    },
    async read(fileName) {
      return await fs.readFile(resolvePath(fileName), 'utf8');
    },
    async remove(fileName) {
      try {
        await fs.unlink(resolvePath(fileName));
      } catch (error) {
        if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') {
          throw error;
        }
      }
    },
  };
}

function assertSafeExportFileName(fileName: string): string {
  const base = path.basename(String(fileName));
  if (!base || base !== fileName || base.includes('..')) {
    throw new Error('Invalid user export file name');
  }
  return base;
}

export interface S3UserExportClient {
  send(command: unknown): Promise<unknown>;
}

export interface S3UserExportSdk {
  S3Client: new (config: Record<string, unknown>) => S3UserExportClient;
  PutObjectCommand: new (input: Record<string, unknown>) => unknown;
  GetObjectCommand: new (input: Record<string, unknown>) => unknown;
  DeleteObjectCommand: new (input: Record<string, unknown>) => unknown;
}

export interface S3UserExportStorageOptions {
  bucket: string;
  prefix?: string;
  region?: string;
  endpoint?: string;
  forcePathStyle?: boolean;
  client?: S3UserExportClient;
  /** Injected SDK module for tests; defaults to @aws-sdk/client-s3. */
  sdk?: S3UserExportSdk;
}

function loadS3Sdk(): S3UserExportSdk {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('@aws-sdk/client-s3') as S3UserExportSdk;
}

async function readS3Body(body: unknown): Promise<string> {
  if (body == null) return '';
  if (typeof body === 'string') return body;
  if (body instanceof Uint8Array) return Buffer.from(body).toString('utf8');
  const transformable = body as { transformToString?: () => Promise<string> };
  if (typeof transformable.transformToString === 'function') {
    return transformable.transformToString();
  }
  if (typeof (body as AsyncIterable<unknown>)[Symbol.asyncIterator] === 'function') {
    const chunks: Buffer[] = [];
    for await (const chunk of body as AsyncIterable<Uint8Array | string>) {
      chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : Buffer.from(chunk));
    }
    return Buffer.concat(chunks).toString('utf8');
  }
  return String(body);
}

/**
 * Object-storage adapter for account exports (S3/R2 via @aws-sdk/client-s3).
 * Keys are confined to `<prefix>/<basename>`; names come from
 * buildUserExportFileName and are re-validated here.
 */
export function createS3UserExportStorage(options: S3UserExportStorageOptions): UserExportStorage {
  const bucket = String(options.bucket ?? '').trim();
  if (!bucket) {
    throw new Error('S3 user export storage requires a bucket');
  }
  const sdk = options.sdk ?? loadS3Sdk();
  const client =
    options.client ??
    new sdk.S3Client({
      region: options.region ?? process.env.AWS_REGION ?? 'us-east-1',
      ...(options.endpoint ? { endpoint: options.endpoint } : {}),
      ...(options.forcePathStyle ? { forcePathStyle: true } : {}),
    });
  const prefix = String(options.prefix ?? 'user-exports').replace(/^\/+|\/+$/g, '');
  const keyFor = (fileName: string): string => {
    const base = assertSafeExportFileName(fileName);
    return prefix ? `${prefix}/${base}` : base;
  };

  return {
    async write(fileName, content) {
      await client.send(
        new sdk.PutObjectCommand({
          Bucket: bucket,
          Key: keyFor(fileName),
          Body: content,
          ContentType: 'application/json; charset=utf-8',
        }),
      );
      return { fileName, sizeBytes: Buffer.byteLength(content) };
    },
    async read(fileName) {
      const response = (await client.send(
        new sdk.GetObjectCommand({ Bucket: bucket, Key: keyFor(fileName) }),
      )) as { Body?: unknown } | undefined;
      return await readS3Body(response?.Body);
    },
    async remove(fileName) {
      try {
        await client.send(new sdk.DeleteObjectCommand({ Bucket: bucket, Key: keyFor(fileName) }));
      } catch (error) {
        const status = (error as { $metadata?: { httpStatusCode?: number } })?.$metadata
          ?.httpStatusCode;
        const name = (error as { name?: string })?.name;
        if (name === 'NoSuchKey' || name === 'NotFound' || status === 404) {
          return;
        }
        throw error;
      }
    },
  };
}

/** In-memory store for tests/single-process fallback (same contract as Mongo). */
export function createMemoryUserExportStore(): UserExportStore {
  const rows = new Map<string, UserExportRecord>();
  const key = (userId: string, id: string) => `${userId}:${id}`;
  return {
    insert(record) {
      rows.set(key(record.userId, record.id), { ...record });
    },
    get(userId, id) {
      const row = rows.get(key(userId, id));
      return row ? { ...row } : null;
    },
    update(userId, id, patch) {
      const existing = rows.get(key(userId, id));
      if (!existing) {
        return null;
      }
      const next = { ...existing, ...patch, id: existing.id, userId: existing.userId };
      rows.set(key(userId, id), next);
      return { ...next };
    },
    findActive(userId) {
      for (const row of rows.values()) {
        if (row.userId === userId && (row.status === 'pending' || row.status === 'processing')) {
          return { ...row };
        }
      }
      return null;
    },
    listByStatus(status, limit) {
      const list = [...rows.values()]
        .filter((row) => row.status === status)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      return limit != null && limit > 0
        ? list.slice(0, limit).map((r) => ({ ...r }))
        : list.map((r) => ({ ...r }));
    },
    listExpired(nowIso) {
      return [...rows.values()]
        .filter(
          (row) =>
            row.status === 'completed' &&
            typeof row.expiresAt === 'string' &&
            row.expiresAt <= nowIso,
        )
        .map((row) => ({ ...row }));
    },
    deleteOlderThan(beforeIso) {
      let removed = 0;
      for (const [entryKey, row] of rows) {
        if ((row.status === 'failed' || row.status === 'expired') && row.updatedAt <= beforeIso) {
          rows.delete(entryKey);
          removed += 1;
        }
      }
      return removed;
    },
  };
}

interface MongoCollectionLike {
  insertOne(doc: Record<string, unknown>): Promise<unknown>;
  findOne(filter: Record<string, unknown>): Promise<Record<string, unknown> | null>;
  findOneAndUpdate?(
    filter: Record<string, unknown>,
    update: Record<string, unknown>,
    options?: Record<string, unknown>,
  ): Promise<unknown>;
  updateOne?(
    filter: Record<string, unknown>,
    update: Record<string, unknown>,
    options?: Record<string, unknown>,
  ): Promise<unknown>;
  find(filter: Record<string, unknown>): { toArray(): Promise<Record<string, unknown>[]> };
  deleteMany?(filter: Record<string, unknown>): Promise<{ deletedCount?: number }>;
}

interface MongoDbLike {
  collection(name: string): MongoCollectionLike;
}

function mapMongoExport(doc: Record<string, unknown> | null): UserExportRecord | null {
  if (!doc) {
    return null;
  }
  const id = typeof doc._id === 'string' ? doc._id : String(doc._id ?? doc.id ?? '');
  if (!id || typeof doc.userId !== 'string' || typeof doc.status !== 'string') {
    return null;
  }
  return {
    id,
    userId: doc.userId,
    ...(typeof doc.tenantId === 'string' ? { tenantId: doc.tenantId } : {}),
    status: doc.status as UserExportStatus,
    createdAt: String(doc.createdAt ?? ''),
    updatedAt: String(doc.updatedAt ?? ''),
    ...(typeof doc.startedAt === 'string' ? { startedAt: doc.startedAt } : {}),
    ...(typeof doc.completedAt === 'string' ? { completedAt: doc.completedAt } : {}),
    ...(typeof doc.expiresAt === 'string' ? { expiresAt: doc.expiresAt } : {}),
    ...(typeof doc.fileName === 'string' ? { fileName: doc.fileName } : {}),
    ...(typeof doc.sizeBytes === 'number' ? { sizeBytes: doc.sizeBytes } : {}),
    ...(typeof doc.error === 'string' ? { error: doc.error } : {}),
    ...(typeof doc.downloadedAt === 'string' ? { downloadedAt: doc.downloadedAt } : {}),
  };
}

/** Mongo-backed export job metadata store (collection `user_exports`). */
export function createMongoUserExportStore(db: MongoDbLike): UserExportStore {
  const collection = (): MongoCollectionLike => db.collection('user_exports');

  async function get(userId: string, id: string): Promise<UserExportRecord | null> {
    if (!userId || !id) {
      return null;
    }
    return mapMongoExport(await collection().findOne({ _id: id, userId }));
  }

  return {
    async insert(record) {
      const { id, ...rest } = record;
      await collection().insertOne({ _id: id, ...rest });
    },
    get,
    async update(userId, id, patch) {
      const col = collection();
      if (typeof col.findOneAndUpdate === 'function') {
        const updated = await col.findOneAndUpdate(
          { _id: id, userId },
          { $set: patch },
          { returnDocument: 'after' },
        );
        const doc =
          updated != null && typeof updated === 'object' && 'value' in updated
            ? (updated as { value: Record<string, unknown> | null }).value
            : (updated as Record<string, unknown> | null);
        return mapMongoExport(doc);
      }
      if (typeof col.updateOne === 'function') {
        await col.updateOne({ _id: id, userId }, { $set: patch });
      }
      return await get(userId, id);
    },
    async findActive(userId) {
      const rows = await collection()
        .find({ userId, status: { $in: ['pending', 'processing'] } })
        .toArray();
      const row = rows.sort((a, b) =>
        String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? '')),
      )[0];
      return mapMongoExport(row ?? null);
    },
    async listByStatus(status, limit) {
      const rows = await collection().find({ status }).toArray();
      rows.sort((a, b) => String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? '')));
      const sliced = limit != null && limit > 0 ? rows.slice(0, limit) : rows;
      return sliced
        .map((row) => mapMongoExport(row))
        .filter((row): row is UserExportRecord => row != null);
    },
    async listExpired(nowIso) {
      const rows = await collection()
        .find({ status: 'completed', expiresAt: { $lte: nowIso } })
        .toArray();
      return rows
        .map((row) => mapMongoExport(row))
        .filter((row): row is UserExportRecord => row != null);
    },
    async deleteOlderThan(beforeIso) {
      const col = collection();
      if (typeof col.deleteMany !== 'function') {
        return 0;
      }
      const result = await col.deleteMany({
        status: { $in: ['failed', 'expired'] },
        updatedAt: { $lte: beforeIso },
      });
      return result.deletedCount ?? 0;
    },
  };
}

export interface UserExportQueue {
  enqueue(input: { userId: string; tenantId?: string }): Promise<UserExportRecord>;
  getStatus(userId: string, id: string): Promise<UserExportRecord | null>;
  getDownload(userId: string, id: string): Promise<UserExportDownload | null>;
  sweepExpired(): Promise<{ expired: number; removed: number }>;
  startSweeper(intervalMs?: number): { stop(): void };
  drain(): Promise<void>;
  /** Requeues pending jobs and resets interrupted processing jobs after a restart. */
  resumePending(): Promise<number>;
}

export function createUserExportQueue(options: UserExportQueueOptions): UserExportQueue {
  const { store, storage, collect } = options;
  const now = options.now ?? (() => new Date());
  const ttlMs =
    options.ttlMs != null && Number.isFinite(options.ttlMs) && options.ttlMs > 0
      ? Math.floor(options.ttlMs)
      : DEFAULT_TTL_MS;
  const metadataRetentionMs =
    options.metadataRetentionMs != null &&
    Number.isFinite(options.metadataRetentionMs) &&
    options.metadataRetentionMs > 0
      ? Math.floor(options.metadataRetentionMs)
      : DEFAULT_METADATA_RETENTION_MS;
  const newId = options.newId ?? (() => randomUUID());
  const logger = options.logger ?? {};
  const pending: string[] = [];
  let loop: Promise<void> | null = null;

  async function expireRecord(record: UserExportRecord): Promise<UserExportRecord> {
    if (record.fileName) {
      try {
        await storage.remove(record.fileName);
      } catch (error) {
        logger.warn?.('[user-export] Failed to delete expired export file', {
          id: record.id,
          error: errorMessage(error),
        });
      }
    }
    const updated = await store.update(record.userId, record.id, {
      status: 'expired',
      updatedAt: now().toISOString(),
    });
    return updated ?? { ...record, status: 'expired', updatedAt: now().toISOString() };
  }

  async function processOne(record: UserExportRecord): Promise<void> {
    const startedAt = now().toISOString();
    await store.update(record.userId, record.id, {
      status: 'processing',
      startedAt,
      updatedAt: startedAt,
    });
    let fileName: string | undefined;
    try {
      const data = await collect(record.userId, record);
      const content = JSON.stringify({ exportedAt: startedAt, ...data });
      fileName = buildUserExportFileName(record.userId, record.id);
      const written = await storage.write(fileName, content);
      const completedAt = now();
      const updated = await store.update(record.userId, record.id, {
        status: 'completed',
        completedAt: completedAt.toISOString(),
        updatedAt: completedAt.toISOString(),
        expiresAt: new Date(completedAt.getTime() + ttlMs).toISOString(),
        fileName: written.fileName,
        sizeBytes: written.sizeBytes,
        error: undefined,
      });
      if (!updated) {
        await storage.remove(written.fileName);
      }
      recordQueueJob('user_export', 'completed');
    } catch (error) {
      if (fileName) {
        try {
          await storage.remove(fileName);
        } catch {
          // Best-effort cleanup of a partially written export.
        }
      }
      const failedAt = now().toISOString();
      logger.error?.('[user-export] Export job failed', {
        id: record.id,
        error: errorMessage(error),
      });
      await store.update(record.userId, record.id, {
        status: 'failed',
        error: errorMessage(error),
        updatedAt: failedAt,
      });
      recordQueueJob('user_export', 'failed');
    }
  }

  async function refreshBacklog(): Promise<void> {
    if (typeof store.listByStatus !== 'function') return;
    try {
      for (const state of ['pending', 'processing'] as const) {
        const rows = await store.listByStatus(state);
        setQueueBacklog('user_export', state, rows.length);
      }
    } catch {
      // Metrics are best-effort; never fail an export on backlog accounting.
    }
  }

  async function runLoop(): Promise<void> {
    while (pending.length > 0) {
      const id = pending.shift() as string;
      const [userId, exportId] = id.split('::');
      const record = await store.get(userId, exportId);
      if (!record || record.status !== 'pending') {
        continue;
      }
      await processOne(record);
    }
  }

  function scheduleDrain(): Promise<void> {
    if (loop == null) {
      loop = Promise.resolve()
        .then(runLoop)
        .finally(() => {
          loop = null;
          if (pending.length > 0) {
            void scheduleDrain();
          }
        });
    }
    return loop;
  }

  async function enqueue(input: { userId: string; tenantId?: string }): Promise<UserExportRecord> {
    const userId = String(input.userId ?? '').trim();
    if (!userId) {
      throw new Error('userId is required');
    }
    if (typeof store.findActive === 'function') {
      const active = await store.findActive(userId);
      if (active != null) {
        return active;
      }
    }
    const timestamp = now().toISOString();
    const record: UserExportRecord = {
      id: newId(),
      userId,
      ...(input.tenantId ? { tenantId: input.tenantId } : {}),
      status: 'pending',
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    await store.insert(record);
    pending.push(`${userId}::${record.id}`);
    void refreshBacklog();
    void scheduleDrain();
    return record;
  }

  async function getStatus(userId: string, id: string): Promise<UserExportRecord | null> {
    const record = await store.get(userId, id);
    if (record == null) {
      return null;
    }
    if (
      record.status === 'completed' &&
      typeof record.expiresAt === 'string' &&
      record.expiresAt <= now().toISOString()
    ) {
      return await expireRecord(record);
    }
    return record;
  }

  async function getDownload(userId: string, id: string): Promise<UserExportDownload | null> {
    const record = await getStatus(userId, id);
    if (record == null || record.status !== 'completed' || !record.fileName) {
      return null;
    }
    try {
      const content = await storage.read(record.fileName);
      const updated = await store.update(userId, id, {
        downloadedAt: now().toISOString(),
      });
      return { record: updated ?? record, content };
    } catch (error) {
      logger.warn?.('[user-export] Export file unavailable', {
        id: record.id,
        error: errorMessage(error),
      });
      await expireRecord(record);
      return null;
    }
  }

  async function sweepExpired(): Promise<{ expired: number; removed: number }> {
    const startedAt = process.hrtime.bigint();
    try {
      let expired = 0;
      if (typeof store.listExpired === 'function') {
        const due = await store.listExpired(now().toISOString());
        for (const record of due) {
          await expireRecord(record);
          expired += 1;
        }
      }
      let removed = 0;
      if (typeof store.deleteOlderThan === 'function') {
        const before = new Date(now().getTime() - metadataRetentionMs).toISOString();
        removed = await store.deleteOlderThan(before);
      }
      recordQueueSweep(
        'user_export',
        'success',
        Number(process.hrtime.bigint() - startedAt) / 1_000_000_000,
        expired + removed,
      );
      return { expired, removed };
    } catch (error) {
      recordQueueSweep(
        'user_export',
        'error',
        Number(process.hrtime.bigint() - startedAt) / 1_000_000_000,
        0,
      );
      throw error;
    }
  }

  function startSweeper(intervalMs = 15 * 60 * 1000): { stop(): void } {
    const ms = intervalMs > 0 ? Math.floor(intervalMs) : 15 * 60 * 1000;
    const timer = setInterval(() => {
      void sweepExpired().catch((error) =>
        logger.warn?.('[user-export] Expiry sweep failed', { error: errorMessage(error) }),
      );
    }, ms);
    timer.unref?.();
    return {
      stop() {
        clearInterval(timer);
      },
    };
  }

  async function drain(): Promise<void> {
    await scheduleDrain();
    await refreshBacklog();
  }

  async function resumePending(): Promise<number> {
    const records: UserExportRecord[] = [];
    if (typeof store.listByStatus === 'function') {
      for (const status of ['pending', 'processing'] as const) {
        const rows = await store.listByStatus(status);
        for (const row of rows) {
          if (status === 'processing') {
            const reset = await store.update(row.userId, row.id, {
              status: 'pending',
              startedAt: undefined,
              updatedAt: now().toISOString(),
            });
            records.push(reset ?? { ...row, status: 'pending' });
          } else {
            records.push(row);
          }
        }
      }
    }
    for (const record of records) {
      const key = `${record.userId}::${record.id}`;
      if (!pending.includes(key)) {
        pending.push(key);
      }
    }
    if (pending.length > 0) {
      void scheduleDrain().finally(() => {
        void refreshBacklog();
      });
    }
    await refreshBacklog();
    return records.length;
  }

  return { enqueue, getStatus, getDownload, sweepExpired, startSweeper, drain, resumePending };
}

interface ExportCursorLike {
  sort?(spec: Record<string, 1 | -1>): ExportCursorLike;
  toArray(): Promise<Record<string, unknown>[]>;
}

interface ExportCollectionLike {
  findOne(
    filter: Record<string, unknown>,
    options?: Record<string, unknown>,
  ): Promise<Record<string, unknown> | null>;
  find(filter: Record<string, unknown>, options?: Record<string, unknown>): ExportCursorLike;
}

interface ExportDbLike {
  collection(name: string): ExportCollectionLike;
}

/**
 * Builds the GDPR account export payload from Mongo without returning secrets
 * (passwords, TOTP secrets, backup codes, refresh tokens).
 */
export function createMongoUserExportCollector(deps: {
  db: ExportDbLike;
  toObjectId: (value: string) => unknown;
}): (userId: string) => Promise<Record<string, unknown>> {
  const sensitive = {
    projection: {
      totpSecret: 0,
      pendingTotpSecret: 0,
      backupCodes: 0,
      pendingBackupCodes: 0,
      password: 0,
      refreshTokens: 0,
      refreshToken: 0,
    },
  };
  function findRows(
    collectionName: string,
    filter: Record<string, unknown>,
    sort?: Record<string, 1 | -1>,
  ): Promise<Record<string, unknown>[]> {
    const collection = deps.db.collection(collectionName);
    let cursor = collection.find(filter);
    if (sort && typeof cursor.sort === 'function') {
      cursor = cursor.sort(sort);
    }
    return cursor.toArray();
  }

  return async (userId: string) => {
    const oid = deps.toObjectId(String(userId));
    const idFilter = { $or: [{ user: oid }, { user: String(userId) }] };
    const userFilter = { $or: [{ userId: oid }, { userId: String(userId) }] };
    const transactionFilter = { $or: [{ userId: oid }, { user: oid }] };
    const [user, conversations, messages, subscriptions, balances, transactions] =
      await Promise.all([
        deps.db.collection('users').findOne({ _id: oid }, sensitive),
        findRows('conversations', idFilter, { updatedAt: -1 }),
        findRows('messages', idFilter, { createdAt: 1 }),
        findRows('subscriptions', userFilter),
        findRows('balances', idFilter),
        findRows('transactions', transactionFilter, { createdAt: 1 }),
      ]);
    return {
      profile: user,
      conversations,
      messages,
      billing: { subscriptions, balances, transactions },
    };
  };
}

export interface UserExportPublicView {
  id: string;
  status: UserExportStatus;
  createdAt: string;
  updatedAt: string;
  startedAt?: string;
  completedAt?: string;
  expiresAt?: string;
  sizeBytes?: number;
  error?: string;
  downloadedAt?: string;
}

export function toUserExportPublicView(record: UserExportRecord): UserExportPublicView {
  return {
    id: record.id,
    status: record.status,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    ...(record.startedAt ? { startedAt: record.startedAt } : {}),
    ...(record.completedAt ? { completedAt: record.completedAt } : {}),
    ...(record.expiresAt ? { expiresAt: record.expiresAt } : {}),
    ...(record.sizeBytes != null ? { sizeBytes: record.sizeBytes } : {}),
    ...(record.error ? { error: record.error } : {}),
    ...(record.downloadedAt ? { downloadedAt: record.downloadedAt } : {}),
  };
}

export function createUserExportHandlers(deps: { queue: UserExportQueue }) {
  function userIdOf(req: ServerRequest): string {
    const user = req.user as { id?: string; _id?: { toString(): string } } | undefined;
    return user?.id ?? user?._id?.toString() ?? '';
  }

  async function create(req: ServerRequest, res: Response): Promise<Response> {
    const userId = userIdOf(req);
    if (!userId) {
      return res.status(401).json({ message: 'Unauthorized' });
    }
    const tenant = (req as ServerRequest & { tenantId?: string }).tenantId ?? req.user?.tenantId;
    try {
      const record = await deps.queue.enqueue({
        userId,
        ...(typeof tenant === 'string' && tenant ? { tenantId: tenant } : {}),
      });
      return res.status(202).json({ export: toUserExportPublicView(record) });
    } catch {
      return res.status(500).json({ message: 'Failed to start account export' });
    }
  }

  async function status(req: ServerRequest, res: Response): Promise<Response> {
    const userId = userIdOf(req);
    if (!userId) {
      return res.status(401).json({ message: 'Unauthorized' });
    }
    const id = String((req.params as { id?: string } | undefined)?.id ?? '');
    const record = await deps.queue.getStatus(userId, id);
    if (!record) {
      return res.status(404).json({ message: 'Export not found' });
    }
    return res.status(200).json({ export: toUserExportPublicView(record) });
  }

  async function download(req: ServerRequest, res: Response): Promise<Response> {
    const userId = userIdOf(req);
    if (!userId) {
      return res.status(401).json({ message: 'Unauthorized' });
    }
    const id = String((req.params as { id?: string } | undefined)?.id ?? '');
    const current = await deps.queue.getStatus(userId, id);
    if (!current) {
      return res.status(404).json({ message: 'Export not found' });
    }
    if (current.status === 'expired') {
      return res.status(410).json({ message: 'Export has expired' });
    }
    if (current.status === 'pending' || current.status === 'processing') {
      return res.status(409).json({ message: 'Export is not ready yet' });
    }
    if (current.status === 'failed') {
      return res.status(410).json({ message: 'Export failed' });
    }
    const downloaded = await deps.queue.getDownload(userId, id);
    if (!downloaded) {
      return res.status(410).json({ message: 'Export has expired' });
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="baanzon-export.json"');
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).send(downloaded.content);
  }

  return { create, status, download };
}
