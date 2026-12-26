import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import type { IArtifact, IArtifactVersion } from '..';
import { createArtifactVersionMethods, ARTIFACT_VERSION_LIST_MAX_LIMIT } from './artifactVersion';
import { tenantStorage } from '../config/tenantContext';
import { createModels } from '../models';

jest.mock('~/config/winston', () => ({
  error: jest.fn(),
  warn: jest.fn(),
  info: jest.fn(),
  debug: jest.fn(),
}));

const TENANT_A = 'tenant-aaaaaaaaaaaaaaaaaaaa';
const TENANT_B = 'tenant-bbbbbbbbbbbbbbbbbbbb';

let mongoServer: MongoMemoryServer;
let Artifact: mongoose.Model<IArtifact>;
let ArtifactVersion: mongoose.Model<IArtifactVersion>;
let methods: ReturnType<typeof createArtifactVersionMethods>;

const user = new mongoose.Types.ObjectId().toString();

function runAs<T>(tenantId: string, fn: () => Promise<T>): Promise<T> {
  return tenantStorage.run({ tenantId }, fn);
}

async function seedArtifact(): Promise<IArtifact> {
  const artifact = await new Artifact({ title: 'A', type: 'code', user, currentVersion: 0 }).save();
  return artifact.toObject() as IArtifact;
}

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  createModels(mongoose);
  Artifact = mongoose.models.Artifact as mongoose.Model<IArtifact>;
  ArtifactVersion = mongoose.models.ArtifactVersion as mongoose.Model<IArtifactVersion>;
  methods = createArtifactVersionMethods(mongoose);
  await ArtifactVersion.init();
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

beforeEach(async () => {
  await Promise.all([Artifact.deleteMany({}), ArtifactVersion.deleteMany({})]);
});

describe('createArtifactVersion', () => {
  it('assigns sequential versions and advances the artifact counter', async () => {
    const artifact = await seedArtifact();
    const artifactId = artifact._id!.toString();

    const first = await methods.createArtifactVersion({
      artifactId,
      createdBy: user,
      content: 'one',
      language: 'typescript',
    });
    const second = await methods.createArtifactVersion({
      artifactId,
      createdBy: user,
      content: 'two',
    });

    expect(first.version).toBe(1);
    expect(second.version).toBe(2);
    expect(second.content).toBe('two');
    expect(second.language).toBeUndefined();

    const refreshed = await Artifact.findById(artifactId).lean<IArtifact>();
    expect(refreshed?.currentVersion).toBe(2);
  });

  it('rejects invalid ids', async () => {
    await expect(
      methods.createArtifactVersion({ artifactId: 'bad', createdBy: user, content: 'x' }),
    ).rejects.toThrow(/artifactId is required/i);
    await expect(
      methods.createArtifactVersion({
        artifactId: new mongoose.Types.ObjectId().toString(),
        createdBy: 'bad',
        content: 'x',
      }),
    ).rejects.toThrow(/createdBy is required/i);
  });

  it('enforces one row per (artifactId, version)', async () => {
    const artifact = await seedArtifact();
    const artifactId = artifact._id!.toString();
    await methods.createArtifactVersion({ artifactId, createdBy: user, content: 'one' });

    await expect(
      new ArtifactVersion({ artifactId, version: 1, content: 'dup', createdBy: user }).save(),
    ).rejects.toThrow();
  });
});

describe('cross-instance revision concurrency', () => {
  it('allocates unique sequential versions for concurrent unversioned writers', async () => {
    const artifact = await seedArtifact();
    const artifactId = artifact._id!.toString();
    const otherMethods = createArtifactVersionMethods(mongoose);

    const writers = Array.from({ length: 8 }, (_, index) =>
      (index % 2 === 0 ? methods : otherMethods).createArtifactVersion({
        artifactId,
        createdBy: user,
        content: `writer-${index}`,
      }),
    );
    const created = await Promise.all(writers);
    expect(created.map((entry) => entry.version).sort((a, b) => a - b)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8,
    ]);

    const rows = await ArtifactVersion.find({ artifactId }).lean();
    expect(rows).toHaveLength(8);
    expect(new Set(rows.map((row) => row.version)).size).toBe(8);
    expect((await Artifact.findById(artifactId).lean<IArtifact>())?.currentVersion).toBe(8);
  });

  it('rejects stale expectedVersion and lets only one concurrent writer win', async () => {
    const artifact = await seedArtifact();
    const artifactId = artifact._id!.toString();
    await methods.createArtifactVersion({ artifactId, createdBy: user, content: 'one' });
    const otherMethods = createArtifactVersionMethods(mongoose);

    const stale = await methods
      .createArtifactVersion({
        artifactId,
        createdBy: user,
        content: 'stale',
        expectedVersion: 0,
      })
      .catch((error) => error);
    expect(stale).toMatchObject({ code: 'VERSION_CONFLICT', currentVersion: 1 });

    const results = await Promise.allSettled([
      methods.createArtifactVersion({
        artifactId,
        createdBy: user,
        content: 'left',
        expectedVersion: 1,
      }),
      otherMethods.createArtifactVersion({
        artifactId,
        createdBy: user,
        content: 'right',
        expectedVersion: 1,
      }),
    ]);
    const fulfilled = results.filter((result) => result.status === 'fulfilled');
    const rejected = results.filter(
      (result): result is PromiseRejectedResult => result.status === 'rejected',
    );
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toMatchObject({ code: 'VERSION_CONFLICT', currentVersion: 2 });

    expect((await Artifact.findById(artifactId).lean<IArtifact>())?.currentVersion).toBe(2);
    expect(await ArtifactVersion.countDocuments({ artifactId })).toBe(2);
    expect((await methods.getLatestArtifactVersion(artifactId))?.content).toBe(
      (fulfilled[0] as PromiseFulfilledResult<IArtifactVersion>).value.content,
    );
  });

  it('reports missing artifacts and invalid expectedVersion values', async () => {
    const artifact = await seedArtifact();
    const artifactId = artifact._id!.toString();
    await expect(
      methods.createArtifactVersion({
        artifactId,
        createdBy: user,
        content: 'x',
        expectedVersion: -1,
      }),
    ).rejects.toThrow(/expectedVersion/i);
    await expect(
      methods.createArtifactVersion({
        artifactId: new mongoose.Types.ObjectId().toString(),
        createdBy: user,
        content: 'x',
        expectedVersion: 0,
      }),
    ).rejects.toMatchObject({ code: 'ARTIFACT_NOT_FOUND' });
  });
});

describe('getArtifactVersion / getLatestArtifactVersion', () => {
  it('fetches a revision and the newest revision', async () => {
    const artifact = await seedArtifact();
    const artifactId = artifact._id!.toString();
    await methods.createArtifactVersion({ artifactId, createdBy: user, content: 'one' });
    await methods.createArtifactVersion({ artifactId, createdBy: user, content: 'two' });

    expect((await methods.getArtifactVersion(artifactId, 1))?.content).toBe('one');
    expect((await methods.getLatestArtifactVersion(artifactId))?.content).toBe('two');
    expect(await methods.getArtifactVersion('bad', 1)).toBeNull();
    expect(await methods.getArtifactVersion(artifactId, 9)).toBeNull();
    expect(await methods.getLatestArtifactVersion('bad')).toBeNull();
  });
});

describe('listArtifactVersions / deleteArtifactVersionsForArtifact', () => {
  it('lists newest first, caps the page and deletes them all', async () => {
    const artifact = await seedArtifact();
    const artifactId = artifact._id!.toString();
    await methods.createArtifactVersion({ artifactId, createdBy: user, content: 'one' });
    await methods.createArtifactVersion({ artifactId, createdBy: user, content: 'two' });
    await methods.createArtifactVersion({ artifactId, createdBy: user, content: 'three' });

    expect((await methods.listArtifactVersions(artifactId)).map((v) => v.version)).toEqual([
      3, 2, 1,
    ]);
    expect(await methods.listArtifactVersions(artifactId, { limit: 2 })).toHaveLength(2);
    expect(
      await methods.listArtifactVersions(artifactId, {
        limit: ARTIFACT_VERSION_LIST_MAX_LIMIT + 50,
      }),
    ).toHaveLength(3);
    expect(await methods.listArtifactVersions('bad')).toEqual([]);

    expect(await methods.deleteArtifactVersionsForArtifact(artifactId)).toBe(3);
    expect(await methods.deleteArtifactVersionsForArtifact(artifactId)).toBe(0);
    expect(await methods.deleteArtifactVersionsForArtifact('bad')).toBe(0);
  });
});

describe('deleteArtifactVersion', () => {
  it('deletes one revision and recalculates currentVersion', async () => {
    const artifact = await seedArtifact();
    const artifactId = artifact._id!.toString();
    await methods.createArtifactVersion({ artifactId, createdBy: user, content: 'one' });
    await methods.createArtifactVersion({ artifactId, createdBy: user, content: 'two' });
    await methods.createArtifactVersion({ artifactId, createdBy: user, content: 'three' });

    expect(await methods.deleteArtifactVersion(artifactId, 2)).toBe(true);
    expect(await methods.getArtifactVersion(artifactId, 2)).toBeNull();
    expect((await Artifact.findById(artifactId).lean<IArtifact>())?.currentVersion).toBe(3);

    expect(await methods.deleteArtifactVersion(artifactId, 3)).toBe(true);
    expect((await Artifact.findById(artifactId).lean<IArtifact>())?.currentVersion).toBe(1);
    expect(await methods.deleteArtifactVersion(artifactId, 3)).toBe(false);
    expect(await methods.deleteArtifactVersion('bad', 1)).toBe(false);
    expect(await methods.deleteArtifactVersion(artifactId, 0)).toBe(false);
  });
});

describe('tenant isolation', () => {
  it('keeps revisions invisible across tenants', async () => {
    const artifact = await seedArtifact();
    const artifactId = artifact._id!.toString();
    await runAs(TENANT_A, () =>
      methods.createArtifactVersion({ artifactId, createdBy: user, content: 'alpha' }),
    );

    expect(await runAs(TENANT_B, () => methods.listArtifactVersions(artifactId))).toEqual([]);
    expect(await runAs(TENANT_B, () => methods.getLatestArtifactVersion(artifactId))).toBeNull();
  });
});
