jest.mock(
  '@librechat/data-schemas',
  () => ({
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn() },
  }),
  { virtual: true },
);

import type { Response } from 'express';
import type { ServerRequest } from '~/types/http';
import type { GalleryCollection } from './gallery';
import { createArtifactGalleryHandlers } from './gallery';

function memoryGallery(): GalleryCollection & { docs: Array<Record<string, unknown>> } {
  const docs: Array<Record<string, unknown>> = [];
  const matches = (doc: Record<string, unknown>, filter: Record<string, unknown>) =>
    Object.entries(filter).every(([key, value]) => doc[key] === value);
  return {
    docs,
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
      const set = update.$set as Record<string, unknown> | undefined;
      if (set) Object.assign(doc, set);
      const inc = update.$inc as Record<string, number> | undefined;
      if (inc) {
        for (const [key, value] of Object.entries(inc)) {
          doc[key] = (typeof doc[key] === 'number' ? (doc[key] as number) : 0) + value;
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

function mockRes() {
  const res = {
    statusCode: 200,
    body: undefined as unknown,
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(payload: unknown) {
      res.body = payload;
      return res;
    },
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return res as unknown as Response & { statusCode: number; body: any };
}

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

function build(overrides: Record<string, unknown> = {}) {
  const gallery = memoryGallery();
  const deps = {
    getArtifact: jest.fn(async (userId: string, id: string) =>
      userId === 'user-1' && id === 'art-1' ? artifact : null,
    ),
    getLatestArtifactVersion: jest.fn(async () => version),
    createArtifact: jest.fn(async (input: { title: string; type: string; user: string }) => ({
      _id: 'art-clone',
      title: input.title,
      type: input.type,
      currentVersion: 0,
    })),
    createArtifactVersion: jest.fn(async (input: { content: string; language?: string }) => ({
      _id: 'ver-clone',
      artifactId: 'art-clone',
      version: 1,
      content: input.content,
      language: input.language,
      createdBy: 'user-2',
      createdAt: new Date('2026-12-27T00:00:00.000Z'),
    })),
    listArtifactsForUser: jest.fn(),
    updateArtifact: jest.fn(),
    deleteArtifact: jest.fn(),
    getArtifactVersion: jest.fn(),
    listArtifactVersions: jest.fn(),
    deleteArtifactVersion: jest.fn(),
    gallery: () => gallery,
    now: () => new Date('2026-12-27T00:00:00.000Z'),
    newId: () => 'entry-1',
    ...overrides,
  };
  const handlers = createArtifactGalleryHandlers(deps as never);
  return { gallery, deps, handlers };
}

function req(
  user: { id: string; tenantId?: string; name?: string },
  options: {
    params?: Record<string, string>;
    query?: Record<string, string>;
    body?: Record<string, unknown>;
  } = {},
) {
  return {
    user,
    params: options.params ?? {},
    query: options.query ?? {},
    body: options.body ?? {},
  } as unknown as ServerRequest;
}

describe('createArtifactGalleryHandlers', () => {
  it('publishes the latest revision and lists it within the tenant', async () => {
    const { handlers, deps } = build();
    const publishRes = mockRes();
    await handlers.publish(
      req({ id: 'user-1', tenantId: 'tenant-a', name: 'Owner' }, { params: { id: 'art-1' } }),
      publishRes,
    );
    expect(publishRes.statusCode).toBe(201);
    expect(publishRes.body.entry).toMatchObject({
      id: 'entry-1',
      artifactId: 'art-1',
      title: 'Launch plan',
      content: version.content,
      remixes: 0,
    });
    expect(deps.getLatestArtifactVersion).toHaveBeenCalledWith('art-1');

    const ownTenant = mockRes();
    await handlers.listGallery(req({ id: 'user-2', tenantId: 'tenant-a' }), ownTenant);
    expect(ownTenant.body.items).toHaveLength(1);
    expect(ownTenant.body.items[0].preview).toBe(version.content.slice(0, 280));

    const otherTenant = mockRes();
    await handlers.listGallery(req({ id: 'user-3', tenantId: 'tenant-b' }), otherTenant);
    expect(otherTenant.body.items).toHaveLength(0);
  });

  it('remixes a gallery entry into a caller-owned artifact and unpublishes', async () => {
    const { handlers, deps, gallery } = build();
    await handlers.publish(
      req({ id: 'user-1', tenantId: 'tenant-a', name: 'Owner' }, { params: { id: 'art-1' } }),
      mockRes(),
    );

    const remixRes = mockRes();
    await handlers.remix(
      req({ id: 'user-2', tenantId: 'tenant-a' }, { params: { entryId: 'entry-1' }, body: {} }),
      remixRes,
    );
    expect(remixRes.statusCode).toBe(201);
    expect(remixRes.body.artifact).toMatchObject({
      id: 'art-clone',
      title: 'Launch plan (remix)',
      currentVersion: 1,
    });
    expect(deps.createArtifactVersion).toHaveBeenCalledWith({
      artifactId: 'art-clone',
      createdBy: 'user-2',
      content: version.content,
      language: 'canvas',
    });
    expect(gallery.docs[0].remixes).toBe(1);

    const detail = mockRes();
    await handlers.getGalleryItem(
      req({ id: 'user-2', tenantId: 'tenant-a' }, { params: { entryId: 'entry-1' } }),
      detail,
    );
    expect(detail.body.entry.content).toBe(version.content);

    const unpublishRes = mockRes();
    await handlers.unpublish(
      req({ id: 'user-1', tenantId: 'tenant-a' }, { params: { id: 'art-1' } }),
      unpublishRes,
    );
    expect(unpublishRes.body.unpublished).toBe(true);
    expect(gallery.docs).toHaveLength(0);

    const missing = mockRes();
    await handlers.publish(
      req({ id: 'user-2', tenantId: 'tenant-a' }, { params: { id: 'art-1' } }),
      missing,
    );
    expect(missing.statusCode).toBe(404);
  });

  it('blocks cross-tenant gallery reads and remixes', async () => {
    const { handlers, deps } = build();
    await handlers.publish(
      req({ id: 'user-1', tenantId: 'tenant-a', name: 'Owner' }, { params: { id: 'art-1' } }),
      mockRes(),
    );
    const outsiderGet = mockRes();
    await handlers.getGalleryItem(
      req({ id: 'user-9', tenantId: 'tenant-b' }, { params: { entryId: 'entry-1' } }),
      outsiderGet,
    );
    expect(outsiderGet.statusCode).toBe(404);

    const outsiderRemix = mockRes();
    await handlers.remix(
      req({ id: 'user-9', tenantId: 'tenant-b' }, { params: { entryId: 'entry-1' } }),
      outsiderRemix,
    );
    expect(outsiderRemix.statusCode).toBe(404);
    expect(deps.createArtifact).not.toHaveBeenCalled();
  });

  it('rate limits publish and remix endpoints per user', async () => {
    const { handlers, deps } = build({
      rateLimits: {
        publish: { limit: 1, windowMs: 60_000 },
        remix: { limit: 1, windowMs: 60_000 },
      },
    });
    await handlers.publish(
      req({ id: 'user-1', tenantId: 'tenant-a', name: 'Owner' }, { params: { id: 'art-1' } }),
      mockRes(),
    );
    const secondPublish = mockRes();
    await handlers.publish(
      req({ id: 'user-1', tenantId: 'tenant-a', name: 'Owner' }, { params: { id: 'art-1' } }),
      secondPublish,
    );
    expect(secondPublish.statusCode).toBe(429);

    const firstRemix = mockRes();
    await handlers.remix(
      req({ id: 'user-2', tenantId: 'tenant-a' }, { params: { entryId: 'entry-1' }, body: {} }),
      firstRemix,
    );
    expect(firstRemix.statusCode).toBe(201);
    deps.createArtifact.mockClear();
    const secondRemix = mockRes();
    await handlers.remix(
      req({ id: 'user-2', tenantId: 'tenant-a' }, { params: { entryId: 'entry-1' }, body: {} }),
      secondRemix,
    );
    expect(secondRemix.statusCode).toBe(429);
    expect(secondRemix.body).toMatchObject({ code: 'rate_limited' });
    expect(deps.createArtifact).not.toHaveBeenCalled();
  });
});
