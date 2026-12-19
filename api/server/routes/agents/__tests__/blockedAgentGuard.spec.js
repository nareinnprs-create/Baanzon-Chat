const express = require('express');
const request = require('supertest');

const mockState = { docs: [], failRead: false };

jest.mock('mongoose', () => {
  const actual = jest.requireActual('mongoose');
  return {
    ...actual,
    connection: {
      db: {
        collection: () => ({
          findOne: async (filter) => {
            if (mockState.failRead) {
              throw new Error('db down');
            }
            return (
              mockState.docs.find(
                (doc) => doc.userId === filter.userId && doc.agentId === filter.agentId,
              ) ?? null
            );
          },
        }),
      },
    },
  };
});

const guard = require('~/server/services/Agents/blockedAgentGuard');

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = { id: 'user-1' };
    next();
  });
  app.use(guard);
  app.post('/chat', (_req, res) => res.json({ ok: true }));
  return app;
}

describe('blocked agent chat guard', () => {
  beforeEach(() => {
    mockState.docs = [];
    mockState.failRead = false;
  });

  it('rejects a blocked agent before the run handler', async () => {
    mockState.docs.push({ userId: 'user-1', agentId: 'agent_1' });
    const res = await request(buildApp())
      .post('/chat')
      .send({ endpoint: 'agents', agent_id: 'agent_1' });
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ error: 'This agent is blocked', code: 'AGENT_BLOCKED' });
  });

  it('allows an agent blocked only for another user', async () => {
    mockState.docs.push({ userId: 'user-2', agentId: 'agent_1' });
    const res = await request(buildApp())
      .post('/chat')
      .send({ endpoint: 'agents', agent_id: 'agent_1' });
    expect(res.status).toBe(200);
  });

  it('fails open when the block collection read throws', async () => {
    mockState.failRead = true;
    const res = await request(buildApp())
      .post('/chat')
      .send({ endpoint: 'agents', agent_id: 'agent_1' });
    expect(res.status).toBe(200);
  });
});
