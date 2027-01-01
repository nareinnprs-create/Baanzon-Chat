/**
 * Daily billing housekeeping: expire lapsed student plans at the end of their
 * billing period and delete student-ID images after the retention window.
 *
 * Both jobs are idempotent and run on the app's own interval so no external
 * scheduler is required. `.unref()` keeps them from holding the process open.
 */
const mongoose = require('mongoose');
const { logger, buildIndexWithRetry } = require('@librechat/data-schemas');
const { startLeaderTimer } = require('~/server/services/leader');
const student = require('./student');
const { startAccountingSyncWorker } = require('./accountingSyncWorker');

const DODO_BASE = process.env.DODO_BASE_URL || 'https://live.dodopayments.com';
const EXPIRE_INTERVAL_MS = 6 * 60 * 60 * 1000;
const CLEANUP_INTERVAL_MS = 24 * 60 * 60 * 1000;
const ASSIGNMENT_REFRESH_MS = 60 * 1000;
const INDIA_RENEWAL_INTERVAL_MS =
  parseInt(process.env.INDIA_RENEWAL_INTERVAL_MS, 10) || 15 * 60 * 1000;
const INDIA_PLAN_SUBSCRIPTION_KIND = 'india_credit_subscription';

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

/** Applies scheduled downgrades whose period has ended. */
async function processPendingPlanChanges(options = {}) {
  const now = options.now || new Date();
  const apply =
    options.apply ||
    (async (userId, opts) => {
      const usage = require('./usage');
      return usage.applyPendingPlanChange(userId, opts);
    });
  const listUsers =
    options.listUsers ||
    (async () => {
      if (!mongoose.connection?.db) return [];
      const docs = await users()
        .find(
          {
            pendingPlanChange: { $exists: true, $ne: null },
            $or: [
              { 'pendingPlanChange.effectiveAt': { $lte: now } },
              {
                'pendingPlanChange.effectiveAt': null,
                subscriptionCurrentPeriodEnd: { $lte: now },
              },
            ],
          },
          { projection: { _id: 1 } },
        )
        .limit(1000)
        .toArray();
      return docs.map((doc) => String(doc._id));
    });
  const userIds = await listUsers({ now });
  let applied = 0;
  for (const userId of userIds) {
    try {
      const result = await apply(userId, { now });
      if (result) applied += 1;
    } catch (err) {
      logger.warn('[billing] pending plan change failed', { userId, error: err.message });
    }
  }
  return { checked: userIds.length, applied };
}

async function notifyIndiaRenewalFailure(notify, userId, failed) {
  if (!notify) return;
  const subscription = failed.subscription || {};
  const suspended = failed.suspended === true;
  const title = suspended
    ? `Your ${subscription.planName || 'Baanzon'} plan was suspended`
    : `Payment failed for your ${subscription.planName || 'Baanzon'} plan`;
  const body = suspended
    ? 'Renewal failed after repeated attempts. Your plan is suspended until you renew.'
    : `Renewal attempt ${failed.attempts || 1} failed. We will retry automatically.`;
  try {
    await notify({
      userId,
      type: 'system',
      title,
      body,
      link: '/pricing',
      data: {
        kind: suspended ? 'india_renewal_suspended' : 'india_renewal_dunning',
        subscriptionId: subscription.id || null,
        planId: subscription.planId || null,
        attempts: failed.attempts || 0,
        reason: failed.reason || null,
      },
    });
  } catch (err) {
    logger.warn('[billing] india renewal notification failed', { error: err.message });
  }
}

/**
 * Scans all users' due India recurring subscriptions and runs the renewal
 * lifecycle per user. Successful renewals grant credits + a GST invoice;
 * failures move to dunning/suspended and emit an in-app notification.
 */
async function processIndiaRenewals(options = {}) {
  const now = options.now || new Date();
  const nowIso = now.toISOString();
  const deps = options.deps || {};
  const defaultListDueUsers = async () => {
    if (!mongoose.connection?.db) return [];
    const col = mongoose.connection.db.collection('indiarecords');
    const docs = await col
      .find(
        {
          kind: INDIA_PLAN_SUBSCRIPTION_KIND,
          'data.status': { $in: ['active', 'dunning'] },
          'data.nextRenewalAt': { $lte: nowIso },
        },
        { projection: { user: 1 } },
      )
      .limit(5000)
      .toArray();
    return [...new Set(docs.map((doc) => String(doc.user)).filter(Boolean))];
  };
  const listDueUsers = deps.listDueUsers || defaultListDueUsers;
  const runRenewals =
    deps.runRenewals ||
    (async (params) => {
      const { runIndiaPlanRenewals } = require('@librechat/api');
      return runIndiaPlanRenewals(params);
    });
  const notify =
    deps.notify ||
    (async (notification) => {
      const db = require('~/models');
      if (typeof db.createNotification === 'function') {
        await db.createNotification(notification);
      }
    });

  const userIds = await listDueUsers({ now });
  const summary = { users: userIds.length, processed: 0, renewed: 0, failed: 0, notified: 0 };
  for (const userId of userIds) {
    try {
      const result = await runRenewals({
        db: options.db,
        userId,
        now,
        maxAttempts: options.maxAttempts,
      });
      summary.processed += result?.processed || 0;
      summary.renewed += result?.renewedCount || 0;
      summary.failed += result?.failedCount || 0;
      for (const failure of result?.failed || []) {
        await notifyIndiaRenewalFailure(notify, userId, failure);
        summary.notified += 1;
      }
    } catch (err) {
      logger.warn('[billing] india renewal run failed', { userId, error: err.message });
    }
  }
  return summary;
}

let indexesEnsured = false;
async function ensureBillingIndexes() {
  if (indexesEnsured || !mongoose.connection?.db) return;
  indexesEnsured = true;
  const db = mongoose.connection.db;
  await Promise.allSettled([
    buildIndexWithRetry(
      () =>
        db
          .collection('indiarecords')
          .createIndex(
            { kind: 1, 'data.status': 1, 'data.nextRenewalAt': 1 },
            { name: 'india_subscription_renewal_scan' },
          ),
      'india_subscription_renewal_scan',
    ),
    buildIndexWithRetry(
      () =>
        db
          .collection('billingpayments')
          .createIndex({ userId: 1, createdAt: -1 }, { name: 'billing_payment_user_created' }),
      'billing_payment_user_created',
    ),
  ]);
}

let started = false;
let timers = [];
let assignmentTimer = null;

function startBillingJobs({ isLeader, runOnStart = false } = {}) {
  if (started) return;
  started = true;
  void ensureBillingIndexes().catch((err) => {
    logger.warn('[billing] index ensure failed', { error: err.message });
  });

  const expire = async () => {
    try {
      const reminded = await remindExpiringStudents();
      if (reminded > 0) logger.info(`[billing] sent ${reminded} student expiry reminder(s)`);
      const count = await cancelLapsedStudentPlans();
      if (count > 0) logger.info(`[billing] cancelled ${count} lapsed student plan(s)`);
      const pending = await processPendingPlanChanges();
      if (pending.applied > 0) {
        logger.info(`[billing] applied ${pending.applied} scheduled plan change(s)`);
      }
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

  const indiaRenewals = async () => {
    try {
      const summary = await processIndiaRenewals();
      if (summary.renewed > 0 || summary.failed > 0) {
        logger.info(
          `[billing] india renewals: ${summary.renewed} renewed, ${summary.failed} failed across ${summary.users} user(s)`,
        );
      }
    } catch (err) {
      logger.warn('[billing] india renewal job failed', { error: err.message });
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
    startLeaderTimer({
      name: 'billing-india-renewals',
      intervalMs: INDIA_RENEWAL_INTERVAL_MS,
      run: indiaRenewals,
      isLeader,
      runOnStart,
    }),
  ];
  const accountingTimer = startAccountingSyncWorker({ isLeader, runOnStart });
  if (accountingTimer) {
    timers.push(accountingTimer);
  }
  /** Other slots write assignments; converge this process within a minute. */
  const modelRouter = require('./modelRouter');
  assignmentTimer = setInterval(() => {
    void modelRouter.loadModelAssignments?.();
  }, ASSIGNMENT_REFRESH_MS);
  assignmentTimer.unref();
  void modelRouter.loadModelAssignments();
}

function stopBillingJobs() {
  for (const timer of timers) {
    timer.stop();
  }
  timers = [];
  if (assignmentTimer != null) {
    clearInterval(assignmentTimer);
    assignmentTimer = null;
  }
  started = false;
}

module.exports = {
  startBillingJobs,
  stopBillingJobs,
  cancelLapsedStudentPlans,
  remindExpiringStudents,
  processIndiaRenewals,
  processPendingPlanChanges,
  ensureBillingIndexes,
};
