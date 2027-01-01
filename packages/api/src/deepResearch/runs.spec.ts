import type { DeepResearchRunRecord, DeepResearchRunStore } from './types';
import { createDeepResearchHandlers } from './handlers';

function mockResponse() {
  let statusCode = 200;
  const headers: Record<string, string> = {};
  const res = {
    status(code: number) {
      statusCode = code;
      return res;
    },
    json(body: unknown) {
      res.body = body;
      return res;
    },
    send(body: unknown) {
      res.body = body;
      return res;
    },
    setHeader(name: string, value: string) {
      headers[name.toLowerCase()] = value;
      return res;
    },
    end() {
      return res;
    },
    on() {
      return res;
    },
    body: undefined as unknown,
    get statusCode() {
      return statusCode;
    },
    headers,
  };
  return res;
}

function serverRequest(overrides: Record<string, unknown> = {}) {
  return {
    user: { id: 'user-1' },
    body: {},
    query: {},
    params: {},
    config: { config: { deepResearch: { enabled: true } } },
    ...overrides,
  } as never;
}

function createRunStore(initial: DeepResearchRunRecord[] = []) {
  const rows = new Map(initial.map((run) => [run.id, run]));
  let seq = 0;
  const store: DeepResearchRunStore = {
    save: jest.fn(async (_userId, run) => {
      seq += 1;
      const saved: DeepResearchRunRecord = {
        id: `run-${seq}`,
        ...run,
        createdAt: '2026-12-27T00:00:00.000Z',
        updatedAt: '2026-12-27T00:00:00.000Z',
      };
      rows.set(saved.id, saved);
      return saved;
    }),
    list: jest.fn(async () =>
      [...rows.values()].map((run) => ({
        id: run.id,
        topic: run.topic,
        status: run.status,
        createdAt: run.createdAt,
      })),
    ),
    get: jest.fn(async (_userId, id) => rows.get(id) ?? null),
    update: jest.fn(async (_userId, id, patch) => {
      const existing = rows.get(id);
      if (!existing) {
        return null;
      }
      const updated: DeepResearchRunRecord = {
        ...existing,
        ...patch,
        updatedAt: '2026-12-27T01:00:00.000Z',
      };
      rows.set(id, updated);
      return updated;
    }),
    remove: jest.fn(async (_userId, id) => rows.delete(id)),
  };
  return { store, rows };
}

const REPORT = {
  planId: 'plan-1',
  title: 'Fusion outlook',
  summary: 'Demand is rising.',
  generatedAt: '2026-01-01T00:00:00.000Z',
  sections: [
    {
      id: 'section-1',
      heading: 'Demand',
      body: 'Buyers are piloting systems.',
      citations: [{ id: 'citation-1', title: 'EV report', url: 'https://ev.test' }],
    },
  ],
  citations: [{ id: 'citation-1', title: 'EV report', url: 'https://ev.test' }],
};

const mockRunner = {
  createPlan: jest.fn(),
  runStep: jest.fn(),
  buildReport: jest.fn(async () => REPORT),
  askReport: jest.fn(),
};

describe('deep research saved runs', () => {
  it('saves, lists, gets, exports and deletes a run', async () => {
    const { store } = createRunStore();
    const handlers = createDeepResearchHandlers({ runner: mockRunner as never, runStore: store });

    const saveRes = mockResponse();
    await handlers.saveRun(
      serverRequest({
        body: { topic: 'Fusion', templateId: 'market', status: 'plan_ready', report: REPORT },
      }),
      saveRes as never,
    );
    expect(saveRes.statusCode).toBe(201);
    expect((saveRes.body as { run: DeepResearchRunRecord }).run.id).toBe('run-1');

    const listRes = mockResponse();
    await handlers.listRuns(serverRequest(), listRes as never);
    expect(listRes.statusCode).toBe(200);
    expect((listRes.body as { runs: unknown[] }).runs).toHaveLength(1);

    const getRes = mockResponse();
    await handlers.getRun(serverRequest({ params: { runId: 'run-1' } }), getRes as never);
    expect(getRes.statusCode).toBe(200);
    expect((getRes.body as { run: DeepResearchRunRecord }).run.report?.title).toBe(
      'Fusion outlook',
    );

    const exportRes = mockResponse();
    await handlers.exportRun(
      serverRequest({ params: { runId: 'run-1' }, query: { format: 'markdown' } }),
      exportRes as never,
    );
    expect(exportRes.statusCode).toBe(200);
    expect(String(exportRes.body)).toContain('# Fusion outlook');
    expect(exportRes.headers['content-disposition']).toContain('research-run-run-1.md');

    const deleteRes = mockResponse();
    await handlers.deleteRun(serverRequest({ params: { runId: 'run-1' } }), deleteRes as never);
    expect(deleteRes.statusCode).toBe(200);

    const missingRes = mockResponse();
    await handlers.getRun(serverRequest({ params: { runId: 'run-1' } }), missingRes as never);
    expect(missingRes.statusCode).toBe(404);
  });

  it('auto-saves a completed run when buildReport succeeds', async () => {
    const { store } = createRunStore();
    const handlers = createDeepResearchHandlers({ runner: mockRunner as never, runStore: store });
    const res = mockResponse();
    await handlers.buildReport(
      serverRequest({
        body: {
          plan: {
            topic: 'Fusion',
            steps: [{ id: 'step-1', title: 'Demand', query: 'fusion demand' }],
          },
        },
      }),
      res as never,
    );
    expect(res.statusCode).toBe(200);
    expect(store.save).toHaveBeenCalledWith(
      'user-1',
      expect.objectContaining({ topic: 'Fusion', status: 'completed', report: REPORT }),
    );
  });

  it('persists plan progress and step cursor and resumes an existing run on report build', async () => {
    const { store } = createRunStore();
    const handlers = createDeepResearchHandlers({ runner: mockRunner as never, runStore: store });

    const saveRes = mockResponse();
    await handlers.saveRun(
      serverRequest({
        body: {
          topic: 'Fusion',
          status: 'plan_ready',
          plan: {
            topic: 'Fusion',
            steps: [
              {
                id: 'step-1',
                title: 'Demand',
                query: 'fusion demand',
                status: 'pending',
                progress: 0,
              },
              {
                id: 'step-2',
                title: 'Supply',
                query: 'fusion supply',
                status: 'pending',
                progress: 0,
              },
            ],
          },
        },
      }),
      saveRes as never,
    );
    expect(saveRes.statusCode).toBe(201);

    const patchRes = mockResponse();
    await handlers.updateRun(
      serverRequest({
        params: { runId: 'run-1' },
        body: {
          status: 'paused',
          plan: {
            topic: 'Fusion',
            steps: [
              {
                id: 'step-1',
                title: 'Demand',
                query: 'fusion demand',
                status: 'completed',
                progress: 1,
              },
              {
                id: 'step-2',
                title: 'Supply',
                query: 'fusion supply',
                status: 'paused',
                progress: 0,
              },
            ],
          },
          stepCursor: { activeStepId: 'step-2', completedStepIds: ['step-1'] },
        },
      }),
      patchRes as never,
    );
    expect(patchRes.statusCode).toBe(200);
    expect((patchRes.body as { run: DeepResearchRunRecord }).run).toMatchObject({
      status: 'paused',
      stepCursor: expect.objectContaining({ activeStepId: 'step-2', completedStepIds: ['step-1'] }),
    });

    const reportRes = mockResponse();
    await handlers.buildReport(
      serverRequest({
        body: {
          runId: 'run-1',
          plan: {
            topic: 'Fusion',
            steps: [
              { id: 'step-1', title: 'Demand', query: 'fusion demand', status: 'completed' },
              { id: 'step-2', title: 'Supply', query: 'fusion supply', status: 'completed' },
            ],
          },
        },
      }),
      reportRes as never,
    );
    expect(reportRes.statusCode).toBe(200);
    expect(store.save).toHaveBeenCalledTimes(1);
    expect((await store.get('user-1', 'run-1'))?.status).toBe('completed');
  });

  it('answers 503 when no run store is configured and 400 on invalid payloads', async () => {
    const handlers = createDeepResearchHandlers({ runner: mockRunner as never });
    const res = mockResponse();
    await handlers.listRuns(serverRequest(), res as never);
    expect(res.statusCode).toBe(503);

    const { store } = createRunStore();
    const withStore = createDeepResearchHandlers({
      runner: mockRunner as never,
      runStore: store,
    });
    const invalid = mockResponse();
    await withStore.saveRun(serverRequest({ body: { topic: '' } }), invalid as never);
    expect(invalid.statusCode).toBe(400);
  });
});
