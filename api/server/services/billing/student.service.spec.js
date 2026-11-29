/**
 * Student verification service: submit -> OTP -> auto-approve, plus the caps,
 * duplicate-hash guard, revoke, image retention and the expiry job.
 *
 * Uses a tiny in-memory collection so the real query shapes are exercised.
 */
jest.mock('~/server/utils/sendEmail', () => jest.fn().mockResolvedValue(undefined));

const crypto = require('crypto');
const mongoose = require('mongoose');
const sendEmail = require('~/server/utils/sendEmail');
const student = require('./student');
const { cancelLapsedStudentPlans, remindExpiringStudents } = require('./jobs');

const USER_ID = '64b7f0a1c2d3e4f5a6b7c8d9';
const OTHER_ID = '64b7f0a1c2d3e4f5a6b7c8da';

function matchValue(doc, key, cond) {
  const value = doc[key];
  if (cond && typeof cond === 'object' && !(cond instanceof mongoose.Types.ObjectId)) {
    if ('$ne' in cond) return String(value) !== String(cond.$ne);
    if ('$lt' in cond) return value != null && new Date(value) < new Date(cond.$lt);
    if ('$gt' in cond) return value != null && new Date(value) > new Date(cond.$gt);
    if ('$exists' in cond) return (value !== undefined) === cond.$exists;
    if ('$type' in cond) return cond.$type === 'string' ? typeof value === 'string' : true;
  }
  if (cond instanceof mongoose.Types.ObjectId) return String(value) === String(cond);
  return String(value) === String(cond);
}

function matches(doc, filter) {
  return Object.entries(filter).every(([key, cond]) => matchValue(doc, key, cond));
}

function applyUpdate(doc, update) {
  for (const [key, value] of Object.entries(update.$set || {})) doc[key] = value;
  for (const key of Object.keys(update.$unset || {})) delete doc[key];
  for (const [key, value] of Object.entries(update.$inc || {})) doc[key] = (doc[key] || 0) + value;
}

function fakeDb() {
  const store = new Map();
  const col = (name) => {
    if (!store.has(name)) store.set(name, []);
    const docs = store.get(name);
    return {
      findOne: async (filter = {}) => docs.find((d) => matches(d, filter)) ?? null,
      insertOne: async (doc) => {
        const _id = doc._id ?? new mongoose.Types.ObjectId();
        docs.push({ ...doc, _id });
        return { insertedId: _id };
      },
      updateOne: async (filter, update) => {
        const doc = docs.find((d) => matches(d, filter));
        if (!doc) return { modifiedCount: 0 };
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
      countDocuments: async (filter = {}) => docs.filter((d) => matches(d, filter)).length,
      find: (filter = {}, options = {}) => {
        const project = (doc) => {
          if (options.projection && options.projection.image === 0) {
            const { image: _image, ...rest } = doc;
            return rest;
          }
          return doc;
        };
        const rows = () => docs.filter((d) => matches(d, filter)).map(project);
        return {
          sort: () => ({ limit: () => ({ toArray: async () => rows() }) }),
          toArray: async () => rows(),
        };
      },
    };
  };
  return { col, store };
}

const jpeg = () => Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);

let db;

beforeEach(() => {
  db = fakeDb();
  Object.defineProperty(mongoose.connection, 'db', {
    value: { collection: db.col },
    configurable: true,
  });
  jest.spyOn(crypto, 'randomInt').mockReturnValue(123456);
  sendEmail.mockClear();
});

afterEach(() => {
  jest.restoreAllMocks();
});

async function seedUser(id = USER_ID) {
  await db.col('users').insertOne({ _id: new mongoose.Types.ObjectId(id), name: 'Asha' });
}

describe('student verification service', () => {
  it('rejects an invalid email before touching storage', async () => {
    const result = await student.submit({
      userId: USER_ID,
      email: 'not-an-email',
      college: 'IIT',
      file: { buffer: jpeg() },
    });
    expect(result.error).toBe('student_email_domain');
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('accepts a personal email address', async () => {
    await seedUser();
    const result = await student.submit({
      userId: USER_ID,
      email: 'asha@gmail.com',
      college: 'College of Engineering',
      file: { buffer: jpeg() },
    });
    expect(result.id).toBeTruthy();
    expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ email: 'asha@gmail.com' }));
  });

  it('stores a pending submission and emails the code', async () => {
    await seedUser();
    const result = await student.submit({
      userId: USER_ID,
      email: 'Asha@College.AC.IN',
      college: 'College of Engineering',
      file: { buffer: jpeg() },
    });
    expect(result.id).toBeTruthy();
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'asha@college.ac.in', template: 'studentCode.hbs' }),
    );
    const user = await db.col('users').findOne({ _id: new mongoose.Types.ObjectId(USER_ID) });
    expect(user.studentStatus).toBe('pending');
    expect(user.studentEmail).toBe('asha@college.ac.in');
  });

  it('rejects an ID image already approved on another account', async () => {
    await seedUser();
    await db.col('student_verifications').insertOne({
      userId: OTHER_ID,
      hash: crypto.createHash('sha256').update(jpeg()).digest('hex'),
      status: 'approved',
    });
    const result = await student.submit({
      userId: USER_ID,
      email: 'asha@college.ac.in',
      college: 'IIT',
      file: { buffer: jpeg() },
    });
    expect(result.error).toBe('student_id_duplicate');
  });

  it('rejects a college email already linked to another account', async () => {
    await seedUser();
    await db.col('users').insertOne({
      _id: new mongoose.Types.ObjectId(OTHER_ID),
      studentEmail: 'asha@college.ac.in',
    });
    const result = await student.submit({
      userId: USER_ID,
      email: 'asha@college.ac.in',
      college: 'IIT',
      file: { buffer: jpeg() },
    });
    expect(result.error).toBe('student_email_in_use');
  });

  it('caps submissions at three per 30 days', async () => {
    await seedUser();
    for (let i = 0; i < 3; i += 1) {
      await db.col('student_verifications').insertOne({
        userId: USER_ID,
        createdAt: new Date(),
        status: 'rejected',
        hash: `h${i}`,
      });
    }
    const result = await student.submit({
      userId: USER_ID,
      email: 'asha@college.ac.in',
      college: 'IIT',
      file: { buffer: jpeg() },
    });
    expect(result.error).toBe('student_submission_limit');
  });

  it('rejects the wrong code and counts the attempt', async () => {
    await seedUser();
    await student.submit({
      userId: USER_ID,
      email: 'asha@college.ac.in',
      college: 'IIT',
      file: { buffer: jpeg() },
    });
    const result = await student.verify({ userId: USER_ID, code: '000000' });
    expect(result.error).toBe('student_code_invalid');
    const doc = await db.col('student_verifications').findOne({ userId: USER_ID });
    expect(doc.otpAttempts).toBe(1);
  });

  it('approves immediately on the right code for twelve months', async () => {
    await seedUser();
    await student.submit({
      userId: USER_ID,
      email: 'asha@college.ac.in',
      college: 'IIT',
      file: { buffer: jpeg() },
    });
    const result = await student.verify({ userId: USER_ID, code: '123456' });
    expect(result.verified).toBe(true);
    const user = await db.col('users').findOne({ _id: new mongoose.Types.ObjectId(USER_ID) });
    expect(user.studentStatus).toBe('verified');
    const days = (new Date(user.studentVerifiedUntil) - Date.now()) / (24 * 60 * 60 * 1000);
    expect(Math.round(days)).toBe(360);

    const status = await student.status(USER_ID);
    expect(status.status).toBe('verified');
    expect(status.college).toBe('IIT');
  });

  it('reports an expired verification once the window passes', async () => {
    await db.col('users').insertOne({
      _id: new mongoose.Types.ObjectId(USER_ID),
      studentStatus: 'verified',
      studentVerifiedUntil: new Date(Date.now() - 1000),
    });
    const status = await student.status(USER_ID);
    expect(status.status).toBe('expired');
    expect(status.verifiedUntil).toBeNull();
  });

  it('revokes a verification', async () => {
    await seedUser();
    await student.submit({
      userId: USER_ID,
      email: 'asha@college.ac.in',
      college: 'IIT',
      file: { buffer: jpeg() },
    });
    await student.verify({ userId: USER_ID, code: '123456' });
    await student.revoke(USER_ID, 'fraud');
    const status = await student.status(USER_ID);
    expect(status.status).toBe('rejected');
  });

  it('lists submissions without image bytes and serves one image', async () => {
    await seedUser();
    const { id } = await student.submit({
      userId: USER_ID,
      email: 'asha@college.ac.in',
      college: 'IIT',
      file: { buffer: jpeg() },
    });
    const rows = await student.list({ limit: 10 });
    expect(rows).toHaveLength(1);
    expect(rows[0].image).toBeUndefined();
    const file = await student.image(id);
    expect(file.mime).toBe('image/jpeg');
    expect(file.buffer.length).toBe(jpeg().length);
  });

  it('deletes ID images 30 days after the decision but keeps the hash', async () => {
    await db.col('student_verifications').insertOne({
      userId: USER_ID,
      hash: 'keep-me',
      status: 'approved',
      image: jpeg(),
      decidedAt: new Date(Date.now() - 31 * 24 * 60 * 60 * 1000),
    });
    const removed = await student.cleanupImages();
    expect(removed).toBe(1);
    const doc = await db.col('student_verifications').findOne({ userId: USER_ID });
    expect(doc.image).toBeUndefined();
    expect(doc.hash).toBe('keep-me');
  });

  it('cancels a lapsed student plan at the next billing date', async () => {
    process.env.DODO_API_KEY = 'test-key';
    await db.col('users').insertOne({
      _id: new mongoose.Types.ObjectId(USER_ID),
      studentStatus: 'verified',
      studentVerifiedUntil: new Date(Date.now() - 1000),
      dodoSubscriptionId: 'sub_123',
    });
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({ ok: true, status: 200 });
    const cancelled = await cancelLapsedStudentPlans();
    expect(cancelled).toBe(1);
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/subscriptions/sub_123'),
      expect.objectContaining({ method: 'PATCH' }),
    );
    const user = await db.col('users').findOne({ _id: new mongoose.Types.ObjectId(USER_ID) });
    expect(user.studentStatus).toBe('expired');
    expect(user.dodoSubscriptionId).toBeUndefined();
    delete process.env.DODO_API_KEY;
  });

  it('leaves verified students with time left alone', async () => {
    process.env.DODO_API_KEY = 'test-key';
    await db.col('users').insertOne({
      _id: new mongoose.Types.ObjectId(USER_ID),
      studentStatus: 'verified',
      studentVerifiedUntil: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      dodoSubscriptionId: 'sub_123',
    });
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({ ok: true, status: 200 });
    const cancelled = await cancelLapsedStudentPlans();
    expect(cancelled).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
    delete process.env.DODO_API_KEY;
  });

  it('sends one expiry reminder in the last two weeks', async () => {
    await db.col('users').insertOne({
      _id: new mongoose.Types.ObjectId(USER_ID),
      studentStatus: 'verified',
      studentVerifiedUntil: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000),
      studentEmail: 'asha@college.ac.in',
    });
    await expect(remindExpiringStudents()).resolves.toBe(1);
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'asha@college.ac.in', template: 'studentExpiring.hbs' }),
    );
    // The reminder flag makes the job idempotent.
    await expect(remindExpiringStudents()).resolves.toBe(0);
  });
});
