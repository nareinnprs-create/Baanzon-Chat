import { createBatchProcessor } from './batches';
import type { BatchRecord, BatchStore } from './batches';

function pendingBatch(id: string, status: BatchRecord['status']): BatchRecord {
  return {
    id,
    status,
    userId: 'user-1',
    requests: [
      {
        custom_id: 'req-1',
        body: { model: 'm', messages: [{ role: 'user', content: 'hi' }] },
        status: 'pending',
      },
    ],
    requestCounts: { total: 1, completed: 0, failed: 0 },
  } as unknown as BatchRecord;
}

describe('batch processor resumePendingBatches', () => {
  it('resumes validating and in-progress batches left by a restart', async () => {
    const batches = new Map<string, BatchRecord>([
      ['b1', pendingBatch('b1', 'validating')],
      ['b2', pendingBatch('b2', 'in_progress')],
    ]);
    const store = {
      getBatchById: jest.fn(async (id: string) => batches.get(id) ?? null),
      listPendingBatches: jest.fn(async () => [...batches.values()]),
      startBatch: jest.fn(async (id: string) => {
        const batch = batches.get(id);
        if (!batch) return null;
        batch.status = 'in_progress';
        return batch;
      }),
      updateBatchRequest: jest.fn(async (id: string, customId: string, patch: object) => {
        const batch = batches.get(id);
        const request = batch?.requests?.find((r) => r.custom_id === customId);
        if (request) Object.assign(request, patch);
        return batch ?? null;
      }),
      updateBatch: jest.fn(async (id: string, patch: object) => {
        const batch = batches.get(id);
        if (!batch) return null;
        Object.assign(batch, patch);
        return batch;
      }),
    } as unknown as BatchStore;

    const runCompletion = jest.fn(async () => ({ statusCode: 200, body: { id: 'ok' } }));
    const processor = createBatchProcessor({
      store,
      runCompletion,
      concurrency: 1,
      requestTimeoutMs: 5000,
    });

    const results = await processor.resumePendingBatches();
    expect(store.listPendingBatches).toHaveBeenCalledTimes(1);
    expect(runCompletion).toHaveBeenCalledTimes(2);
    expect(results.map((batch) => batch.status)).toEqual(['completed', 'completed']);
  });

  it('shares one in-flight resume pass and can run again later', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const store = {
      listPendingBatches: jest.fn(async () => {
        await gate;
        return [];
      }),
    } as unknown as BatchStore;
    const processor = createBatchProcessor({
      store,
      runCompletion: jest.fn(),
    });

    const first = processor.resumePendingBatches();
    const second = processor.resumePendingBatches();
    expect(store.listPendingBatches).toHaveBeenCalledTimes(1);
    release();
    await Promise.all([first, second]);
    await processor.resumePendingBatches();
    expect(store.listPendingBatches).toHaveBeenCalledTimes(2);
  });
});
