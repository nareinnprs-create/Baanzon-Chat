const express = require('express');
const request = require('supertest');

let mockAuthRejection = null;

jest.mock('~/server/middleware', () => ({
  requireJwtAuth: (req, res, next) => {
    if (mockAuthRejection) {
      return res.status(mockAuthRejection.status).json({ error: mockAuthRejection.error });
    }
    req.user = { id: '507f1f77bcf86cd7994390aa' };
    return next();
  },
}));

jest.mock('~/models', () => ({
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
}));

const db = require('~/models');
const artifactsRouter = require('../artifacts');

const USER_ID = '507f1f77bcf86cd7994390aa';
const ARTIFACT_ID = '507f1f77bcf86cd7994390bb';

const artifact = {
  _id: ARTIFACT_ID,
  title: 'Launch plan',
  type: 'document',
  user: USER_ID,
  conversationId: 'conv-1',
  currentVersion: 2,
  metadata: { pinned: true },
  createdAt: new Date('2026-12-26T00:00:00.000Z'),
  updatedAt: new Date('2026-12-26T00:00:00.000Z'),
};

const version = (number, content, language = 'canvas') => ({
  _id: `version-${number}`,
  artifactId: ARTIFACT_ID,
  version: number,
  content,
  language,
  createdBy: USER_ID,
  createdAt: new Date('2026-12-26T00:00:00.000Z'),
});

const buildApp = () => {
  const app = express();
  app.use(express.json({ limit: '3mb' }));
  app.use('/api/artifacts', artifactsRouter);
  return app;
};

describe('artifacts route wiring', () => {
  beforeEach(() => {
    mockAuthRejection = null;
    jest.clearAllMocks();
  });

  it('rejects unauthenticated requests before touching the store', async () => {
    mockAuthRejection = { status: 401, error: 'Unauthorized' };
    const response = await request(buildApp()).get('/api/artifacts');
    expect(response.status).toBe(401);
    expect(db.listArtifactsForUser).not.toHaveBeenCalled();
  });

  it('lists and creates artifacts, creating the first revision when content is sent', async () => {
    db.listArtifactsForUser.mockResolvedValue([artifact]);
    const list = await request(buildApp()).get('/api/artifacts?limit=5');
    expect(list.status).toBe(200);
    expect(list.body.artifacts).toEqual([
      expect.objectContaining({
        id: ARTIFACT_ID,
        title: 'Launch plan',
        currentVersion: 2,
        metadata: { pinned: true },
      }),
    ]);
    expect(db.listArtifactsForUser).toHaveBeenCalledWith(USER_ID, { limit: 5 });

    db.createArtifact.mockResolvedValue({ ...artifact, currentVersion: 0 });
    db.createArtifactVersion.mockResolvedValue(version(1, '{"id":"d","title":"T","blocks":[]}'));
    const created = await request(buildApp())
      .post('/api/artifacts')
      .send({ title: 'Launch plan', content: '{"id":"d","title":"T","blocks":[]}' });
    expect(created.status).toBe(201);
    expect(created.body.artifact.currentVersion).toBe(1);
    expect(db.createArtifact).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Launch plan', type: 'document', user: USER_ID }),
    );
    expect(db.createArtifactVersion).toHaveBeenCalledWith({
      artifactId: ARTIFACT_ID,
      createdBy: USER_ID,
      content: '{"id":"d","title":"T","blocks":[]}',
    });
  });

  it('reads the latest revision, updates and deletes', async () => {
    db.getArtifact.mockResolvedValue(artifact);
    db.getLatestArtifactVersion.mockResolvedValue(version(2, 'latest'));
    const detail = await request(buildApp()).get(`/api/artifacts/${ARTIFACT_ID}`);
    expect(detail.status).toBe(200);
    expect(detail.body.latestVersion).toMatchObject({ version: 2, content: 'latest' });

    db.updateArtifact.mockResolvedValue({ ...artifact, title: 'Renamed' });
    const updated = await request(buildApp())
      .patch(`/api/artifacts/${ARTIFACT_ID}`)
      .send({ title: 'Renamed' });
    expect(updated.status).toBe(200);
    expect(updated.body.artifact.title).toBe('Renamed');
    expect(db.updateArtifact).toHaveBeenCalledWith(USER_ID, ARTIFACT_ID, { title: 'Renamed' });

    db.deleteArtifact.mockResolvedValue(true);
    const removed = await request(buildApp()).delete(`/api/artifacts/${ARTIFACT_ID}`);
    expect(removed.body).toEqual({ deleted: true });
    expect(db.deleteArtifact).toHaveBeenCalledWith(USER_ID, ARTIFACT_ID);
  });

  it('appends, lists, reads and restores revisions', async () => {
    db.getArtifact.mockResolvedValue(artifact);
    db.createArtifactVersion.mockResolvedValue(version(3, 'next'));
    const appended = await request(buildApp())
      .post(`/api/artifacts/${ARTIFACT_ID}/versions`)
      .send({ content: 'next', language: 'markdown' });
    expect(appended.status).toBe(201);
    expect(appended.body.version).toMatchObject({ version: 3, content: 'next' });

    db.listArtifactVersions.mockResolvedValue([version(2, 'two'), version(1, 'one')]);
    const listed = await request(buildApp()).get(`/api/artifacts/${ARTIFACT_ID}/versions`);
    expect(listed.body.versions.map((entry) => entry.version)).toEqual([2, 1]);
    expect(listed.body.versions[0]).not.toHaveProperty('content');

    db.getArtifactVersion.mockResolvedValue(version(1, 'one'));
    const read = await request(buildApp()).get(`/api/artifacts/${ARTIFACT_ID}/versions/1`);
    expect(read.body.version.content).toBe('one');

    db.createArtifactVersion.mockResolvedValue(version(3, 'one'));
    const restored = await request(buildApp()).post(
      `/api/artifacts/${ARTIFACT_ID}/versions/1/restore`,
    );
    expect(restored.status).toBe(201);
    expect(restored.body.restoredFrom).toBe(1);
    expect(db.createArtifactVersion).toHaveBeenCalledWith({
      artifactId: ARTIFACT_ID,
      createdBy: USER_ID,
      content: 'one',
      language: 'canvas',
    });

    db.deleteArtifactVersion.mockResolvedValue(true);
    const removed = await request(buildApp()).delete(`/api/artifacts/${ARTIFACT_ID}/versions/1`);
    expect(removed.status).toBe(200);
    expect(removed.body).toEqual({ deleted: true, version: 1 });
    expect(db.deleteArtifactVersion).toHaveBeenCalledWith(ARTIFACT_ID, 1);

    db.createArtifactVersion.mockRejectedValueOnce(
      Object.assign(new Error('stale'), { code: 'VERSION_CONFLICT', currentVersion: 3 }),
    );
    const conflicted = await request(buildApp())
      .post(`/api/artifacts/${ARTIFACT_ID}/versions`)
      .send({ content: 'stale', expectedVersion: 2 });
    expect(conflicted.status).toBe(409);
    expect(conflicted.body).toMatchObject({ code: 'VERSION_CONFLICT', currentVersion: 3 });
    expect(db.createArtifactVersion).toHaveBeenLastCalledWith({
      artifactId: ARTIFACT_ID,
      createdBy: USER_ID,
      content: 'stale',
      expectedVersion: 2,
    });

    db.deleteArtifactVersion.mockResolvedValue(false);
    const missing = await request(buildApp()).delete(`/api/artifacts/${ARTIFACT_ID}/versions/9`);
    expect(missing.status).toBe(404);

    db.getArtifact.mockResolvedValue(null);
    const notOwned = await request(buildApp()).delete(`/api/artifacts/${ARTIFACT_ID}/versions/1`);
    expect(notOwned.status).toBe(404);
    expect(db.deleteArtifactVersion).toHaveBeenCalledTimes(2);
  });

  it('compares and exports revisions with download headers', async () => {
    db.getArtifact.mockResolvedValue(artifact);
    db.getArtifactVersion.mockImplementation(async (_id, number) =>
      number === 1
        ? version(
            1,
            JSON.stringify({
              title: 'Doc',
              blocks: [{ id: 'b1', kind: 'paragraph', text: 'old' }],
            }),
          )
        : version(
            2,
            JSON.stringify({
              title: 'Doc',
              blocks: [{ id: 'b1', kind: 'paragraph', text: 'new' }],
            }),
          ),
    );

    const compared = await request(buildApp()).get(`/api/artifacts/${ARTIFACT_ID}/compare`);
    expect(compared.status).toBe(200);
    expect(compared.body).toMatchObject({
      format: 'canvas',
      from: { version: 1 },
      to: { version: 2 },
      summary: { added: 0, removed: 0, changed: 1, unchanged: 0 },
    });
    expect(db.getArtifactVersion).toHaveBeenCalledWith(ARTIFACT_ID, 1);
    expect(db.getArtifactVersion).toHaveBeenCalledWith(ARTIFACT_ID, 2);

    db.getArtifactVersion.mockResolvedValue(
      version(
        2,
        JSON.stringify({ title: 'Doc', blocks: [{ id: 'b1', kind: 'paragraph', text: 'new' }] }),
      ),
    );
    const exported = await request(buildApp()).get(
      `/api/artifacts/${ARTIFACT_ID}/export?format=md`,
    );
    expect(exported.status).toBe(200);
    expect(exported.headers['content-type']).toContain('text/markdown');
    expect(exported.headers['content-disposition']).toContain('filename="Launch-plan.md"');
    expect(exported.text).toBe('# Doc\n\nnew');
  });
});
