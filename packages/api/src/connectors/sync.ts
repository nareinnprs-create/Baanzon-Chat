import type { ConnectorProviderId, ConnectorSyncJob, ConnectorSyncLogEntry } from './types';

const MAX_JOBS_PER_USER = 100;
const MAX_LOGS_PER_USER = 200;
const DEFAULT_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

export const CONNECTOR_SYNC_JOB_KIND = 'connector_sync_job';
export const CONNECTOR_SYNC_LOG_KIND = 'connector_sync_log';

export interface ConnectorSyncStore {
  appendJob(job: ConnectorSyncJob): Promise<void>;
  appendLog(entry: ConnectorSyncLogEntry): Promise<void>;
  listJobs(userId: string, provider?: ConnectorProviderId): Promise<ConnectorSyncJob[]>;
  listLogs(userId: string, provider?: ConnectorProviderId): Promise<ConnectorSyncLogEntry[]>;
}

export interface ConnectorSyncRegistry {
  recordJob(job: Omit<ConnectorSyncJob, 'id'>): Promise<ConnectorSyncJob>;
  recordLog(log: Omit<ConnectorSyncLogEntry, 'id' | 'createdAt'>): Promise<ConnectorSyncLogEntry>;
  listJobs(userId: string, provider?: ConnectorProviderId): Promise<ConnectorSyncJob[]>;
  listLogs(userId: string, provider?: ConnectorProviderId): Promise<ConnectorSyncLogEntry[]>;
}

/**
 * Bounded per-user sync job/log registry. Uses the injected durable store when
 * supplied (Mongo-backed via IndiaRecord), otherwise process-local memory for
 * tests and local dev. Failed jobs are marked `deadLettered` for operator
 * triage/DLQ views.
 */
export function createConnectorSyncRegistry(
  now: () => Date = () => new Date(),
  store?: ConnectorSyncStore,
): ConnectorSyncRegistry {
  let seq = 0;
  const jobs = new Map<string, ConnectorSyncJob[]>();
  const logs = new Map<string, ConnectorSyncLogEntry[]>();

  const nextId = (prefix: string): string => {
    seq += 1;
    return `${prefix}-${now().getTime()}-${seq}`;
  };

  const bounded = <T>(map: Map<string, T[]>, userId: string, item: T, limit: number): void => {
    const list = map.get(userId) ?? [];
    list.unshift(item);
    if (list.length > limit) {
      list.length = limit;
    }
    map.set(userId, list);
  };

  return {
    async recordJob(input) {
      const job: ConnectorSyncJob = { ...input, id: nextId('sync') };
      bounded(jobs, input.userId, job, MAX_JOBS_PER_USER);
      if (store) {
        try {
          await store.appendJob(job);
        } catch (error) {
          console.warn('[connectors] failed to persist sync job:', error);
        }
      }
      return job;
    },
    async recordLog(input) {
      const entry: ConnectorSyncLogEntry = {
        ...input,
        id: nextId('log'),
        createdAt: now().toISOString(),
      };
      bounded(logs, input.userId, entry, MAX_LOGS_PER_USER);
      if (store) {
        try {
          await store.appendLog(entry);
        } catch (error) {
          console.warn('[connectors] failed to persist sync log:', error);
        }
      }
      return entry;
    },
    async listJobs(userId, provider) {
      if (store) {
        try {
          const rows = await store.listJobs(userId, provider);
          if (Array.isArray(rows)) {
            return rows;
          }
        } catch (error) {
          console.warn('[connectors] failed to read durable sync jobs:', error);
        }
      }
      const list = jobs.get(userId) ?? [];
      return (provider ? list.filter((job) => job.provider === provider) : list).map((job) => ({
        ...job,
      }));
    },
    async listLogs(userId, provider) {
      if (store) {
        try {
          const rows = await store.listLogs(userId, provider);
          if (Array.isArray(rows)) {
            return rows;
          }
        } catch (error) {
          console.warn('[connectors] failed to read durable sync logs:', error);
        }
      }
      const list = logs.get(userId) ?? [];
      return (provider ? list.filter((entry) => entry.provider === provider) : list).map(
        (entry) => ({ ...entry }),
      );
    },
  };
}

export interface ConnectorSyncRecord {
  id: string;
  data: Record<string, unknown>;
  createdAt?: string;
}

export interface ConnectorSyncRecordStore {
  createIndiaRecord(
    userId: string,
    kind: string,
    data: Record<string, unknown>,
  ): Promise<{ id: string }>;
  listIndiaRecords(
    userId: string,
    kind: string,
    options?: { limit?: number; filter?: Record<string, unknown>; sort?: 'asc' | 'desc' },
  ): Promise<ConnectorSyncRecord[]>;
  deleteIndiaRecord?(userId: string, kind: string, id: string): Promise<boolean>;
}

export interface DurableConnectorSyncStoreOptions {
  maxJobsPerUser?: number;
  maxLogsPerUser?: number;
  retentionMs?: number;
  now?: () => Date;
}

function stringField(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function numberField(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function toJob(record: ConnectorSyncRecord): ConnectorSyncJob {
  const data = record.data ?? {};
  return {
    id: stringField(data.jobId) ?? record.id,
    userId: String(data.userId ?? ''),
    provider: String(data.provider ?? '') as ConnectorProviderId,
    operation: String(data.operation ?? ''),
    mode: data.mode === 'oauth' ? 'oauth' : 'mock',
    status: data.status === 'failed' ? 'failed' : 'completed',
    startedAt: String(data.startedAt ?? record.createdAt ?? ''),
    finishedAt: String(data.finishedAt ?? record.createdAt ?? ''),
    durationMs: numberField(data.durationMs) ?? 0,
    resultCount: numberField(data.resultCount),
    error: stringField(data.error),
    ...(data.deadLettered === true ? { deadLettered: true } : {}),
  };
}

function toLog(record: ConnectorSyncRecord): ConnectorSyncLogEntry {
  const data = record.data ?? {};
  return {
    id: stringField(data.logId) ?? record.id,
    jobId: stringField(data.jobId),
    userId: String(data.userId ?? ''),
    provider: String(data.provider ?? '') as ConnectorProviderId,
    operation: stringField(data.operation),
    level: data.level === 'error' ? 'error' : 'info',
    message: String(data.message ?? ''),
    createdAt: String(data.createdAt ?? record.createdAt ?? ''),
  };
}

async function pruneRecords(
  records: ConnectorSyncRecordStore,
  userId: string,
  kind: string,
  maxPerUser: number,
  retentionMs: number,
  now: () => Date,
): Promise<void> {
  if (typeof records.deleteIndiaRecord !== 'function') {
    return;
  }
  const rows = await records.listIndiaRecords(userId, kind, {
    limit: Math.min(maxPerUser + 50, 200),
  });
  const cutoff = now().getTime() - retentionMs;
  const stale = rows.filter((row, index) => {
    if (index >= maxPerUser) {
      return true;
    }
    const at = Date.parse(row.createdAt ?? '');
    return Number.isFinite(at) && at < cutoff;
  });
  for (const row of stale) {
    try {
      await records.deleteIndiaRecord(userId, kind, row.id);
    } catch {
      // Retention pruning is best effort; list bounds still cap reads.
    }
  }
}

/**
 * Mongo-backed sync job/log store over the existing IndiaRecord collection
 * (user-scoped, no new collection). Bounded retention prunes rows beyond the
 * per-user cap or older than `retentionMs` (default 30 days) on append.
 */
export function createDurableConnectorSyncStore(
  records: ConnectorSyncRecordStore,
  options: DurableConnectorSyncStoreOptions = {},
): ConnectorSyncStore {
  const maxJobs = Math.min(
    Math.max(Math.floor(options.maxJobsPerUser ?? MAX_JOBS_PER_USER), 1),
    MAX_JOBS_PER_USER,
  );
  const maxLogs = Math.min(
    Math.max(Math.floor(options.maxLogsPerUser ?? MAX_LOGS_PER_USER), 1),
    MAX_LOGS_PER_USER,
  );
  const retentionMs = Math.max(options.retentionMs ?? DEFAULT_RETENTION_MS, 1000);
  const now = options.now ?? (() => new Date());

  return {
    async appendJob(job) {
      await records.createIndiaRecord(job.userId, CONNECTOR_SYNC_JOB_KIND, {
        jobId: job.id,
        userId: job.userId,
        provider: job.provider,
        operation: job.operation,
        mode: job.mode,
        status: job.status,
        startedAt: job.startedAt,
        finishedAt: job.finishedAt,
        durationMs: job.durationMs,
        resultCount: job.resultCount,
        error: job.error,
        deadLettered: job.deadLettered === true,
      });
      await pruneRecords(records, job.userId, CONNECTOR_SYNC_JOB_KIND, maxJobs, retentionMs, now);
    },
    async appendLog(entry) {
      await records.createIndiaRecord(entry.userId, CONNECTOR_SYNC_LOG_KIND, {
        logId: entry.id,
        jobId: entry.jobId,
        userId: entry.userId,
        provider: entry.provider,
        operation: entry.operation,
        level: entry.level,
        message: entry.message,
        createdAt: entry.createdAt,
      });
      await pruneRecords(records, entry.userId, CONNECTOR_SYNC_LOG_KIND, maxLogs, retentionMs, now);
    },
    async listJobs(userId, provider) {
      const rows = await records.listIndiaRecords(userId, CONNECTOR_SYNC_JOB_KIND, {
        limit: maxJobs,
        ...(provider ? { filter: { provider } } : {}),
      });
      return rows.map(toJob);
    },
    async listLogs(userId, provider) {
      const rows = await records.listIndiaRecords(userId, CONNECTOR_SYNC_LOG_KIND, {
        limit: maxLogs,
        ...(provider ? { filter: { provider } } : {}),
      });
      return rows.map(toLog);
    },
  };
}
