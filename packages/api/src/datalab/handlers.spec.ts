import express from 'express';
import request from 'supertest';
import type {
  DataLabDashboardRecord,
  DataLabShareMode,
  DataLabShareSnapshot,
  DataLabStore,
  NewDataLabDashboard,
} from './store';
import type { DataLabPythonRunner } from './python';
import { DATA_LAB_MAX_COLUMNS, DATA_LAB_MAX_ROWS } from './constants';
import { createDataLabHandlers } from './handlers';

function createFakeStore(): DataLabStore & { docs: DataLabDashboardRecord[] } {
  const docs: DataLabDashboardRecord[] = [];
  let seq = 0;
  return {
    docs,
    async listByUser(userId, limit) {
      return docs
        .filter((doc) => doc.userId === userId)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .slice(0, limit);
    },
    async countByUser(userId) {
      return docs.filter((doc) => doc.userId === userId).length;
    },
    async insert(record: NewDataLabDashboard) {
      seq += 1;
      const _id = `id-${seq}`;
      docs.push({ ...record, _id });
      return { _id };
    },
    async findByIdForUser(userId, id) {
      return docs.find((doc) => String(doc._id) === id && doc.userId === userId) ?? null;
    },
    async deleteByIdForUser(userId, id) {
      const index = docs.findIndex((doc) => String(doc._id) === id && doc.userId === userId);
      if (index === -1) {
        return false;
      }
      docs.splice(index, 1);
      return true;
    },
    async findByShareToken(token) {
      return docs.find((doc) => doc.shareToken === token) ?? null;
    },
    async setShareToken(
      userId,
      id,
      token,
      sharedAt,
      mode: DataLabShareMode = 'live',
      snapshot: DataLabShareSnapshot | null = null,
    ) {
      const doc = docs.find((entry) => String(entry._id) === id && entry.userId === userId);
      if (!doc) {
        return false;
      }
      doc.shareToken = token;
      doc.sharedAt = sharedAt;
      doc.shareMode = mode;
      doc.shareSnapshot = snapshot;
      return true;
    },
    async clearShareToken(userId, id) {
      const doc = docs.find((entry) => String(entry._id) === id && entry.userId === userId);
      if (!doc) {
        return false;
      }
      doc.shareToken = null;
      doc.sharedAt = null;
      doc.shareMode = null;
      doc.shareSnapshot = null;
      return true;
    },
  };
}

function withUser(userId: string) {
  return (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    Object.assign(req, { user: { id: userId } });
    next();
  };
}

function buildApp(store: DataLabStore, runPython?: DataLabPythonRunner) {
  const handlers = createDataLabHandlers({ store, runPython });
  const routes = handlers as unknown as Record<keyof typeof handlers, express.RequestHandler>;
  const app = express();
  app.use(express.json({ limit: '3mb' }));
  app.get('/api/datalab/shared/:token', routes.getSharedDashboard);
  app.use(withUser('user-1'));
  app.get('/api/datalab/dashboards', routes.listDashboards);
  app.post('/api/datalab/dashboards', routes.createDashboard);
  app.get('/api/datalab/dashboards/:id', routes.getDashboard);
  app.delete('/api/datalab/dashboards/:id', routes.deleteDashboard);
  app.post('/api/datalab/dashboards/:id/share', routes.shareDashboard);
  app.delete('/api/datalab/dashboards/:id/share', routes.unshareDashboard);
  app.post('/api/datalab/python', routes.runPython);
  return app;
}

function buildOwnerRouter(store: DataLabStore) {
  const handlers = createDataLabHandlers({ store });
  const routes = handlers as unknown as Record<keyof typeof handlers, express.RequestHandler>;
  const router = express.Router();
  router.get('/dashboards', routes.listDashboards);
  router.post('/dashboards', routes.createDashboard);
  router.get('/dashboards/:id', routes.getDashboard);
  router.delete('/dashboards/:id', routes.deleteDashboard);
  router.post('/dashboards/:id/share', routes.shareDashboard);
  return router;
}

const table = {
  columns: [
    { key: 'name', label: 'Name', type: 'string' },
    { key: 'amount', label: 'Amount', type: 'number' },
  ],
  rows: [{ name: 'A', amount: 10 }],
};

describe('Data Lab dashboard handlers', () => {
  it('creates, lists, reads and deletes a saved view with bounded fields', async () => {
    const store = createFakeStore();
    const app = buildApp(store);
    const created = await request(app)
      .post('/api/datalab/dashboards')
      .send({
        name: '  Revenue view  ',
        table,
        chartKind: 'bar',
        filters: [{ column: 'amount', operator: 'greaterThan', value: '5' }],
        derived: [{ key: 'd1', label: 'D', column: 'amount', mode: 'cumulative' }],
      });
    expect(created.status).toBe(201);
    expect(created.body.dashboard).toMatchObject({
      name: 'Revenue view',
      rowCount: 1,
      columnCount: 2,
      shared: false,
    });
    const id = created.body.dashboard.id;

    const list = await request(app).get('/api/datalab/dashboards');
    expect(list.status).toBe(200);
    expect(list.body.dashboards).toHaveLength(1);

    const one = await request(app).get(`/api/datalab/dashboards/${id}`);
    expect(one.status).toBe(200);
    expect(one.body).toMatchObject({
      id,
      name: 'Revenue view',
      chartKind: 'bar',
      table,
    });
    expect(one.body.filters).toHaveLength(1);
    expect(one.body.derived).toHaveLength(1);

    const removed = await request(app).delete(`/api/datalab/dashboards/${id}`);
    expect(removed.body).toEqual({ deleted: true });
    expect((await request(app).get(`/api/datalab/dashboards/${id}`)).status).toBe(404);
  });

  it('defaults unknown chart kinds and rejects invalid or oversized input', async () => {
    const app = buildApp(createFakeStore());
    const created = await request(app)
      .post('/api/datalab/dashboards')
      .send({ name: 'View', table, chartKind: 'radar' });
    expect(created.status).toBe(201);

    expect(
      (await request(app).post('/api/datalab/dashboards').send({ name: '', table })).status,
    ).toBe(400);
    expect(
      (await request(app).post('/api/datalab/dashboards').send({ name: 'x', table: null })).status,
    ).toBe(400);
    expect(
      (
        await request(app)
          .post('/api/datalab/dashboards')
          .send({ name: 'x', table: { columns: [], rows: [] } })
      ).status,
    ).toBe(400);

    const tooManyRows = {
      columns: table.columns,
      rows: Array.from({ length: DATA_LAB_MAX_ROWS + 1 }, () => ({ name: 'A', amount: 1 })),
    };
    const rowResponse = await request(app)
      .post('/api/datalab/dashboards')
      .send({ name: 'big', table: tooManyRows });
    expect(rowResponse.status).toBe(413);
    expect(rowResponse.body.error).toContain(String(DATA_LAB_MAX_ROWS));

    const tooManyColumns = {
      columns: Array.from({ length: DATA_LAB_MAX_COLUMNS + 1 }, (_, index) => ({
        key: `c${index}`,
        label: `C${index}`,
        type: 'string',
      })),
      rows: [],
    };
    expect(
      (
        await request(app)
          .post('/api/datalab/dashboards')
          .send({ name: 'wide', table: tooManyColumns })
      ).status,
    ).toBe(413);

    expect(
      (
        await request(app)
          .post('/api/datalab/dashboards')
          .send({ name: 'f', table, filters: Array.from({ length: 21 }, () => ({})) })
      ).status,
    ).toBe(400);
    expect(
      (
        await request(app)
          .post('/api/datalab/dashboards')
          .send({ name: 'd', table, derived: Array.from({ length: 11 }, () => ({})) })
      ).status,
    ).toBe(400);
  });

  it('caps saved views per user', async () => {
    const store = createFakeStore();
    const app = buildApp(store);
    for (let index = 0; index < 50; index += 1) {
      const response = await request(app)
        .post('/api/datalab/dashboards')
        .send({ name: `View ${index}`, table });
      expect(response.status).toBe(201);
    }
    const overflow = await request(app)
      .post('/api/datalab/dashboards')
      .send({ name: 'One too many', table });
    expect(overflow.status).toBe(409);
  });

  it('shares a view through a read-only token and revokes it', async () => {
    const store = createFakeStore();
    const app = buildApp(store);
    const created = await request(app)
      .post('/api/datalab/dashboards')
      .send({ name: 'Shared', table, chartKind: 'pie' });
    const id = created.body.dashboard.id;

    const shared = await request(app).post(`/api/datalab/dashboards/${id}/share`);
    expect(shared.status).toBe(200);
    expect(shared.body.shared).toBe(true);
    expect(shared.body.token).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
    expect(shared.body.path).toBe(`/api/datalab/shared/${shared.body.token}`);

    const publicRead = await request(app).get(`/api/datalab/shared/${shared.body.token}`);
    expect(publicRead.status).toBe(200);
    expect(publicRead.body).toMatchObject({
      id,
      name: 'Shared',
      table,
      chartKind: 'pie',
    });
    expect(publicRead.body.sharedAt).toBeTruthy();

    expect((await request(app).get('/api/datalab/shared/not-a-valid-token')).status).toBe(404);
    expect(
      (await request(app).get('/api/datalab/shared/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA')).status,
    ).toBe(404);

    expect(shared.body.mode).toBe('live');
    expect(publicRead.body.mode).toBe('live');

    const unshared = await request(app).delete(`/api/datalab/dashboards/${id}/share`);
    expect(unshared.body).toEqual({ shared: false });
    expect((await request(app).get(`/api/datalab/shared/${shared.body.token}`)).status).toBe(404);
  });

  it('reads the current dashboard for live shares and freezes snapshot shares', async () => {
    const store = createFakeStore();
    const app = buildApp(store);
    const created = await request(app)
      .post('/api/datalab/dashboards')
      .send({ name: 'Live', table, chartKind: 'bar' });
    const id = created.body.dashboard.id;

    const live = await request(app)
      .post(`/api/datalab/dashboards/${id}/share`)
      .send({ mode: 'live' });
    expect(live.status).toBe(200);
    expect(live.body.mode).toBe('live');
    expect((await request(app).get('/api/datalab/dashboards')).body.dashboards[0].shareMode).toBe(
      'live',
    );

    // A dashboard edit after sharing is reflected by the live token.
    const updatedTable = { ...table, rows: [{ name: 'B', amount: 99 }] };
    store.docs[0].name = 'Live renamed';
    store.docs[0].table = updatedTable;
    const liveRead = await request(app).get(`/api/datalab/shared/${live.body.token}`);
    expect(liveRead.status).toBe(200);
    expect(liveRead.body).toMatchObject({
      name: 'Live renamed',
      table: updatedTable,
      mode: 'live',
    });

    // Snapshot mode keeps the state captured at share time.
    store.docs[0].name = 'Snapshot source';
    store.docs[0].table = table;
    const snapshot = await request(app)
      .post(`/api/datalab/dashboards/${id}/share`)
      .send({ mode: 'snapshot' });
    expect(snapshot.status).toBe(200);
    expect(snapshot.body.mode).toBe('snapshot');
    store.docs[0].name = 'Changed later';
    store.docs[0].table = updatedTable;
    const snapshotRead = await request(app).get(`/api/datalab/shared/${snapshot.body.token}`);
    expect(snapshotRead.status).toBe(200);
    expect(snapshotRead.body).toMatchObject({
      name: 'Snapshot source',
      table,
      mode: 'snapshot',
    });

    // Deleting the dashboard invalidates both modes.
    await request(app).delete(`/api/datalab/dashboards/${id}`);
    expect((await request(app).get(`/api/datalab/shared/${live.body.token}`)).status).toBe(404);
    expect((await request(app).get(`/api/datalab/shared/${snapshot.body.token}`)).status).toBe(404);
  });

  it('rejects an invalid share mode', async () => {
    const app = buildApp(createFakeStore());
    const created = await request(app)
      .post('/api/datalab/dashboards')
      .send({ name: 'Mode', table });
    const id = created.body.dashboard.id;
    const response = await request(app)
      .post(`/api/datalab/dashboards/${id}/share`)
      .send({ mode: 'bogus' });
    expect(response.status).toBe(400);
  });

  it('scopes dashboards to their owner', async () => {
    const store = createFakeStore();
    const app = buildApp(store);
    const created = await request(app)
      .post('/api/datalab/dashboards')
      .send({ name: 'Mine', table });
    const id = created.body.dashboard.id;

    const other = express();
    other.use(express.json());
    other.use(withUser('user-2'));
    other.use('/api/datalab', buildOwnerRouter(store));
    expect((await request(other).get(`/api/datalab/dashboards/${id}`)).status).toBe(404);
    expect((await request(other).post(`/api/datalab/dashboards/${id}/share`)).status).toBe(404);
    expect((await request(other).delete(`/api/datalab/dashboards/${id}`)).body).toEqual({
      deleted: false,
    });
  });
});

describe('Data Lab Python bridge handler', () => {
  it('answers NOT_CONFIGURED when no sandbox runner is wired', async () => {
    const app = buildApp(createFakeStore());
    const response = await request(app).post('/api/datalab/python').send({ code: 'print(1)' });
    expect(response.status).toBe(503);
    expect(response.body.code).toBe('NOT_CONFIGURED');
  });

  it('validates the snippet and table before running', async () => {
    const runPython = jest.fn(async (_input: Parameters<DataLabPythonRunner>[0]) => ({
      stdout: '',
      stderr: '',
      exitCode: 0,
    }));
    const app = buildApp(createFakeStore(), runPython);
    expect((await request(app).post('/api/datalab/python').send({})).status).toBe(400);
    expect(
      (
        await request(app)
          .post('/api/datalab/python')
          .send({ code: 'x'.repeat(20_001) })
      ).status,
    ).toBe(413);
    expect(
      (
        await request(app)
          .post('/api/datalab/python')
          .send({ code: 'print(1)', table: { columns: [], rows: [] } })
      ).status,
    ).toBe(400);
    expect(runPython).not.toHaveBeenCalled();
  });

  it('forwards the snippet and table to the runner and returns its output', async () => {
    const runPython = jest.fn(async (_input: Parameters<DataLabPythonRunner>[0]) => ({
      stdout: '42\n',
      stderr: '',
      exitCode: 0,
    }));
    const app = buildApp(createFakeStore(), runPython);
    const response = await request(app)
      .post('/api/datalab/python')
      .send({ code: 'print(sum(r["amount"] for r in ROWS))', table });
    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      ok: true,
      stdout: '42\n',
      stderr: '',
      exitCode: 0,
      timedOut: false,
      truncated: false,
    });
    expect(runPython).toHaveBeenCalledWith(
      expect.objectContaining({ code: expect.stringContaining('ROWS'), table, userId: 'user-1' }),
    );
  });

  it('maps runner failures to a 502 with EXECUTION_FAILED', async () => {
    const runPython = jest.fn(async (_input: Parameters<DataLabPythonRunner>[0]) => {
      throw new Error('sandbox down');
    });
    const app = buildApp(createFakeStore(), runPython);
    const response = await request(app).post('/api/datalab/python').send({ code: 'print(1)' });
    expect(response.status).toBe(502);
    expect(response.body).toEqual({ code: 'EXECUTION_FAILED', error: 'sandbox down' });
  });
});
