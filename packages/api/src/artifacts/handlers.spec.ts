import express from 'express';
import request from 'supertest';
import type { IArtifact, IArtifactVersion } from '@librechat/data-schemas';
import type { ArtifactHandlerDeps } from './handlers';
import {
  ARTIFACT_MAX_CONTENT_LENGTH,
  artifactExportFilename,
  compareArtifactContent,
  createArtifactHandlers,
  parseCanvasDocument,
} from './handlers';

type FakeArtifact = IArtifact & { _id: string };
type FakeVersion = IArtifactVersion & { _id: string; artifactId: string };

function createFakeDeps() {
  const artifacts: FakeArtifact[] = [];
  const versions: FakeVersion[] = [];
  let artifactSeq = 0;
  let versionSeq = 0;
  const now = () => new Date('2026-12-26T00:00:00.000Z');

  const deps: ArtifactHandlerDeps = {
    async createArtifact(input) {
      artifactSeq += 1;
      const artifact = {
        _id: `artifact-${artifactSeq}`,
        title: input.title,
        type: input.type,
        user: input.user,
        conversationId: input.conversationId,
        currentVersion: 0,
        metadata: input.metadata,
        createdAt: now(),
        updatedAt: now(),
      } as unknown as IArtifact;
      artifacts.push(artifact as FakeArtifact);
      return artifact;
    },
    async getArtifact(userId, artifactId) {
      return (
        artifacts.find(
          (artifact) => String(artifact._id) === artifactId && String(artifact.user) === userId,
        ) ?? null
      );
    },
    async listArtifactsForUser(userId, options) {
      return artifacts
        .filter((artifact) => String(artifact.user) === userId)
        .slice(0, options?.limit ?? 50);
    },
    async updateArtifact(userId, artifactId, patch) {
      const artifact = artifacts.find(
        (entry) => String(entry._id) === artifactId && String(entry.user) === userId,
      );
      if (!artifact) {
        return null;
      }
      if (patch.title !== undefined) {
        artifact.title = patch.title;
      }
      if (patch.metadata !== undefined) {
        artifact.metadata = patch.metadata;
      }
      artifact.updatedAt = now();
      return artifact;
    },
    async deleteArtifact(userId, artifactId) {
      const index = artifacts.findIndex(
        (entry) => String(entry._id) === artifactId && String(entry.user) === userId,
      );
      if (index === -1) {
        return false;
      }
      artifacts.splice(index, 1);
      for (let cursor = versions.length - 1; cursor >= 0; cursor -= 1) {
        if (versions[cursor].artifactId === artifactId) {
          versions.splice(cursor, 1);
        }
      }
      return true;
    },
    async createArtifactVersion(input) {
      // Yield once so concurrent handler calls can interleave, then claim the
      // revision atomically like the Mongo implementation does.
      await Promise.resolve();
      const artifact = artifacts.find((entry) => String(entry._id) === input.artifactId);
      if (input.expectedVersion !== undefined) {
        if (!artifact) {
          throw Object.assign(new Error('Artifact not found'), { code: 'ARTIFACT_NOT_FOUND' });
        }
        if (artifact.currentVersion !== input.expectedVersion) {
          throw Object.assign(new Error('Artifact has a newer revision'), {
            code: 'VERSION_CONFLICT',
            currentVersion: artifact.currentVersion,
          });
        }
      }
      const latest = versions
        .filter((entry) => entry.artifactId === input.artifactId)
        .reduce((max, entry) => Math.max(max, entry.version), 0);
      const version = {
        _id: `version-${versionSeq + 1}`,
        artifactId: input.artifactId,
        version: latest + 1,
        content: input.content,
        language: input.language,
        createdBy: input.createdBy,
        createdAt: now(),
      } as unknown as FakeVersion;
      versionSeq += 1;
      versions.push(version);
      if (artifact) {
        artifact.currentVersion = Math.max(artifact.currentVersion, version.version);
      }
      return version as unknown as IArtifactVersion;
    },
    async getArtifactVersion(artifactId, version) {
      return (
        (versions.find(
          (entry) => entry.artifactId === artifactId && entry.version === version,
        ) as unknown as IArtifactVersion) ?? null
      );
    },
    async getLatestArtifactVersion(artifactId) {
      const latest = versions
        .filter((entry) => entry.artifactId === artifactId)
        .sort((a, b) => b.version - a.version)[0];
      return (latest as unknown as IArtifactVersion) ?? null;
    },
    async listArtifactVersions(artifactId, options) {
      return versions
        .filter((entry) => entry.artifactId === artifactId)
        .sort((a, b) => b.version - a.version)
        .slice(0, options?.limit ?? 100) as unknown as IArtifactVersion[];
    },
    async deleteArtifactVersion(artifactId, version) {
      const index = versions.findIndex(
        (entry) => entry.artifactId === artifactId && entry.version === version,
      );
      if (index === -1) {
        return false;
      }
      versions.splice(index, 1);
      const artifact = artifacts.find((entry) => String(entry._id) === artifactId);
      if (artifact) {
        const latest = versions
          .filter((entry) => entry.artifactId === artifactId)
          .reduce((max, entry) => Math.max(max, entry.version), 0);
        artifact.currentVersion = latest;
      }
      return true;
    },
  };

  return { deps, artifacts, versions };
}

function buildApp(deps: ArtifactHandlerDeps, userId = 'user-1') {
  const handlers = createArtifactHandlers(deps);
  const routes = handlers as unknown as Record<keyof typeof handlers, express.RequestHandler>;
  const app = express();
  app.use(express.json({ limit: '3mb' }));
  app.use((req, _res, next) => {
    Object.assign(req, { user: { id: userId } });
    next();
  });
  app.get('/api/artifacts', routes.listArtifacts);
  app.post('/api/artifacts', routes.createArtifact);
  app.get('/api/artifacts/:id', routes.getArtifact);
  app.patch('/api/artifacts/:id', routes.updateArtifact);
  app.delete('/api/artifacts/:id', routes.deleteArtifact);
  app.get('/api/artifacts/:id/versions', routes.listVersions);
  app.post('/api/artifacts/:id/versions', routes.createVersion);
  app.get('/api/artifacts/:id/versions/:version', routes.getVersion);
  app.post('/api/artifacts/:id/versions/:version/restore', routes.restoreVersion);
  app.delete('/api/artifacts/:id/versions/:version', routes.deleteVersion);
  app.get('/api/artifacts/:id/compare', routes.compareVersions);
  app.get('/api/artifacts/:id/export', routes.exportArtifact);
  return app;
}

const canvasDoc = (title: string, blocks: Array<{ id: string; kind: string; text: string }>) =>
  JSON.stringify({ id: 'doc-1', title, blocks });

describe('artifact library and revision handlers', () => {
  it('creates an artifact with an initial version, lists, reads, updates and deletes it', async () => {
    const { deps, versions } = createFakeDeps();
    const app = buildApp(deps);
    const created = await request(app)
      .post('/api/artifacts')
      .send({
        title: '  Launch plan  ',
        type: 'document',
        conversationId: 'conv-1',
        content: canvasDoc('Launch plan', [{ id: 'b1', kind: 'heading', text: 'Goals' }]),
        language: 'canvas',
      });
    expect(created.status).toBe(201);
    expect(created.body.artifact).toMatchObject({
      title: 'Launch plan',
      type: 'document',
      currentVersion: 1,
    });
    expect(created.body.version).toMatchObject({ version: 1, language: 'canvas' });
    expect(versions).toHaveLength(1);
    const id = created.body.artifact.id;

    const detail = await request(app).get(`/api/artifacts/${id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.artifact.currentVersion).toBe(1);
    expect(detail.body.latestVersion.content).toContain('Goals');

    const list = await request(app).get('/api/artifacts?limit=10');
    expect(list.status).toBe(200);
    expect(list.body.artifacts).toHaveLength(1);

    const updated = await request(app)
      .patch(`/api/artifacts/${id}`)
      .send({ title: 'Launch plan v2', metadata: { pinned: true } });
    expect(updated.status).toBe(200);
    expect(updated.body.artifact).toMatchObject({
      title: 'Launch plan v2',
      metadata: { pinned: true },
    });
    expect((await request(app).patch(`/api/artifacts/${id}`).send({ title: '  ' })).status).toBe(
      400,
    );
    expect((await request(app).patch(`/api/artifacts/${id}`).send({ metadata: [] })).status).toBe(
      400,
    );

    const removed = await request(app).delete(`/api/artifacts/${id}`);
    expect(removed.body).toEqual({ deleted: true });
    expect(versions).toHaveLength(0);
    expect((await request(app).get(`/api/artifacts/${id}`)).status).toBe(404);
  });

  it('validates creation input and content bounds', async () => {
    const { deps } = createFakeDeps();
    const app = buildApp(deps);
    expect((await request(app).post('/api/artifacts').send({ title: '' })).status).toBe(400);
    expect(
      (await request(app).post('/api/artifacts').send({ title: 'A', type: 'video' })).status,
    ).toBe(400);
    expect(
      (await request(app).post('/api/artifacts').send({ title: 'A', metadata: 'x' })).status,
    ).toBe(400);
    expect(
      (
        await request(app)
          .post('/api/artifacts')
          .send({ title: 'A', language: 'x'.repeat(101) })
      ).status,
    ).toBe(400);
    const tooLong = await request(app)
      .post('/api/artifacts')
      .send({ title: 'A', content: 'x'.repeat(ARTIFACT_MAX_CONTENT_LENGTH + 1) });
    expect(tooLong.status).toBe(400);
    expect(tooLong.body.error).toContain(String(ARTIFACT_MAX_CONTENT_LENGTH));
  });

  it('appends versions, lists summaries without content, reads one and restores an older copy', async () => {
    const { deps } = createFakeDeps();
    const app = buildApp(deps);
    const created = await request(app)
      .post('/api/artifacts')
      .send({ title: 'Notes', content: 'first line' });
    const id = created.body.artifact.id;

    const second = await request(app)
      .post(`/api/artifacts/${id}/versions`)
      .send({ content: 'second line', language: 'markdown' });
    expect(second.status).toBe(201);
    expect(second.body.version).toMatchObject({ version: 2, content: 'second line' });

    expect(
      (await request(app).post(`/api/artifacts/${id}/versions`).send({ content: '' })).status,
    ).toBe(400);

    const list = await request(app).get(`/api/artifacts/${id}/versions`);
    expect(list.status).toBe(200);
    expect(list.body.versions.map((entry: { version: number }) => entry.version)).toEqual([2, 1]);
    expect(list.body.versions[0]).not.toHaveProperty('content');
    expect(list.body.versions[0]).toMatchObject({ language: 'markdown', size: 11 });

    const first = await request(app).get(`/api/artifacts/${id}/versions/1`);
    expect(first.status).toBe(200);
    expect(first.body.version.content).toBe('first line');
    expect((await request(app).get(`/api/artifacts/${id}/versions/abc`)).status).toBe(400);
    expect((await request(app).get(`/api/artifacts/${id}/versions/9`)).status).toBe(404);

    const restored = await request(app).post(`/api/artifacts/${id}/versions/1/restore`);
    expect(restored.status).toBe(201);
    expect(restored.body.restoredFrom).toBe(1);
    expect(restored.body.version).toMatchObject({ version: 3, content: 'first line' });
    expect((await request(app).post(`/api/artifacts/${id}/versions/9/restore`)).status).toBe(404);
    expect((await request(app).get(`/api/artifacts/${id}`)).body.artifact.currentVersion).toBe(3);

    const removed = await request(app).delete(`/api/artifacts/${id}/versions/2`);
    expect(removed.status).toBe(200);
    expect(removed.body).toEqual({ deleted: true, version: 2 });
    expect((await request(app).get(`/api/artifacts/${id}/versions/2`)).status).toBe(404);
    expect((await request(app).delete(`/api/artifacts/${id}/versions/2`)).status).toBe(404);
    expect((await request(app).delete(`/api/artifacts/${id}/versions/abc`)).status).toBe(400);
    expect((await request(app).get(`/api/artifacts/${id}`)).body.artifact.currentVersion).toBe(3);
  });

  it('scopes every revision operation to the artifact owner', async () => {
    const { deps } = createFakeDeps();
    const ownerApp = buildApp(deps, 'user-1');
    const created = await request(ownerApp)
      .post('/api/artifacts')
      .send({ title: 'Private', content: 'secret' });
    const id = created.body.artifact.id;

    const otherApp = buildApp(deps, 'user-2');
    expect((await request(otherApp).get(`/api/artifacts/${id}`)).status).toBe(404);
    expect((await request(otherApp).get(`/api/artifacts/${id}/versions`)).status).toBe(404);
    expect((await request(otherApp).get(`/api/artifacts/${id}/versions/1`)).status).toBe(404);
    expect((await request(otherApp).post(`/api/artifacts/${id}/versions/1/restore`)).status).toBe(
      404,
    );
    expect((await request(otherApp).delete(`/api/artifacts/${id}/versions/1`)).status).toBe(404);
    expect((await request(otherApp).get(`/api/artifacts/${id}/compare`)).status).toBe(404);
    expect((await request(otherApp).get(`/api/artifacts/${id}/export`)).status).toBe(404);
    expect(
      (await request(otherApp).patch(`/api/artifacts/${id}`).send({ title: 'X' })).status,
    ).toBe(404);
    expect((await request(otherApp).delete(`/api/artifacts/${id}`)).status).toBe(404);
    expect((await request(otherApp).get('/api/artifacts')).body.artifacts).toEqual([]);
  });

  it('rejects stale expectedVersion writes and serializes concurrent revisions', async () => {
    const { deps, versions } = createFakeDeps();
    const slowDeps: ArtifactHandlerDeps = {
      ...deps,
      async createArtifactVersion(input) {
        await new Promise((resolve) => setTimeout(resolve, 5));
        return deps.createArtifactVersion(input);
      },
    };
    const app = buildApp(slowDeps);
    const created = await request(app)
      .post('/api/artifacts')
      .send({ title: 'Concurrent', content: 'v1' });
    const id = created.body.artifact.id;

    expect(
      (
        await request(app)
          .post(`/api/artifacts/${id}/versions`)
          .send({ content: 'stale', expectedVersion: 0 })
      ).status,
    ).toBe(409);
    expect(
      (
        await request(app)
          .post(`/api/artifacts/${id}/versions`)
          .send({ content: 'bad', expectedVersion: -1 })
      ).status,
    ).toBe(400);

    const [first, second] = await Promise.all([
      request(app).post(`/api/artifacts/${id}/versions`).send({ content: 'v2' }),
      request(app).post(`/api/artifacts/${id}/versions`).send({ content: 'v3' }),
    ]);
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect([first.body.version.version, second.body.version.version].sort()).toEqual([2, 3]);
    expect(versions.filter((entry) => entry.artifactId === id)).toHaveLength(3);

    const staleRestore = await request(app)
      .post(`/api/artifacts/${id}/versions/1/restore`)
      .send({ expectedVersion: 1 });
    expect(staleRestore.status).toBe(409);
    expect(staleRestore.body).toMatchObject({ code: 'VERSION_CONFLICT', currentVersion: 3 });

    const freshRestore = await request(app)
      .post(`/api/artifacts/${id}/versions/1/restore`)
      .send({ expectedVersion: 3 });
    expect(freshRestore.status).toBe(201);
    expect(freshRestore.body.version.version).toBe(4);

    const conflictDeps: ArtifactHandlerDeps = {
      ...deps,
      async createArtifactVersion() {
        throw Object.assign(new Error('duplicate'), { code: 11000 });
      },
    };
    const conflict = await request(buildApp(conflictDeps))
      .post(`/api/artifacts/${id}/versions`)
      .send({ content: 'dup' });
    expect(conflict.status).toBe(409);
    expect(conflict.body.code).toBe('VERSION_CONFLICT');
  });

  it('serializes concurrent writers across handler instances without a process-local lock', async () => {
    const { deps, versions } = createFakeDeps();
    const appA = buildApp(deps);
    const appB = buildApp(deps);
    const created = await request(appA)
      .post('/api/artifacts')
      .send({ title: 'Distributed', content: 'v1' });
    const id = created.body.artifact.id;

    const results = await Promise.all([
      request(appA).post(`/api/artifacts/${id}/versions`).send({ content: 'a' }),
      request(appB).post(`/api/artifacts/${id}/versions`).send({ content: 'b' }),
      request(appA).post(`/api/artifacts/${id}/versions`).send({ content: 'c' }),
    ]);
    expect(results.map((response) => response.status)).toEqual([201, 201, 201]);
    expect(
      results
        .map((response) => response.body.version.version)
        .sort((left: number, right: number) => left - right),
    ).toEqual([2, 3, 4]);
    expect(versions.filter((entry) => entry.artifactId === id)).toHaveLength(4);

    // Two writers holding the same expectedVersion: one wins, one gets 409.
    const [first, second] = await Promise.all([
      request(appA)
        .post(`/api/artifacts/${id}/versions`)
        .send({ content: 'd', expectedVersion: 4 }),
      request(appB)
        .post(`/api/artifacts/${id}/versions`)
        .send({ content: 'e', expectedVersion: 4 }),
    ]);
    const statuses = [first.status, second.status].sort();
    expect(statuses).toEqual([201, 409]);
    const conflict = first.status === 409 ? first : second;
    expect(conflict.body).toMatchObject({ code: 'VERSION_CONFLICT', currentVersion: 5 });
    expect(versions.filter((entry) => entry.artifactId === id)).toHaveLength(5);
  });

  it('compares canvas revisions block by block and text revisions line by line', async () => {
    const { deps } = createFakeDeps();
    const app = buildApp(deps);
    const created = await request(app)
      .post('/api/artifacts')
      .send({
        title: 'Canvas',
        content: canvasDoc('Doc', [
          { id: 'b1', kind: 'paragraph', text: 'one' },
          { id: 'b2', kind: 'paragraph', text: 'two' },
        ]),
      });
    const id = created.body.artifact.id;
    await request(app)
      .post(`/api/artifacts/${id}/versions`)
      .send({
        content: canvasDoc('Doc v2', [
          { id: 'b1', kind: 'paragraph', text: 'one changed' },
          { id: 'b3', kind: 'paragraph', text: 'three' },
        ]),
      });

    const compared = await request(app).get(`/api/artifacts/${id}/compare`);
    expect(compared.status).toBe(200);
    expect(compared.body).toMatchObject({
      format: 'canvas',
      from: { version: 1 },
      to: { version: 2 },
      summary: { added: 1, removed: 1, changed: 1, unchanged: 0 },
      titleChanged: true,
      titleFrom: 'Doc',
      titleTo: 'Doc v2',
    });
    expect(compared.body.changes).toEqual([
      { kind: 'changed', blockId: 'b1', text: 'one changed', previousText: 'one' },
      { kind: 'added', blockId: 'b3', text: 'three' },
      { kind: 'removed', blockId: 'b2', text: 'two' },
    ]);

    const explicit = await request(app).get(`/api/artifacts/${id}/compare?from=1&to=1`);
    expect(explicit.body.summary).toEqual({ added: 0, removed: 0, changed: 0, unchanged: 2 });
    expect((await request(app).get(`/api/artifacts/${id}/compare?from=x`)).status).toBe(400);
    expect((await request(app).get(`/api/artifacts/${id}/compare?to=9`)).status).toBe(404);

    const textArtifact = await request(app)
      .post('/api/artifacts')
      .send({ title: 'Code', type: 'code', content: 'a\nb\nc' });
    const textId = textArtifact.body.artifact.id;
    await request(app).post(`/api/artifacts/${textId}/versions`).send({ content: 'a\nc\nd' });
    const textCompared = await request(app).get(`/api/artifacts/${textId}/compare`);
    expect(textCompared.body).toMatchObject({
      format: 'text',
      summary: { added: 1, removed: 1, changed: 0, unchanged: 2 },
    });
    expect(textCompared.body.changes).toEqual([
      { kind: 'removed', text: 'b' },
      { kind: 'added', text: 'd' },
    ]);
  });

  it('exports canvas and text artifacts in md, html, json and txt formats', async () => {
    const { deps } = createFakeDeps();
    const app = buildApp(deps);
    const created = await request(app)
      .post('/api/artifacts')
      .send({
        title: 'My Canvas',
        content: canvasDoc('My <Canvas>', [
          { id: 'b1', kind: 'heading', text: 'Title' },
          { id: 'b2', kind: 'quote', text: 'quoted' },
          { id: 'b3', kind: 'code', text: 'const x = 1;' },
          { id: 'b4', kind: 'paragraph', text: 'Body & text' },
        ]),
      });
    const id = created.body.artifact.id;

    const md = await request(app).get(`/api/artifacts/${id}/export`);
    expect(md.status).toBe(200);
    expect(md.headers['content-type']).toContain('text/markdown');
    expect(md.headers['content-disposition']).toContain('filename="My-Canvas.md"');
    expect(md.text).toContain('# My <Canvas>');
    expect(md.text).toContain('## Title');
    expect(md.text).toContain('> quoted');
    expect(md.text).toContain('```\nconst x = 1;\n```');

    const html = await request(app).get(`/api/artifacts/${id}/export?format=html`);
    expect(html.headers['content-type']).toContain('text/html');
    expect(html.text).toContain('<h1>My &lt;Canvas&gt;</h1>');
    expect(html.text).toContain('<blockquote>quoted</blockquote>');
    expect(html.text).toContain('<pre><code>const x = 1;</code></pre>');
    expect(html.text).toContain('<p>Body &amp; text</p>');

    const json = await request(app).get(`/api/artifacts/${id}/export?format=json`);
    expect(json.headers['content-type']).toContain('application/json');
    expect(JSON.parse(json.text)).toMatchObject({ title: 'My <Canvas>' });

    const txt = await request(app).get(`/api/artifacts/${id}/export?format=txt&version=1`);
    expect(txt.text).toContain('My <Canvas>');
    expect(txt.text).toContain('const x = 1;');

    const code = await request(app)
      .post('/api/artifacts')
      .send({ title: 'snippet', type: 'code', content: 'print("<hi>")' });
    const codeHtml = await request(app).get(
      `/api/artifacts/${code.body.artifact.id}/export?format=html`,
    );
    expect(codeHtml.text).toContain('<pre>print(&quot;&lt;hi&gt;&quot;)</pre>');
    const codeMd = await request(app).get(`/api/artifacts/${code.body.artifact.id}/export`);
    expect(codeMd.text).toBe('print("<hi>")');

    expect((await request(app).get(`/api/artifacts/${id}/export?format=pdf`)).status).toBe(400);
    expect((await request(app).get(`/api/artifacts/${id}/export?version=9`)).status).toBe(404);
    expect((await request(app).get(`/api/artifacts/${id}/export?version=abc`)).status).toBe(400);

    const empty = await request(app).post('/api/artifacts').send({ title: 'No revisions' });
    expect((await request(app).get(`/api/artifacts/${empty.body.artifact.id}/export`)).status).toBe(
      404,
    );
  });
});

describe('artifact pure helpers', () => {
  it('recognises only well-formed canvas documents', () => {
    expect(parseCanvasDocument('not json')).toBeNull();
    expect(parseCanvasDocument('[]')).toBeNull();
    expect(parseCanvasDocument('{"blocks":[{"id":"b1"}]}')).toBeNull();
    expect(parseCanvasDocument(canvasDoc('T', []))).toEqual({
      id: 'doc-1',
      title: 'T',
      blocks: [],
    });
  });

  it('falls back to a line diff for mixed canvas/text revisions and caps huge inputs', () => {
    const mixed = compareArtifactContent(
      canvasDoc('T', [{ id: 'b1', kind: 'paragraph', text: 'a' }]),
      'plain text',
    );
    expect(mixed.format).toBe('text');

    const before = Array.from({ length: 600 }, (_, index) => `line ${index}`).join('\n');
    const after = Array.from({ length: 600 }, (_, index) => `line ${index + 1}`).join('\n');
    const large = compareArtifactContent(before, after);
    expect(large.format).toBe('text');
    expect(large.summary.added).toBe(1);
    expect(large.summary.removed).toBe(1);
    expect(large.summary.unchanged).toBe(599);
  });

  it('builds safe export filenames', () => {
    expect(artifactExportFilename('  Q4 / Plan  ', 'md')).toBe('Q4-Plan.md');
    expect(artifactExportFilename('***', 'html')).toBe('artifact.html');
  });
});
