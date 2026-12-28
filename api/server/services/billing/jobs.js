/**
 * Daily billing housekeeping: expire lapsed student plans at the end of their
 * billing period and delete student-ID images after the retention window.
 *
 * Both jobs are idempotent and run on the app's own interval so no external
 * scheduler is required. `.unref()` keeps them from holding the process open.
 */
const mongoose = require('mongoose');
const { logger } = require('@librechat/data-schemas');
const { startLeaderTimer } = require('~/server/services/leader');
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
let timers = [];

function startBillingJobs({ isLeader, runOnStart = false } = {}) {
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

  /** Housekeeping jobs are leader-guarded so replicas never double-cancel/remind. */
  timers = [
    startLeaderTimer({
      name: 'billing-student-expiry',
      intervalMs: EXPIRE_INTERVAL_MS,
      run: expire,
      isLeader,
      runOnStart,
    }),
    startLeaderTimer({
      name: 'billing-student-image-cleanup',
      intervalMs: CLEANUP_INTERVAL_MS,
      run: cleanup,
      isLeader,
      runOnStart,
    }),
  ];
  /** Other slots write assignments; converge this process within a minute. */
  const assignmentTimer = setInterval(() => {
    void require('./modelRouter').loadModelAssignments();
  }, ASSIGNMENT_REFRESH_MS);
  assignmentTimer.unref();
  void require('./modelRouter').loadModelAssignments();
}

function stopBillingJobs() {
  for (const timer of timers) {
    timer.stop();
  }
  timers = [];
  started = false;
}

module.exports = {
  startBillingJobs,
  stopBillingJobs,
  cancelLapsedStudentPlans,
  remindExpiringStudents,
};
