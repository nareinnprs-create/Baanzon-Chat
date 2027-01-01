const express = require('express');
const request = require('supertest');

jest.mock('~/server/middleware/requireJwtAuth', () => (req, _res, next) => {
  req.user = { id: 'user-1' };
  next();
});

const mockStore = {};

function mockFakeCollection(name) {
  if (!mockStore[name]) {
    mockStore[name] = { docs: [], idSeq: 0 };
  }
  const store = mockStore[name];
  return {
    find: (filter = {}) => {
      const matched = () =>
        store.docs.filter((doc) =>
          Object.entries(filter).every(([key, value]) => String(doc[key]) === String(value)),
        );
      const cursor = {
        sort: () => cursor,
        limit: () => cursor,
        project: () => cursor,
        toArray: async () => matched(),
      };
      return cursor;
    },
    findOne: async (filter) => {
      const match = store.docs.find((doc) =>
        Object.entries(filter).every(([key, value]) => String(doc[key]) === String(value)),
      );
      return match ?? null;
    },
    insertOne: async (doc) => {
      store.idSeq += 1;
      const _id = `id-${store.idSeq}`;
      store.docs.push({ ...doc, _id });
      return { insertedId: _id };
    },
    updateOne: async (filter, update) => {
      const idx = store.docs.findIndex((doc) =>
        Object.entries(filter).every(([key, value]) => String(doc[key]) === String(value)),
      );
      const next = {
        ...(idx >= 0 ? store.docs[idx] : { _id: `id-${store.docs.length + 1}` }),
        ...(update.$set ?? {}),
        ...(update.$setOnInsert ?? {}),
      };
      if (idx >= 0) store.docs[idx] = next;
      else store.docs.push(next);
      return { modifiedCount: 1 };
    },
    countDocuments: async (filter = {}) =>
      store.docs.filter((doc) =>
        Object.entries(filter).every(([key, value]) => String(doc[key]) === String(value)),
      ).length,
    deleteOne: async (filter) => {
      const before = store.docs.length;
      store.docs = store.docs.filter(
        (doc) =>
          !Object.entries(filter).every(([key, value]) => String(doc[key]) === String(value)),
      );
      return { deletedCount: before - store.docs.length };
    },
    deleteMany: async (filter = {}) => {
      const before = store.docs.length;
      store.docs = store.docs.filter(
        (doc) =>
          !Object.entries(filter).every(([key, value]) => String(doc[key]) === String(value)),
      );
      return { deletedCount: before - store.docs.length };
    },
  };
}

jest.mock('mongoose', () => {
  const actual = jest.requireActual('mongoose');
  return {
    ...actual,
    connection: { db: { collection: (name) => mockFakeCollection(name) } },
    Types: {
      ...actual.Types,
      ObjectId: class ObjectId {
        constructor(value) {
          this.value = String(value);
        }
        toString() {
          return this.value;
        }
      },
    },
  };
});

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/datalab', require('~/server/routes/datalab'));
  app.use('/api/agent-ratings', require('~/server/routes/agentRatings'));
  return app;
}

describe('data lab dashboards and agent ratings routes', () => {
  beforeEach(() => {
    for (const key of Object.keys(mockStore)) {
      delete mockStore[key];
    }
  });

  it('saves, lists, reads and deletes a dashboard', async () => {
    const app = buildApp();
    const created = await request(app)
      .post('/api/datalab/dashboards')
      .send({
        name: 'Revenue view',
        table: { columns: [{ key: 'a', label: 'A' }], rows: [{ a: 1 }] },
        chartKind: 'bar',
      });
    expect(created.status).toBe(201);
    const id = created.body.dashboard.id;

    const list = await request(app).get('/api/datalab/dashboards');
    expect(list.status).toBe(200);
    expect(list.body.dashboards).toHaveLength(1);

    const one = await request(app).get(`/api/datalab/dashboards/${id}`);
    expect(one.status).toBe(200);
    expect(one.body.name).toBe('Revenue view');

    const removed = await request(app).delete(`/api/datalab/dashboards/${id}`);
    expect(removed.status).toBe(200);
    expect(removed.body.deleted).toBe(true);

    const missing = await request(app).get(`/api/datalab/dashboards/${id}`);
    expect(missing.status).toBe(404);
  });

  it('validates dashboard input', async () => {
    const app = buildApp();
    expect((await request(app).post('/api/datalab/dashboards').send({ name: '' })).status).toBe(
      400,
    );
    expect(
      (
        await request(app)
          .post('/api/datalab/dashboards')
          .send({ name: 'x', table: { columns: [], rows: [] } })
      ).status,
    ).toBe(400);
  });

  it('enforces large-table limits on saved views', async () => {
    const app = buildApp();
    const tooManyRows = {
      columns: [{ key: 'a', label: 'A' }],
      rows: Array.from({ length: 5001 }, () => ({ a: 1 })),
    };
    const rowsResponse = await request(app)
      .post('/api/datalab/dashboards')
      .send({ name: 'big', table: tooManyRows });
    expect(rowsResponse.status).toBe(413);
    expect(rowsResponse.body.error).toContain('5000');

    const tooManyColumns = {
      columns: Array.from({ length: 101 }, (_, index) => ({
        key: `c${index}`,
        label: `C${index}`,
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
  });

  it('shares a saved view through a read-only token and revokes it', async () => {
    const app = buildApp();
    const created = await request(app)
      .post('/api/datalab/dashboards')
      .send({
        name: 'Shared view',
        table: { columns: [{ key: 'a', label: 'A' }], rows: [{ a: 1 }] },
      });
    const id = created.body.dashboard.id;

    const shared = await request(app).post(`/api/datalab/dashboards/${id}/share`);
    expect(shared.status).toBe(200);
    expect(shared.body.shared).toBe(true);
    expect(shared.body.token).toMatch(/^[A-Za-z0-9_-]{16,64}$/);

    const read = await request(app).get(`/api/datalab/shared/${shared.body.token}`);
    expect(read.status).toBe(200);
    expect(read.body).toMatchObject({ id, name: 'Shared view' });
    expect(read.body.table.rows).toEqual([{ a: 1 }]);

    expect((await request(app).get('/api/datalab/shared/unknown-token')).status).toBe(404);

    const revoked = await request(app).delete(`/api/datalab/dashboards/${id}/share`);
    expect(revoked.body).toEqual({ shared: false });
    expect((await request(app).get(`/api/datalab/shared/${shared.body.token}`)).status).toBe(404);
  });

  it('answers NOT_CONFIGURED for Python when no sandbox is configured', async () => {
    const app = buildApp();
    const response = await request(app).post('/api/datalab/python').send({ code: 'print(1)' });
    expect(response.status).toBe(503);
    expect(response.body.code).toBe('NOT_CONFIGURED');
  });

  it('rates an agent and clears the rating', async () => {
    const app = buildApp();
    const up = await request(app)
      .post('/api/agent-ratings')
      .send({ agentId: 'agent_1', rating: 1 });
    expect(up.status).toBe(200);
    expect(up.body).toMatchObject({ up: 1, down: 0, average: 1, mine: 1 });

    const read = await request(app).get('/api/agent-ratings/agent_1');
    expect(read.status).toBe(200);
    expect(read.body.mine).toBe(1);

    const cleared = await request(app)
      .post('/api/agent-ratings')
      .send({ agentId: 'agent_1', rating: 0 });
    expect(cleared.body.up).toBe(0);

    const invalid = await request(app).post('/api/agent-ratings').send({ agentId: '', rating: 5 });
    expect(invalid.status).toBe(400);
  });

  describe('data lab natural-language query', () => {
    const columns = [
      { key: 'name', label: 'Name', type: 'string' },
      { key: 'amount', label: 'Amount', type: 'number' },
    ];
    const originalFetch = global.fetch;
    const originalAccount = process.env.CF_ACCOUNT_ID;
    const originalToken = process.env.CF_API_TOKEN;
    const originalBaseUrl = process.env.OPRAIZ_BASEURL;
    const originalApiKey = process.env.OPRAIZ_API_KEY;

    function mockModel(content) {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ choices: [{ message: { content } }] }),
      });
    }

    beforeEach(() => {
      process.env.CF_ACCOUNT_ID = 'acct';
      process.env.CF_API_TOKEN = 'token';
    });

    afterEach(() => {
      global.fetch = originalFetch;
      process.env.CF_ACCOUNT_ID = originalAccount;
      process.env.CF_API_TOKEN = originalToken;
      process.env.OPRAIZ_BASEURL = originalBaseUrl;
      process.env.OPRAIZ_API_KEY = originalApiKey;
    });

    it('validates the request and configuration', async () => {
      const app = buildApp();
      expect((await request(app).post('/api/datalab/query').send({ columns })).status).toBe(400);
      expect((await request(app).post('/api/datalab/query').send({ query: 'x' })).status).toBe(400);
      delete process.env.CF_ACCOUNT_ID;
      delete process.env.OPRAIZ_BASEURL;
      delete process.env.OPRAIZ_API_KEY;
      expect(
        (await request(app).post('/api/datalab/query').send({ query: 'x', columns })).status,
      ).toBe(503);
    });

    it('sanitizes the model spec against the real columns', async () => {
      const app = buildApp();
      mockModel(
        JSON.stringify({
          filters: [
            { column: 'amount', operator: 'greaterThan', value: '1000' },
            { column: 'nope', operator: 'equals', value: 'x' },
            { column: 'name', operator: 'bogus', value: 'x' },
          ],
          derived: [
            { column: 'amount', mode: 'cumulative' },
            { column: 'name', mode: 'percent' },
          ],
          sort: { column: 'amount', direction: 'desc' },
          chartKind: 'bar',
          explanation: 'Rows over 1000.',
        }),
      );
      const res = await request(app)
        .post('/api/datalab/query')
        .send({ query: 'rows over 1000', columns, sampleRows: [{ name: 'A', amount: 5 }] });
      expect(res.status).toBe(200);
      expect(res.body.filters).toEqual([
        { column: 'amount', operator: 'greaterThan', value: '1000' },
      ]);
      expect(res.body.derived).toHaveLength(1);
      expect(res.body.derived[0]).toMatchObject({ column: 'amount', mode: 'cumulative' });
      expect(res.body.sort).toEqual({ key: 'amount', direction: 'desc' });
      expect(res.body.chartKind).toBe('bar');
      expect(res.body.explanation).toBe('Rows over 1000.');
    });

    it('rejects a model answer without a JSON object and handles provider failures', async () => {
      const app = buildApp();
      mockModel('sorry, I cannot help');
      expect(
        (await request(app).post('/api/datalab/query').send({ query: 'x', columns })).status,
      ).toBe(422);

      mockModel('{not json}');
      expect(
        (await request(app).post('/api/datalab/query').send({ query: 'x', columns })).status,
      ).toBe(422);

      global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 500 });
      expect(
        (await request(app).post('/api/datalab/query').send({ query: 'x', columns })).status,
      ).toBe(502);

      global.fetch = jest.fn().mockRejectedValue(new Error('network'));
      expect(
        (await request(app).post('/api/datalab/query').send({ query: 'x', columns })).status,
      ).toBe(502);
    });
  });
});
