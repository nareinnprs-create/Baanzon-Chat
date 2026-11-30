/**
 * Lucky draw service: enrollment, entry email, status, draw and winner notice.
 * A tiny in-memory collection exercises the real query shapes.
 */
jest.mock('~/server/utils', () => ({ sendEmail: jest.fn().mockResolvedValue(undefined) }));
jest.mock('@librechat/api', () => {
  const actual = jest.requireActual('@librechat/api');
  return { ...actual, campaignPhase: jest.fn(actual.campaignPhase) };
});

const mongoose = require('mongoose');
const { sendEmail } = require('~/server/utils');
const { campaignPhase } = require('@librechat/api');
const service = require('./luckyDraw');

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function matchValue(doc, key, cond) {
  const value = doc[key];
  if (cond && typeof cond === 'object' && !(cond instanceof mongoose.Types.ObjectId)) {
    if ('$in' in cond) return cond.$in.some((item) => String(item) === String(value));
    if ('$exists' in cond) return (value !== undefined) === cond.$exists;
    if ('$ne' in cond) return String(value) !== String(cond.$ne);
  }
  if (cond instanceof mongoose.Types.ObjectId) return String(value) === String(cond);
  return String(value) === String(cond);
}

const matches = (doc, filter = {}) =>
  Object.entries(filter).every(([key, cond]) => matchValue(doc, key, cond));

function applyUpdate(doc, update = {}) {
  for (const [key, value] of Object.entries(update.$set || {})) doc[key] = value;
  for (const key of Object.keys(update.$unset || {})) delete doc[key];
  for (const [key, value] of Object.entries(update.$inc || {})) doc[key] = (doc[key] || 0) + value;
}

function fakeDb() {
  const store = new Map();
  const col = (name) => {
    if (!store.has(name)) store.set(name, []);
    const docs = store.get(name);
    const cursor = (rows) => {
      let out = rows;
      const api = {
        sort: () => api,
        skip: (count) => {
          out = out.slice(count);
          return api;
        },
        limit: (count) => {
          out = out.slice(0, count);
          return api;
        },
        project: () => api,
        toArray: async () => out,
      };
      return api;
    };
    return {
      findOne: async (filter = {}) => docs.find((doc) => matches(doc, filter)) ?? null,
      insertOne: async (doc) => {
        const _id = doc._id ?? new mongoose.Types.ObjectId();
        docs.push({ ...doc, _id });
        return { insertedId: _id };
      },
      updateOne: async (filter, update, options = {}) => {
        const doc = docs.find((entry) => matches(entry, filter));
        if (!doc) {
          if (options?.upsert) {
            docs.push({ ...filter, ...(update.$setOnInsert || {}), ...(update.$set || {}) });
            return { modifiedCount: 0, upsertedCount: 1 };
          }
          return { modifiedCount: 0 };
        }
        applyUpdate(doc, update);
        return { modifiedCount: 1 };
      },
      updateMany: async (filter, update) => {
        let count = 0;
        for (const doc of docs) {
          if (matches(doc, filter)) {
            applyUpdate(doc, update);
            count += 1;
          }
        }
        return { modifiedCount: count };
      },
      findOneAndUpdate: async (filter, update) => {
        const doc = docs.find((entry) => matches(entry, filter));
        if (!doc) return null;
        applyUpdate(doc, update);
        return { ...doc };
      },
      find: (filter = {}) => cursor(docs.filter((doc) => matches(doc, filter))),
      countDocuments: async (filter = {}) => docs.filter((doc) => matches(doc, filter)).length,
      createIndex: async () => 'ok',
    };
  };
  return { col, store };
}

const USER = {
  _id: new mongoose.Types.ObjectId(),
  email: 'asha@example.com',
  username: 'asha',
  name: 'Asha',
  emailVerified: true,
  phone: '+919876500022',
  createdAt: new Date(),
};

let db;

beforeEach(() => {
  db = fakeDb();
  Object.defineProperty(mongoose.connection, 'db', {
    value: { collection: db.col },
    configurable: true,
  });
  campaignPhase.mockReturnValue('open');
  sendEmail.mockClear();
});

afterEach(() => {
  jest.restoreAllMocks();
});

async function seedUser(overrides = {}) {
  const user = { ...USER, ...overrides };
  await db.col('users').insertOne(user);
  return user;
}

describe('enrollment', () => {
  it('enters an eligible new signup and sends one welcome email', async () => {
    const user = await seedUser();
    const entry = await service.enroll(user, 'signup');
    expect(entry.entryNumber).toMatch(/^BZ-/);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({ email: user.email, template: 'welcomeLuckyDraw.handlebars' }),
    );
    expect(sendEmail.mock.calls[0][0].payload.isExisting).toBe(false);
  });

  it('is idempotent: a second enroll returns the same entry and sends nothing', async () => {
    const user = await seedUser();
    const first = await service.enroll(user, 'signup');
    const second = await service.enroll(user, 'signup');
    await flush();
    expect(second.entryNumber).toBe(first.entryNumber);
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it('sends the existing-user variant on opt-in', async () => {
    const user = await seedUser({ createdAt: new Date('2026-11-01T00:00:00+05:30') });
    await service.enroll(user, 'existing');
    await flush();
    expect(sendEmail.mock.calls[0][0].payload.isExisting).toBe(true);
  });

  it('refuses ineligible, internal and pre-window signups', async () => {
    const unverified = await seedUser({ emailVerified: false });
    expect(await service.enroll(unverified, 'signup')).toBeNull();

    const internal = await seedUser({ email: 'rawsplash27@gmail.com', username: 'ekshaa95-2' });
    expect(await service.enroll(internal, 'signup')).toBeNull();

    const load = await seedUser({ email: 'load1-1793944326@opraiz.com', username: 'load1' });
    expect(await service.enroll(load, 'signup')).toBeNull();

    const old = await seedUser({ createdAt: new Date('2026-11-01T00:00:00+05:30') });
    expect(await service.enroll(old, 'signup')).toBeNull();
  });

  it('does not enroll when the campaign is closed', async () => {
    campaignPhase.mockReturnValue('closed');
    const user = await seedUser();
    expect(await service.enroll(user, 'signup')).toBeNull();
    expect(sendEmail).not.toHaveBeenCalled();
  });
});

describe('status', () => {
  it('reports an entry and its number', async () => {
    const user = await seedUser();
    await service.enroll(user, 'signup');
    const status = await service.status(user);
    expect(status.entered).toBe(true);
    expect(status.entryNumber).toMatch(/^BZ-/);
    expect(status.canEnter).toBe(false);
  });

  it('offers opt-in to an eligible account without an entry', async () => {
    const user = await seedUser({ createdAt: new Date('2026-11-01T00:00:00+05:30') });
    const status = await service.status(user);
    expect(status.entered).toBe(false);
    expect(status.canEnter).toBe(true);
  });
});

describe('draw', () => {
  async function seedPool(count, internalCount = 0) {
    for (let index = 0; index < count; index += 1) {
      const user = await seedUser({
        _id: new mongoose.Types.ObjectId(),
        email: `user${index}@example.com`,
        username: `user${index}`,
      });
      await db.col('lucky_draw_entries').insertOne({
        campaignId: service.LUCKY_DRAW.id,
        userId: String(user._id),
        source: 'signup',
        status: 'entered',
        entryNumber: `BZ-${String(index).padStart(6, '0')}`,
      });
    }
    for (let index = 0; index < internalCount; index += 1) {
      const user = await seedUser({
        _id: new mongoose.Types.ObjectId(),
        email: 'rawsplash27@gmail.com',
        username: 'ekshaa95-2',
      });
      await db.col('lucky_draw_entries').insertOne({
        campaignId: service.LUCKY_DRAW.id,
        userId: String(user._id),
        source: 'signup',
        status: 'entered',
        entryNumber: 'BZ-INTERN',
      });
    }
  }

  it('refuses to run while entries are open', async () => {
    await expect(service.runDraw('tester')).rejects.toThrow(/after the campaign closes/);
  });

  it('picks ten winners and twenty alternates from the eligible pool', async () => {
    campaignPhase.mockReturnValue('closed');
    await seedPool(40, 1);
    const draw = await service.runDraw('tester');
    expect(draw.winners).toHaveLength(10);
    expect(draw.alternates).toHaveLength(20);
    expect(draw.entryCount).toBe(40);
    expect(draw.winners.some((winner) => winner.entryNumber === 'BZ-INTERN')).toBe(false);
    expect(draw.seedHash).toHaveLength(64);
    expect(draw.entrySetHash).toHaveLength(64);
  });

  it('is idempotent and notifies winners once', async () => {
    campaignPhase.mockReturnValue('closed');
    await seedPool(15, 0);
    const first = await service.runDraw('tester');
    const second = await service.runDraw('tester');
    expect(second.winners.map((winner) => winner.entryNumber)).toEqual(
      first.winners.map((winner) => winner.entryNumber),
    );

    sendEmail.mockClear();
    const result = await service.notifyWinners();
    expect(result.sent).toBe(10);
    const again = await service.notifyWinners();
    expect(again.sent).toBe(0);
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({ template: 'luckyDrawWinner.handlebars' }),
    );
  });
});

describe('admin helpers', () => {
  it('exports a CSV and lists entries', async () => {
    const user = await seedUser();
    await service.enroll(user, 'signup');
    const { items, total } = await service.listEntries();
    expect(total).toBe(1);
    expect(items[0].entryNumber).toMatch(/^BZ-/);
    const csv = await service.exportCsv();
    expect(csv.split('\n')[0]).toContain('entryNumber');
    expect(csv).toContain(items[0].entryNumber);
  });

  it('disqualifies an entry with a reason', async () => {
    const user = await seedUser();
    await service.enroll(user, 'signup');
    await service.disqualify(String(user._id), 'duplicate');
    const entry = await db.col('lucky_draw_entries').findOne({ userId: String(user._id) });
    expect(entry.status).toBe('disqualified');
    expect(entry.disqualifiedReason).toBe('duplicate');
  });
});
