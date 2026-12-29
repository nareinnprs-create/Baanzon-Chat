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
  skill_marketplace_listings: createMemoryCollection(),
  skill_marketplace_installs: createMemoryCollection(),
  skill_marketplace_reviews: createMemoryCollection(),
};

let mockCurrentUser = { id: 'owner', role: 'USER', tenantId: 'tenant-a', name: 'Owner' };
const mockSkill = {
  _id: '507f1f77bcf86cd799439011',
  name: 'launch-helper',
  displayTitle: 'Launch Helper',
  description: 'Helps launch things',
  category: 'productivity',
  author: 'owner',
  authorName: 'Owner',
  tenantId: 'tenant-a',
  version: 3,
};

const mongoose = require('mongoose');

jest.mock('~/server/middleware', () => ({
  requireJwtAuth: (req, _res, next) => {
    req.user = mockCurrentUser;
    next();
  },
  requireAdminMfa: (_req, _res, next) => next(),
  canAccessSkillResource: () => (req, _res, next) => {
    if (mockCurrentUser.id !== 'owner') {
      return next();
    }
    req.resourceAccess = { resourceInfo: mockSkill };
    next();
  },
}));

jest.mock('~/server/middleware/config/app', () => (_req, _res, next) => next());
jest.mock('~/server/services/PermissionService', () => ({ grantPermission: jest.fn() }));
jest.mock('~/server/services/Files/strategies', () => ({ getStrategyFunctions: jest.fn() }));
jest.mock('~/server/middleware/limiters/uploadLimiters', () => ({
  createFileLimiters: () => ({
    fileUploadIpLimiter: (_req, _res, next) => next(),
    fileUploadUserLimiter: (_req, _res, next) => next(),
  }),
}));
jest.mock('~/server/services/Skills/sync', () => ({
  maybeRunGitHubSkillSyncForRequest: jest.fn(async () => false),
}));
jest.mock('~/server/utils/getFileStrategy', () => ({ getFileStrategy: jest.fn() }));
jest.mock('~/server/services/Skills/handlers', () => ({
  getSkillsHandlers: () => ({
    list: (_req, res) => res.json({ skills: [], has_more: false, after: null }),
    create: (_req, res) => res.status(201).json({}),
    get: (_req, res) => res.json(mockSkill),
    patch: (_req, res) => res.json(mockSkill),
    delete: (_req, res) => res.json({ deleted: true }),
    listFiles: (_req, res) => res.json({ files: [] }),
    downloadFile: (_req, res) => res.json({ content: '' }),
    deleteFile: (_req, res) => res.json({ deleted: true }),
  }),
}));
jest.mock('~/server/services/Skills/treeHandlers', () => ({
  getSkillTreeHandlers: () => ({
    getTree: (_req, res) => res.json({ nodes: [] }),
    createNode: (_req, res) => res.status(201).json({}),
    updateNode: (_req, res) => res.json({}),
    deleteNode: (_req, res) => res.json({}),
    getNodeContent: (_req, res) => res.json({ content: '' }),
    updateNodeContent: (_req, res) => res.json({}),
  }),
}));
jest.mock('~/models', () => ({
  createSkill: jest.fn(),
  getSkillById: jest.fn(),
  updateSkill: jest.fn(),
  deleteSkill: jest.fn(),
  upsertSkillFile: jest.fn(),
  getSkillFileByPath: jest.fn(),
  getRoleByName: jest.fn(),
}));

jest.mock('@librechat/api', () => {
  const actual = jest.requireActual('@librechat/api');
  return {
    ...actual,
    generateCheckAccess: () => (_req, _res, next) => next(),
    createImportHandler: () => (_req, res) => res.json({}),
  };
});

const skillsRouter = require('../skills');
const app = express();
app.use(express.json());
app.use('/api/skills', skillsRouter);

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
});

describe('skills marketplace routes', () => {
  it('publishes, moderates, installs, reviews and unpublishes a skill', async () => {
    const published = await request(app).post(`/api/skills/${mockSkill._id}/publish`).send({});
    expect(published.status).toBe(201);
    expect(published.body.listing).toMatchObject({
      status: 'pending',
      title: 'Launch Helper',
      resourceId: mockSkill._id,
    });
    const listingId = published.body.listing.id;

    const listBefore = await request(app).get('/api/skills/marketplace');
    expect(listBefore.status).toBe(200);
    expect(listBefore.body.listings).toHaveLength(0);

    mockCurrentUser = { id: 'admin', role: 'ADMIN', tenantId: 'tenant-a', name: 'Admin' };
    const queue = await request(app).get('/api/skills/marketplace/moderation');
    expect(queue.body.listings).toHaveLength(1);

    const approved = await request(app)
      .post(`/api/skills/marketplace/moderation/${listingId}`)
      .send({ action: 'approve' });
    expect(approved.body.listing.status).toBe('published');

    mockCurrentUser = { id: 'member', role: 'USER', tenantId: 'tenant-a', name: 'Member' };
    const list = await request(app).get('/api/skills/marketplace');
    expect(list.body.listings).toHaveLength(1);

    const install = await request(app).post(
      `/api/skills/marketplace/listings/${listingId}/install`,
    );
    expect(install.body.installed).toBe(true);

    const enabled = await request(app)
      .patch(`/api/skills/marketplace/listings/${listingId}/install`)
      .send({ enabled: false });
    expect(enabled.body.enabled).toBe(false);

    const review = await request(app)
      .post(`/api/skills/marketplace/listings/${listingId}/reviews`)
      .send({ rating: 5, comment: 'Great' });
    expect(review.body).toMatchObject({ count: 1, average: 5 });

    mockCurrentUser = { id: 'owner', role: 'USER', tenantId: 'tenant-a', name: 'Owner' };
    const analytics = await request(app).get(
      `/api/skills/marketplace/listings/${listingId}/analytics`,
    );
    expect(analytics.body).toMatchObject({ installs: 1, reviews: 1, averageRating: 5 });

    const unpublish = await request(app).post(`/api/skills/${mockSkill._id}/unpublish`).send({});
    expect(unpublish.body.listing.status).toBe('unpublished');
  });
});
