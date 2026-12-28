const express = require('express');
const request = require('supertest');

function mockCreateMemoryCollection() {
  const docs = [];
  const matches = (doc, filter) =>
    Object.entries(filter).every(([key, value]) => doc[key] === value);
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
    async updateOne(filter, update) {
      const doc = docs.find((entry) => matches(entry, filter));
      if (!doc) return { matchedCount: 0 };
      if (update.$set) Object.assign(doc, update.$set);
      if (update.$inc) {
        for (const [key, value] of Object.entries(update.$inc)) {
          doc[key] = (typeof doc[key] === 'number' ? doc[key] : 0) + value;
        }
      }
      return { matchedCount: 1 };
    },
    async deleteOne(filter) {
      const index = docs.findIndex((doc) => matches(doc, filter));
      if (index >= 0) docs.splice(index, 1);
      return { deletedCount: index >= 0 ? 1 : 0 };
    },
  };
}

const mockGalleryCollection = mockCreateMemoryCollection();
let mockCurrentUser = { id: 'user-1', tenantId: 'tenant-a', name: 'Owner' };

const mongoose = require('mongoose');

jest.mock('~/server/middleware', () => ({
  requireJwtAuth: (req, _res, next) => {
    req.user = mockCurrentUser;
    next();
  },
}));

const artifact = {
  _id: 'art-1',
  title: 'Launch plan',
  type: 'document',
  currentVersion: 2,
  createdAt: new Date('2026-12-26T00:00:00.000Z'),
  updatedAt: new Date('2026-12-26T00:00:00.000Z'),
};
const version = {
  _id: 'ver-2',
  artifactId: 'art-1',
  version: 2,
  content: '{"id":"d","title":"T","blocks":[]}',
  language: 'canvas',
  createdBy: 'user-1',
  createdAt: new Date('2026-12-26T00:00:00.000Z'),
};

const mockDb = {
  createArtifact: jest.fn(),
  getArtifact: jest.fn(),
  listArtifactsForUser: jest.fn(),
  updateArtifact: jest.fn(),
  deleteArtifact: jest.fn(),
  createArtifactVersion: jest.fn(),
  getArtifactVersion: jest.fn(),
  getLatestArtifactVersion: jest.fn(),
  listArtifactVersions: jest.fn(),
  deleteArtifactVersion: jest.fn(),
};
jest.mock('~/models', () => mockDb);

const artifactsRouter = require('../artifacts');
const app = express();
app.use(express.json());
app.use('/api/artifacts', artifactsRouter);

beforeEach(async () => {
  jest.clearAllMocks();
  const rows = await mockGalleryCollection.find({}).toArray();
  await Promise.all(rows.map((row) => mockGalleryCollection.deleteOne({ _id: row._id })));
  mongoose.connection.db = {
    collection: (name) =>
      name === 'artifact_gallery' ? mockGalleryCollection : mockCreateMemoryCollection(),
  };
  mockCurrentUser = { id: 'user-1', tenantId: 'tenant-a', name: 'Owner' };
  mockDb.getArtifact.mockImplementation(async (userId, id) =>
    userId === 'user-1' && id === 'art-1' ? artifact : null,
  );
  mockDb.getLatestArtifactVersion.mockResolvedValue(version);
  mockDb.createArtifact.mockResolvedValue({
    _id: 'art-clone',
    title: 'Launch plan (remix)',
    type: 'document',
    currentVersion: 0,
  });
  mockDb.createArtifactVersion.mockResolvedValue({
    ...version,
    _id: 'ver-clone',
    artifactId: 'art-clone',
    version: 1,
    createdBy: 'user-2',
  });
});

describe('artifact gallery routes', () => {
  it('publishes, lists, remixes and unpublishes through the artifacts router', async () => {
    const published = await request(app).post('/api/artifacts/art-1/publish');
    expect(published.status).toBe(201);
    expect(published.body.entry).toMatchObject({ artifactId: 'art-1', title: 'Launch plan' });
    const entryId = published.body.entry.id;

    const gallery = await request(app).get('/api/artifacts/gallery');
    expect(gallery.status).toBe(200);
    expect(gallery.body.items).toHaveLength(1);

    const detail = await request(app).get(`/api/artifacts/gallery/${entryId}`);
    expect(detail.body.entry.content).toBe(version.content);

    mockCurrentUser = { id: 'user-2', tenantId: 'tenant-a', name: 'Remixer' };
    const remix = await request(app).post(`/api/artifacts/gallery/${entryId}/remix`).send({});
    expect(remix.status).toBe(201);
    expect(remix.body.artifact.id).toBe('art-clone');
    expect(remix.body.remixedFrom).toBe(entryId);

    mockCurrentUser = { id: 'user-3', tenantId: 'tenant-b', name: 'Outsider' };
    const hidden = await request(app).get('/api/artifacts/gallery');
    expect(hidden.body.items).toHaveLength(0);

    mockCurrentUser = { id: 'user-1', tenantId: 'tenant-a', name: 'Owner' };
    const unpublish = await request(app).delete('/api/artifacts/art-1/publish');
    expect(unpublish.status).toBe(200);
    expect(unpublish.body.unpublished).toBe(true);
  });

  it('rejects publishing someone else’s artifact', async () => {
    mockCurrentUser = { id: 'user-2', tenantId: 'tenant-a', name: 'Other' };
    const res = await request(app).post('/api/artifacts/art-1/publish');
    expect(res.status).toBe(404);
    expect(mockDb.getLatestArtifactVersion).not.toHaveBeenCalled();
  });
});
