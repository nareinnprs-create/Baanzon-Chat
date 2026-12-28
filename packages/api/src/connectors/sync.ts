import type { ConnectorProviderId, ConnectorSyncJob, ConnectorSyncLogEntry } from './types';

const MAX_JOBS_PER_USER = 100;
const MAX_LOGS_PER_USER = 200;

export interface ConnectorSyncRegistry {
  recordJob(job: Omit<ConnectorSyncJob, 'id'>): ConnectorSyncJob;
  recordLog(log: Omit<ConnectorSyncLogEntry, 'id' | 'createdAt'>): ConnectorSyncLogEntry;
  listJobs(userId: string, provider?: ConnectorProviderId): ConnectorSyncJob[];
  listLogs(userId: string, provider?: ConnectorProviderId): ConnectorSyncLogEntry[];
}

/**
 * In-memory sync job/log registry bounded per user. Jobs are process-local:
 * they power the status UI and recent history, not billing or audit.
 */
export function createConnectorSyncRegistry(
  now: () => Date = () => new Date(),
): ConnectorSyncRegistry {
  let seq = 0;
  const jobs = new Map<string, ConnectorSyncJob[]>();
  const logs = new Map<string, ConnectorSyncLogEntry[]>();

  const nextId = (prefix: string): string => {
    seq += 1;
    return `${prefix}-${now().getTime()}-${seq}`;
  };

  return {
    recordJob(input) {
      const job: ConnectorSyncJob = { ...input, id: nextId('sync') };
      const list = jobs.get(input.userId) ?? [];
      list.unshift(job);
      if (list.length > MAX_JOBS_PER_USER) {
        list.length = MAX_JOBS_PER_USER;
      }
      jobs.set(input.userId, list);
      return job;
    },
    recordLog(input) {
      const entry: ConnectorSyncLogEntry = {
        ...input,
        id: nextId('log'),
        createdAt: now().toISOString(),
      };
      const list = logs.get(input.userId) ?? [];
      list.unshift(entry);
      if (list.length > MAX_LOGS_PER_USER) {
        list.length = MAX_LOGS_PER_USER;
      }
      logs.set(input.userId, list);
      return entry;
    },
    listJobs(userId, provider) {
      const list = jobs.get(userId) ?? [];
      return (provider ? list.filter((job) => job.provider === provider) : list).map((job) => ({
        ...job,
      }));
    },
    listLogs(userId, provider) {
      const list = logs.get(userId) ?? [];
      return (provider ? list.filter((entry) => entry.provider === provider) : list).map(
        (entry) => ({ ...entry }),
      );
    },
  };
}
