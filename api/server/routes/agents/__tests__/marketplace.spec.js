const express = require('express');
const request = require('supertest');

function createMemoryCollection() {
  const docs = [];
  const matches = (doc, filter) =>
    Object.entries(filter).every(([key, value]) => doc[key] === value);
  const apply = (doc, update) => {
    const next = { ...doc };
    if (update.$set) Object.assign(next, update.$set);
    if (update.$inc) {
      for (const [key, value] of Object.entries(update.$inc)) {
        next[key] = (typeof next[key] === 'number' ? next[key] : 0) + value;
      }
    }
    return next;
  };
  return {
    async findOne(filter) {
      return docs.find((doc) => matches(doc, filter)) ?? null;
    },
    find(filter) {
      return {
        async toArray() {
          return docs.filter((doc) => matches(doc, filter)).map((doc) => ({ ...doc }));
        },
      };
    },
    async insertOne(doc) {
      docs.push({ ...doc });
      return { insertedId: doc._id };
    },
    async updateOne(filter, update, options) {
      const index = docs.findIndex((doc) => matches(doc, filter));
      if (index === -1) {
        if (options?.upsert) {
          docs.push({ ...(update.$setOnInsert ?? {}), ...apply({ ...filter }, update) });
        }
        return { matchedCount: 0 };
      }
      docs[index] = apply(docs[index], update);
      return { matchedCount: 1 };
    },
    async deleteOne(filter) {
      const before = docs.length;
      for (let i = docs.length - 1; i >= 0; i -= 1) {
        if (matches(docs[i], filter)) docs.splice(i, 1);
      }
      return { deletedCount: before - docs.length };
    },
  };
}

const mockCollections = {
  agent_marketplace_listings: createMemoryCollection(),
  agent_marketplace_installs: createMemoryCollection(),
  agent_marketplace_reviews: createMemoryCollection(),
};

let mockCurrentUser = { id: 'owner', role: 'USER', tenantId: 'tenant-a', name: 'Owner' };
const mockGetAgent = jest.fn();
const mongoose = require('mongoose');

jest.mock('~/server/middleware', () => ({
  requireJwtAuth: (req, _res, next) => {
    req.user = mockCurrentUser;
    next();
  },
  requireAdminMfa: jest.requireActual('../../../middleware/requireAdminMfa'),
  checkBan: (_req, _res, next) => next(),
}));

jest.mock('~/server/middleware/roles/capabilities', () => ({
  requireCapability: () => (req, res, next) => {
    if (req.user?.role !== 'ADMIN') {
      return res.status(403).json({ error: 'Forbidden' });
    }
    return next();
  },
}));

jest.mock('~/models', () => ({
  getAgent: (...args) => mockGetAgent(...args),
}));

const marketplaceRouter = require('../marketplace');
const app = express();
app.use(express.json());
app.use('/api/agents/marketplace', marketplaceRouter);

const agent = {
  _id: 'agent-1',
  id: 'agent-1',
  name: 'Research Bot',
  description: 'Researches things',
  category: 'research',
  author: 'owner',
  authorName: 'Owner',
  tenantId: 'tenant-a',
  version: 2,
};

beforeEach(async () => {
  jest.clearAllMocks();
  await Promise.all(
    Object.values(mockCollections).map(async (collection) => {
      const rows = await collection.find({}).toArray();
      await Promise.all(rows.map((row) => collection.deleteOne({ _id: row._id })));
    }),
  );
  mongoose.connection.db = { collection: (name) => mockCollections[name] };
  mockCurrentUser = { id: 'owner', role: 'USER', tenantId: 'tenant-a', name: 'Owner' };
  mockGetAgent.mockImplementation(async (query) =>
    query.id === agent.id || query._id === agent.id ? agent : null,
  );
});

describe('agent marketplace routes', () => {
  it('publishes an owned agent, moderates it, installs and reviews it', async () => {
    const published = await request(app)
      .post('/api/agents/marketplace/publish')
      .send({ agentId: 'agent-1' });
    expect(published.status).toBe(201);
    expect(published.body.listing).toMatchObject({ status: 'pending', title: 'Research Bot' });
    const listingId = published.body.listing.id;

    mockCurrentUser = { id: 'member', role: 'USER', tenantId: 'tenant-a', name: 'Member' };
    const nonOwner = await request(app)
      .post('/api/agents/marketplace/publish')
      .send({ agentId: 'agent-1' });
    expect(nonOwner.status).toBe(403);

    mockCurrentUser = {
      id: 'admin',
      role: 'ADMIN',
      tenantId: 'tenant-a',
      name: 'Admin',
      twoFactorEnabled: true,
    };
    const queue = await request(app).get('/api/agents/marketplace/moderation');
    expect(queue.status).toBe(200);
    expect(queue.body.listings).toHaveLength(1);

    const approved = await request(app)
      .post(`/api/agents/marketplace/moderation/${listingId}`)
      .send({ action: 'approve' });
    expect(approved.body.listing.status).toBe('published');

    const verified = await request(app)
      .post(`/api/agents/marketplace/moderation/${listingId}/verify`)
      .send({ verified: true });
    expect(verified.body.listing.verified).toBe(true);

    mockCurrentUser = { id: 'member', role: 'USER', tenantId: 'tenant-a', name: 'Member' };
    const list = await request(app).get('/api/agents/marketplace');
    expect(list.body.listings).toHaveLength(1);
    expect(list.body.listings[0].verified).toBe(true);

    const install = await request(app).post(
      `/api/agents/marketplace/listings/${listingId}/install`,
    );
    expect(install.status).toBe(200);
    expect(install.body.installed).toBe(true);

    const disabled = await request(app)
      .patch(`/api/agents/marketplace/listings/${listingId}/install`)
      .send({ enabled: false });
    expect(disabled.body.enabled).toBe(false);

    const review = await request(app)
      .post(`/api/agents/marketplace/listings/${listingId}/reviews`)
      .send({ rating: 4, comment: 'Useful' });
    expect(review.body).toMatchObject({ count: 1, average: 4 });

    const outsider = { ...mockCurrentUser, id: 'other', tenantId: 'tenant-b' };
    mockCurrentUser = outsider;
    const hidden = await request(app).get('/api/agents/marketplace');
    expect(hidden.body.listings).toHaveLength(0);

    mockCurrentUser = { id: 'owner', role: 'USER', tenantId: 'tenant-a', name: 'Owner' };
    const analytics = await request(app).get(
      `/api/agents/marketplace/listings/${listingId}/analytics`,
    );
    expect(analytics.body).toMatchObject({
      installs: 1,
      enabledInstalls: 0,
      reviews: 1,
      averageRating: 4,
    });

    const unpublish = await request(app)
      .post('/api/agents/marketplace/unpublish')
      .send({ agentId: 'agent-1' });
    expect(unpublish.body.listing.status).toBe('unpublished');
  });

  it('requires admin MFA on agent marketplace moderation routes', async () => {
    const previous = process.env.ADMIN_MFA_REQUIRED;
    delete process.env.ADMIN_MFA_REQUIRED;
    mockCurrentUser = {
      id: 'admin',
      role: 'ADMIN',
      tenantId: 'tenant-a',
      name: 'Admin',
      twoFactorEnabled: false,
    };
    try {
      const queue = await request(app).get('/api/agents/marketplace/moderation');
      expect(queue.status).toBe(403);
      expect(queue.body).toMatchObject({ error: 'MFA required', code: 'mfa_required' });

      const moderate = await request(app)
        .post('/api/agents/marketplace/moderation/listing-1')
        .send({ action: 'approve' });
      expect(moderate.status).toBe(403);
      expect(moderate.body).toMatchObject({ error: 'MFA required', code: 'mfa_required' });
    } finally {
      if (previous === undefined) delete process.env.ADMIN_MFA_REQUIRED;
      else process.env.ADMIN_MFA_REQUIRED = previous;
    }
  });
});
