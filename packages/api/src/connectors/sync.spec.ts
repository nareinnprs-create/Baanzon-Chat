import type { ConnectorSyncJob, ConnectorSyncLogEntry } from './types';
import {
  CONNECTOR_SYNC_JOB_KIND,
  CONNECTOR_SYNC_LOG_KIND,
  createDurableConnectorSyncStore,
} from './sync';

function createFakeIndiaRecords() {
  const rows = new Map<string, { id: string; data: Record<string, unknown>; createdAt: string }>();
  let seq = 0;
  const deleted: string[] = [];
  return {
    deleted,
    rows,
    async createIndiaRecord(_userId: string, kind: string, data: Record<string, unknown>) {
      seq += 1;
      const id = `rec-${seq}`;
      rows.set(id, {
        id,
        data: { ...data, kind },
        createdAt: new Date(2026, 0, 1, 0, 0, seq).toISOString(),
      });
      return { id };
    },
    async listIndiaRecords(
      userId: string,
      kind: string,
      options: { limit?: number; filter?: Record<string, unknown> } = {},
    ) {
      return [...rows.values()]
        .filter(
          (row) =>
            row.data.userId === userId &&
            row.data.kind === kind &&
            Object.entries(options.filter ?? {}).every(([key, value]) => row.data[key] === value),
        )
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, options.limit ?? 50)
        .map((row) => ({ ...row, data: { ...row.data } }));
    },
    async deleteIndiaRecord(_userId: string, _kind: string, id: string) {
      deleted.push(id);
      return rows.delete(id);
    },
  };
}

const job = (n: number, provider: 'jira' | 'slack' = 'jira'): ConnectorSyncJob => ({
  id: `sync-${n}`,
  userId: 'user-1',
  provider,
  operation: 'list_items',
  mode: 'mock',
  status: n % 2 === 0 ? 'failed' : 'completed',
  startedAt: '2026-01-01T00:00:00.000Z',
  finishedAt: '2026-01-01T00:00:01.000Z',
  durationMs: 1000,
  resultCount: n % 2 === 0 ? null : 2,
  error: n % 2 === 0 ? 'boom' : null,
  ...(n % 2 === 0 ? { deadLettered: true } : {}),
});

const log = (n: number, provider: 'jira' | 'slack' = 'jira'): ConnectorSyncLogEntry => ({
  id: `log-${n}`,
  jobId: `sync-${n}`,
  userId: 'user-1',
  provider,
  operation: 'list_items',
  level: n % 2 === 0 ? 'error' : 'info',
  message: `entry ${n}`,
  createdAt: '2026-01-01T00:00:01.000Z',
});

describe('createDurableConnectorSyncStore', () => {
  it('persists jobs/logs in the IndiaRecord store and filters by provider', async () => {
    const records = createFakeIndiaRecords();
    const store = createDurableConnectorSyncStore(records, {
      now: () => new Date('2026-01-02T00:00:00.000Z'),
    });

    await store.appendJob(job(1));
    await store.appendJob(job(2, 'slack'));
    await store.appendLog(log(1));
    await store.appendLog(log(2, 'slack'));

    expect(
      [...records.rows.values()].some((row) => row.data.kind === CONNECTOR_SYNC_JOB_KIND),
    ).toBe(true);
    expect(
      [...records.rows.values()].some((row) => row.data.kind === CONNECTOR_SYNC_LOG_KIND),
    ).toBe(true);

    const jobs = await store.listJobs('user-1');
    expect(jobs).toHaveLength(2);
    expect(jobs.find((item) => item.id === 'sync-2')).toMatchObject({
      status: 'failed',
      deadLettered: true,
      error: 'boom',
    });
    expect(await store.listJobs('user-1', 'slack')).toHaveLength(1);
    expect(await store.listLogs('user-1', 'jira')).toHaveLength(1);
  });

  it('prunes rows beyond the bounded per-user cap and retention window', async () => {
    const records = createFakeIndiaRecords();
    const store = createDurableConnectorSyncStore(records, {
      maxJobsPerUser: 2,
      maxLogsPerUser: 2,
      now: () => new Date('2026-01-02T00:00:00.000Z'),
    });
    for (let i = 1; i <= 4; i += 1) {
      await store.appendJob(job(i));
      await store.appendLog(log(i));
    }
    const jobs = await store.listJobs('user-1');
    expect(jobs).toHaveLength(2);
    expect(jobs.map((item) => item.id)).toEqual(['sync-4', 'sync-3']);
    expect(records.deleted.length).toBeGreaterThanOrEqual(4);
  });
});
