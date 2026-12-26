import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createDigestLockMethods, type DigestLockMethods } from './digestLock';

let mongoServer: InstanceType<typeof MongoMemoryServer>;
let methods: DigestLockMethods;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  methods = createDigestLockMethods(mongoose);
  await methods.acquireDigestLock({
    key: '__init__',
    owner: 'init',
    ttlMs: 1000,
    now: new Date(0),
  });
  await mongoose.models.DigestLock.init();
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

beforeEach(async () => {
  await mongoose.models.DigestLock.deleteMany({});
});

const T0 = new Date('2026-12-26T12:00:00.000Z');

describe('digest lock methods', () => {
  it('acquires a free lock, rejects a second owner, and releases by owner', async () => {
    expect(
      await methods.acquireDigestLock({ key: 'digest', owner: 'owner-1', ttlMs: 60_000, now: T0 }),
    ).toBe(true);
    expect(
      await methods.acquireDigestLock({ key: 'digest', owner: 'owner-2', ttlMs: 60_000, now: T0 }),
    ).toBe(false);

    expect(await methods.releaseDigestLock({ key: 'digest', owner: 'owner-2' })).toBe(false);
    expect(await methods.releaseDigestLock({ key: 'digest', owner: 'owner-1' })).toBe(true);
    expect(
      await methods.acquireDigestLock({ key: 'digest', owner: 'owner-2', ttlMs: 60_000, now: T0 }),
    ).toBe(true);
  });

  it('lets another owner steal an expired lock', async () => {
    expect(
      await methods.acquireDigestLock({ key: 'digest', owner: 'owner-1', ttlMs: 60_000, now: T0 }),
    ).toBe(true);
    const beforeExpiry = new Date(T0.getTime() + 59_000);
    expect(
      await methods.acquireDigestLock({
        key: 'digest',
        owner: 'owner-2',
        ttlMs: 60_000,
        now: beforeExpiry,
      }),
    ).toBe(false);
    const afterExpiry = new Date(T0.getTime() + 60_001);
    expect(
      await methods.acquireDigestLock({
        key: 'digest',
        owner: 'owner-2',
        ttlMs: 60_000,
        now: afterExpiry,
      }),
    ).toBe(true);
    expect(await methods.releaseDigestLock({ key: 'digest', owner: 'owner-1' })).toBe(false);
  });

  it('rejects invalid lock inputs', async () => {
    expect(
      await methods.acquireDigestLock({ key: '', owner: 'owner-1', ttlMs: 60_000, now: T0 }),
    ).toBe(false);
    expect(
      await methods.acquireDigestLock({ key: 'digest', owner: 'owner-1', ttlMs: 0, now: T0 }),
    ).toBe(false);
    expect(await methods.releaseDigestLock({ key: 'digest', owner: '' })).toBe(false);
  });
});
