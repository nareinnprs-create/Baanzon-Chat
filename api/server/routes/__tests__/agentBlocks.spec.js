const express = require('express');
const request = require('supertest');

jest.mock('~/server/middleware/requireJwtAuth', () => (req, _res, next) => {
  req.user = { id: 'user-1' };
  next();
});

const mockStore = {};

function mockFakeCollection(name) {
  if (!mockStore[name]) {
    mockStore[name] = { docs: [] };
  }
  const store = mockStore[name];
  const matches = (doc, filter) =>
    Object.entries(filter).every(([key, value]) => String(doc[key]) === String(value));
  return {
    find: (filter = {}) => ({
      toArray: async () => store.docs.filter((doc) => matches(doc, filter)),
    }),
    updateOne: async (filter, update) => {
      const idx = store.docs.findIndex((doc) => matches(doc, filter));
      const next = {
        ...(idx >= 0 ? store.docs[idx] : { _id: `id-${store.docs.length + 1}` }),
        ...(update.$set ?? {}),
        ...(update.$setOnInsert ?? {}),
      };
      if (idx >= 0) {
        store.docs[idx] = next;
      } else {
        store.docs.push(next);
      }
      return { modifiedCount: 1 };
    },
    deleteOne: async (filter) => {
      const before = store.docs.length;
      store.docs = store.docs.filter((doc) => !matches(doc, filter));
      return { deletedCount: before - store.docs.length };
    },
  };
}

jest.mock('mongoose', () => ({
  connection: { db: { collection: (name) => mockFakeCollection(name) } },
}));

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/agent-blocks', require('~/server/routes/agentBlocks'));
  return app;
}

describe('agent blocks route', () => {
  beforeEach(() => {
    for (const key of Object.keys(mockStore)) {
      delete mockStore[key];
    }
  });

  it('blocks, lists and unblocks an agent', async () => {
    const app = buildApp();
    const empty = await request(app).get('/api/agent-blocks');
    expect(empty.status).toBe(200);
    expect(empty.body).toEqual({ agentIds: [] });

    const blocked = await request(app)
      .post('/api/agent-blocks')
      .send({ agentId: 'agent-1', blocked: true });
    expect(blocked.status).toBe(200);
    expect(blocked.body).toEqual({ agentId: 'agent-1', blocked: true });

    const listed = await request(app).get('/api/agent-blocks');
    expect(listed.body).toEqual({ agentIds: ['agent-1'] });

    const unblocked = await request(app)
      .post('/api/agent-blocks')
      .send({ agentId: 'agent-1', blocked: false });
    expect(unblocked.status).toBe(200);
    expect(unblocked.body).toEqual({ agentId: 'agent-1', blocked: false });

    const after = await request(app).get('/api/agent-blocks');
    expect(after.body).toEqual({ agentIds: [] });
  });

  it('validates agentId and blocked', async () => {
    const app = buildApp();
    expect(
      (await request(app).post('/api/agent-blocks').send({ agentId: '', blocked: true })).status,
    ).toBe(400);
    expect(
      (await request(app).post('/api/agent-blocks').send({ agentId: 'agent-1', blocked: 'yes' }))
        .status,
    ).toBe(400);
  });
});
