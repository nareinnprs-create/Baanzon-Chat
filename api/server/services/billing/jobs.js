/**
 * Daily billing housekeeping: expire lapsed student plans at the end of their
 * billing period and delete student-ID images after the retention window.
 *
 * Both jobs are idempotent and run on the app's own interval so no external
 * scheduler is required. `.unref()` keeps them from holding the process open.
 */
const mongoose = require('mongoose');
const { logger } = require('@librechat/data-schemas');
const student = require('./student');

const DODO_BASE = process.env.DODO_BASE_URL || 'https://live.dodopayments.com';
const EXPIRE_INTERVAL_MS = 6 * 60 * 60 * 1000;
const CLEANUP_INTERVAL_MS = 24 * 60 * 60 * 1000;
const ASSIGNMENT_REFRESH_MS = 60 * 1000;

function users() {
  return mongoose.connection.db.collection('users');
}

/**
 * A student plan whose verification lapsed is cancelled at the next billing
 * date, so the customer is never charged the student price past eligibility
 * and never sees a surprise full-price charge.
 */
async function cancelLapsedStudentPlans() {
  const key = process.env.DODO_API_KEY;
  if (!key) return 0;
  const due = await users()
    .find(
      {
        studentStatus: 'verified',
        studentVerifiedUntil: { $lt: new Date() },
        dodoSubscriptionId: { $type: 'string' },
      },
      { projection: { dodoSubscriptionId: 1 } },
    )
    .toArray();

  let cancelled = 0;
  for (const user of due) {
    try {
      const res = await fetch(`${DODO_BASE}/subscriptions/${user.dodoSubscriptionId}`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cancel_at_next_billing_date: true,
          cancel_reason: 'cancelled_by_merchant',
          cancellation_comment: 'student verification expired',
        }),
      });
      if (!res.ok) {
        throw new Error(`dodo ${res.status}`);
      }
      await users().updateOne(
        { _id: user._id },
        { $set: { studentStatus: 'expired' }, $unset: { dodoSubscriptionId: '' } },
      );
      cancelled += 1;
    } catch (err) {
      logger.warn('[billing] student cancellation failed', { error: err.message });
    }
  }
  return cancelled;
}

/**
 * Remind verified students two weeks before the 12-month window closes, once.
 */
async function remindExpiringStudents() {
  const now = new Date();
  const soon = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000);
  const due = await users()
    .find(
      {
        studentStatus: 'verified',
        studentVerifiedUntil: { $gt: now, $lt: soon },
        studentReminderAt: { $exists: false },
      },
      { projection: { studentEmail: 1, studentVerifiedUntil: 1 } },
    )
    .toArray();
  for (const user of due) {
    await student.sendExpiryReminder(user);
    await users().updateOne({ _id: user._id }, { $set: { studentReminderAt: now } });
  }
  return due.length;
}

let started = false;

function startBillingJobs() {
  if (started) return;
  started = true;

  const expire = async () => {
    try {
      const reminded = await remindExpiringStudents();
      if (reminded > 0) logger.info(`[billing] sent ${reminded} student expiry reminder(s)`);
      const count = await cancelLapsedStudentPlans();
      if (count > 0) logger.info(`[billing] cancelled ${count} lapsed student plan(s)`);
    } catch (err) {
      logger.warn('[billing] student expiry job failed', { error: err.message });
    }
  };

  const cleanup = async () => {
    try {
      const removed = await student.cleanupImages();
      if (removed > 0) logger.info(`[billing] deleted ${removed} expired student ID image(s)`);
    } catch (err) {
      logger.warn('[billing] student image cleanup failed', { error: err.message });
    }
  };

  const expireTimer = setInterval(expire, EXPIRE_INTERVAL_MS);
  const cleanupTimer = setInterval(cleanup, CLEANUP_INTERVAL_MS);
  /** Other slots write assignments; converge this process within a minute. */
  const assignmentTimer = setInterval(() => {
    void require('./modelRouter').loadModelAssignments();
  }, ASSIGNMENT_REFRESH_MS);
  expireTimer.unref();
  cleanupTimer.unref();
  assignmentTimer.unref();
  void require('./modelRouter').loadModelAssignments();
}

module.exports = { startBillingJobs, cancelLapsedStudentPlans, remindExpiringStudents };
