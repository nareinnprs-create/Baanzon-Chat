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

jest.mock('mongoose', () => ({
  connection: { db: { collection: (name) => mockFakeCollection(name) } },
  Types: {
    ObjectId: class ObjectId {
      constructor(value) {
        this.value = String(value);
      }
      toString() {
        return this.value;
      }
    },
  },
}));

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
});
