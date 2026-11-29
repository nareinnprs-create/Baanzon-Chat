/**
 * Student verification: college email OTP + student-ID upload, approved
 * immediately when the code is confirmed.
 *
 * The ID image lives in its own collection so user documents stay small, is
 * readable only by an admin route, and is deleted 30 days after the decision
 * (the SHA-256 hash stays for duplicate detection). Verification is valid for
 * 12 months; the caller can re-verify with a fresh upload.
 */
const crypto = require('crypto');
const mongoose = require('mongoose');
const { logger } = require('@librechat/data-schemas');
const sendEmail = require('~/server/utils/sendEmail');

const MAX_BYTES = 5 * 1024 * 1024;
const CODE_TTL_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const RESEND_WINDOW_MS = 60 * 60 * 1000;
const MAX_RESENDS = 3;
const MAX_SUBMISSIONS_30D = 3;
const VALID_MONTHS = 12;
const IMAGE_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

const BASE_DOMAINS = ['ac.in', 'edu.in', 'edu'];

function extraDomains() {
  return String(process.env.STUDENT_EMAIL_DOMAINS || '')
    .split(',')
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean);
}

function verifications() {
  return mongoose.connection.db.collection('student_verifications');
}

function users() {
  return mongoose.connection.db.collection('users');
}

function oid(userId) {
  return new mongoose.Types.ObjectId(String(userId));
}

function normalizeEmail(value) {
  return String(value || '')
    .trim()
    .toLowerCase();
}

/** A college address: an allowlisted suffix, or any address on an allowlisted domain. */
function isAcademicEmail(email) {
  const at = email.lastIndexOf('@');
  if (at < 1 || at === email.length - 1) return false;
  const domain = email.slice(at + 1);
  return [...BASE_DOMAINS, ...extraDomains()].some(
    (suffix) => domain === suffix || domain.endsWith(`.${suffix}`),
  );
}

/** Sniff the magic bytes; never trust the client's content type. */
function detectMime(buffer) {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buffer.length >= 8 &&
    buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return 'image/png';
  }
  if (buffer.length >= 4 && buffer.toString('ascii', 0, 4) === '%PDF') {
    return 'application/pdf';
  }
  return null;
}

function hashCode(userId, code) {
  return crypto.createHash('sha256').update(`${userId}:${code}`).digest('hex');
}

function newCode() {
  return String(crypto.randomInt(100000, 1000000));
}

async function sendCode({ email, name, code }) {
  await sendEmail({
    email,
    subject: 'Your Baanzon student verification code',
    template: 'studentCode.hbs',
    payload: { name: name || 'Student', code, minutes: Math.round(CODE_TTL_MS / 60000) },
    throwError: false,
  });
}

/** Decision and reminder mail. Failures are logged, never surfaced to the flow. */
async function notify({ userId, email, subject, template, payload }) {
  if (!email) return;
  try {
    const user = await users().findOne({ _id: oid(userId) }, { projection: { name: 1 } });
    await sendEmail({
      email,
      subject,
      template,
      payload: { name: user?.name || 'Student', ...payload },
      throwError: false,
    });
  } catch (err) {
    logger.warn('[student] notification failed', { template, error: err.message });
  }
}

async function sendExpiryReminder(user) {
  const until = new Date(user.studentVerifiedUntil);
  const days = Math.max(1, Math.ceil((until - Date.now()) / (24 * 60 * 60 * 1000)));
  await notify({
    userId: String(user._id),
    email: user.studentEmail,
    subject: 'Your Baanzon student discount expires soon',
    template: 'studentExpiring.hbs',
    payload: { days, until: until.toISOString().slice(0, 10) },
  });
}

async function submit({ userId, email, college, file }) {
  const normalized = normalizeEmail(email);
  if (!isAcademicEmail(normalized)) {
    return { error: 'student_email_domain' };
  }
  const collegeName = String(college || '').trim();
  if (collegeName.length < 2 || collegeName.length > 120) {
    return { error: 'student_college_invalid' };
  }
  if (!file || !file.buffer || file.buffer.length === 0) {
    return { error: 'student_id_required' };
  }
  if (file.buffer.length > MAX_BYTES) {
    return { error: 'student_id_too_large' };
  }
  const mime = detectMime(file.buffer);
  if (!mime) {
    return { error: 'student_id_type' };
  }

  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const recent = await verifications().countDocuments({
    userId: String(userId),
    createdAt: { $gt: since },
  });
  if (recent >= MAX_SUBMISSIONS_30D) {
    return { error: 'student_submission_limit' };
  }

  const taken = await users().findOne(
    { studentEmail: normalized, _id: { $ne: oid(userId) } },
    { projection: { _id: 1 } },
  );
  if (taken) {
    return { error: 'student_email_in_use' };
  }

  const hash = crypto.createHash('sha256').update(file.buffer).digest('hex');
  const duplicate = await verifications().findOne({
    hash,
    userId: { $ne: String(userId) },
    status: 'approved',
  });
  if (duplicate) {
    return { error: 'student_id_duplicate' };
  }

  const code = newCode();
  const now = new Date();
  const doc = {
    userId: String(userId),
    email: normalized,
    college: collegeName,
    hash,
    mime,
    image: file.buffer,
    status: 'pending',
    createdAt: now,
    otpHash: hashCode(userId, code),
    otpExpiresAt: new Date(now.getTime() + CODE_TTL_MS),
    otpAttempts: 0,
    otpSentAt: now,
    otpWindowStart: now,
    otpWindowCount: 1,
  };
  const inserted = await verifications().insertOne(doc);
  await users().updateOne(
    { _id: oid(userId) },
    { $set: { studentStatus: 'pending', studentEmail: normalized, studentCollege: collegeName } },
  );

  const user = await users().findOne({ _id: oid(userId) }, { projection: { name: 1 } });
  try {
    await sendCode({ email: normalized, name: user?.name, code });
  } catch (err) {
    logger.warn('[student] code email failed', { error: err.message });
  }
  return { id: String(inserted.insertedId) };
}

async function latestPending(userId) {
  return verifications().findOne(
    { userId: String(userId), status: 'pending' },
    { sort: { createdAt: -1 } },
  );
}

async function resend({ userId }) {
  const doc = await latestPending(userId);
  if (!doc) return { error: 'student_no_pending' };
  const now = new Date();
  const windowStart = doc.otpWindowStart ? new Date(doc.otpWindowStart) : now;
  const inWindow = now.getTime() - windowStart.getTime() < RESEND_WINDOW_MS;
  const count = inWindow ? doc.otpWindowCount || 0 : 0;
  if (count >= MAX_RESENDS) {
    return { error: 'student_resend_limit' };
  }
  const code = newCode();
  await verifications().updateOne(
    { _id: doc._id },
    {
      $set: {
        otpHash: hashCode(userId, code),
        otpExpiresAt: new Date(now.getTime() + CODE_TTL_MS),
        otpAttempts: 0,
        otpSentAt: now,
        otpWindowStart: inWindow ? windowStart : now,
        otpWindowCount: count + 1,
      },
    },
  );
  const user = await users().findOne({ _id: oid(userId) }, { projection: { name: 1 } });
  try {
    await sendCode({ email: doc.email, name: user?.name, code });
  } catch (err) {
    logger.warn('[student] resend failed', { error: err.message });
  }
  return { sent: true };
}

async function verify({ userId, code }) {
  const doc = await latestPending(userId);
  if (!doc) return { error: 'student_no_pending' };
  const now = new Date();
  if (!doc.otpExpiresAt || new Date(doc.otpExpiresAt) < now) {
    return { error: 'student_code_expired' };
  }
  if ((doc.otpAttempts || 0) >= MAX_ATTEMPTS) {
    return { error: 'student_code_attempts' };
  }
  const expected = doc.otpHash;
  const given = hashCode(userId, String(code || '').trim());
  const ok =
    typeof expected === 'string' &&
    expected.length === given.length &&
    crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(given));
  if (!ok) {
    await verifications().updateOne({ _id: doc._id }, { $inc: { otpAttempts: 1 } });
    return { error: 'student_code_invalid' };
  }

  const until = new Date(now.getTime() + VALID_MONTHS * 30 * 24 * 60 * 60 * 1000);
  await verifications().updateOne(
    { _id: doc._id },
    {
      $set: { status: 'approved', decidedAt: now },
      $unset: { otpHash: '', otpExpiresAt: '', otpAttempts: '' },
    },
  );
  await users().updateOne(
    { _id: oid(userId) },
    {
      $set: {
        studentStatus: 'verified',
        studentEmail: doc.email,
        studentCollege: doc.college,
        studentVerifiedUntil: until,
        studentVerifiedAt: now,
      },
    },
  );
  await notify({
    userId,
    email: doc.email,
    subject: 'Your Baanzon student status is verified',
    template: 'studentApproved.hbs',
    payload: { until: until.toISOString().slice(0, 10) },
  });
  return { verified: true, until, college: doc.college, email: doc.email };
}

async function status(userId) {
  const user = await users().findOne(
    { _id: oid(userId) },
    {
      projection: {
        studentStatus: 1,
        studentEmail: 1,
        studentCollege: 1,
        studentVerifiedUntil: 1,
      },
    },
  );
  const active =
    user?.studentStatus === 'verified' &&
    !!user?.studentVerifiedUntil &&
    new Date(user.studentVerifiedUntil) > new Date();
  const lapsed = user?.studentStatus === 'verified' && !active;
  let status = user?.studentStatus || 'none';
  if (active) {
    status = 'verified';
  } else if (lapsed) {
    status = 'expired';
  }
  return {
    status,
    email: user?.studentEmail || null,
    college: user?.studentCollege || null,
    verifiedUntil: active ? user.studentVerifiedUntil : null,
  };
}

async function revoke(userId, note) {
  const now = new Date();
  await verifications().updateOne(
    { userId: String(userId), status: 'approved' },
    { $set: { status: 'revoked', decidedAt: now, note: String(note || '').slice(0, 200) } },
  );
  await users().updateOne(
    { _id: oid(userId) },
    { $set: { studentStatus: 'rejected', studentVerifiedUntil: null } },
  );
  const user = await users().findOne({ _id: oid(userId) }, { projection: { studentEmail: 1 } });
  await notify({
    userId,
    email: user?.studentEmail,
    subject: 'Your Baanzon student verification was revoked',
    template: 'studentRevoked.hbs',
    payload: { note: String(note || 'policy check').slice(0, 200) },
  });
}

/** Admin view: one row per submission, newest first, without the image bytes. */
async function list({ status, limit = 50, offset = 0 } = {}) {
  const filter = status ? { status: String(status) } : {};
  let cursor = verifications()
    .find(filter, { projection: { image: 0 } })
    .sort({ createdAt: -1 });
  if (offset > 0) {
    cursor = cursor.skip(offset);
  }
  return cursor.limit(Math.min(Math.max(limit, 1), 200)).toArray();
}

async function image(id) {
  const doc = await verifications().findOne(
    { _id: new mongoose.Types.ObjectId(String(id)) },
    { projection: { image: 1, mime: 1 } },
  );
  if (!doc?.image) return null;
  /** BSON returns Binary (`.buffer`); the in-memory/test path returns a Buffer. */
  const buffer = Buffer.isBuffer(doc.image) ? doc.image : doc.image.buffer;
  return buffer ? { buffer, mime: doc.mime } : null;
}

/** Delete ID images 30 days after the decision; hashes stay for dedupe. */
async function cleanupImages() {
  const cutoff = new Date(Date.now() - IMAGE_RETENTION_MS);
  const res = await verifications().updateMany(
    { decidedAt: { $lt: cutoff }, image: { $exists: true } },
    { $unset: { image: '' } },
  );
  return res.modifiedCount || 0;
}

module.exports = {
  submit,
  resend,
  verify,
  status,
  revoke,
  list,
  image,
  cleanupImages,
  sendExpiryReminder,
  isAcademicEmail,
  detectMime,
  MAX_BYTES,
};
