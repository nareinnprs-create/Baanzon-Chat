/**
 * Per-user daily allowance enforcement. Never surfaces numbers to users:
 * cap-hit responses say "today's allowance" only. Packs (one-time Dodo
 * purchases) are consumed after the daily allowance. Fails open on internal
 * errors — never blocks chat because the counter tripped on our side.
 */
const mongoose = require('mongoose');
const { enforcer, configForRequest } = require('~/server/services/billing/entitlements');

const TIER_LIMITS = { free: 30, lite: 50, pro: 150, enterprise: 300 };

/** Day boundary for usage caps: midnight IST (the product's home timezone). */
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

function counters() {
  return mongoose.connection.db.collection('usage_counters');
}

function users() {
  return mongoose.connection.db.collection('users');
}

async function getUserSlim(userId) {
  const user = await users().findOne(
    { _id: new mongoose.Types.ObjectId(String(userId)) },
    {
      projection: {
        subscriptionTier: 1,
        subscriptionStatus: 1,
        subscriptionProduct: 1,
        subscriptionCancelAtPeriodEnd: 1,
        subscriptionCurrentPeriodEnd: 1,
        packCredits: 1,
        packExpiresAt: 1,
        studentStatus: 1,
        studentVerifiedUntil: 1,
      },
    },
  );
  const expired = !!user?.packExpiresAt && new Date() > new Date(user.packExpiresAt);
  const studentActive =
    user?.studentStatus === 'verified' &&
    !!user?.studentVerifiedUntil &&
    new Date(user.studentVerifiedUntil) > new Date();
  return {
    tier: (user?.subscriptionTier || 'free').toLowerCase(),
    status: user?.subscriptionStatus || 'active',
    product: user?.subscriptionProduct || null,
    cancelAtPeriodEnd: user?.subscriptionCancelAtPeriodEnd === true,
    currentPeriodEnd: user?.subscriptionCurrentPeriodEnd || null,
    packCredits: expired ? 0 : user?.packCredits || 0,
    student: studentActive,
    studentVerifiedUntil: studentActive ? user.studentVerifiedUntil : null,
  };
}

async function getCounter(userId) {
  const key = `${String(userId)}:${today()}`;
  const c = counters();
  await c.updateOne(
    { key },
    { $setOnInsert: { key, userId: String(userId), date: today(), count: 0, packsUsed: 0 } },
    { upsert: true },
  );
  return c.findOne({ key });
}

/** Express middleware factory for generation routes. */
const enforce = () => async (req, res, next) => {
  try {
    const userId = req.user?.id;
    if (!userId) return next();
    const { tier, status, packCredits } = await getUserSlim(userId);
    /**
     * A cancelled or expired paid plan falls back to the free tier for life;
     * it must never lock the user out of chat.
     */
    const effectiveTier = status === 'canceled' || status === 'expired' ? 'free' : tier;
    const counter = await getCounter(userId);
    const limit = TIER_LIMITS[effectiveTier] ?? TIER_LIMITS.free;
    const packsRemaining = packCredits; // already 0 when expired (getUserSlim)
    const usage = await enforcer.check({
      userId,
      plan: effectiveTier,
      resource: 'agentCompute',
      window: 'day',
      config: configForRequest(req),
      fallbackLimit: limit,
      fallbackUsed: counter?.count || 0,
    });
    const overCap = !usage.allowed;
    if (overCap && packsRemaining <= 0) {
      return res.status(402).json({
        code: 'cap_reached',
        message:
          "You've used today's allowance — it resets tonight. Upgrade or add a pack for more.",
      });
    }
    const inc = { count: 1 };
    if (overCap) {
      inc.packsUsed = 1; // daily analytics only — the pool itself decrements on the user doc
      await users().updateOne(
        { _id: new mongoose.Types.ObjectId(String(userId)) },
        { $inc: { packCredits: -1 } },
      );
    }
    await counters().updateOne(
      { key: `${String(userId)}:${today()}` },
      { $inc: inc },
      { upsert: true },
    );
    await enforcer.record({
      userId,
      resource: 'agentCompute',
      value: 1,
      unit: 'message',
    });
    req.tier = effectiveTier;
    req.fromPack = overCap;
    return next();
  } catch (_err) {
    return next();
  }
};

/** Subscription summary for the caller. Own-usage numbers (remaining today)
 *  are exposed for the near-wall composer counter; never for other users. */
const summary = () => async (userId) => {
  const {
    tier,
    status,
    product,
    cancelAtPeriodEnd,
    currentPeriodEnd,
    packCredits,
    student,
    studentVerifiedUntil,
  } = await getUserSlim(userId);
  const effectiveTier = status === 'canceled' || status === 'expired' ? 'free' : tier;
  const counter = await getCounter(userId);
  const limit = TIER_LIMITS[effectiveTier] ?? TIER_LIMITS.free;
  const used = counter?.count || 0;
  const remainingToday = Math.max(0, limit + Math.max(0, packCredits) - used);
  return {
    tier: effectiveTier,
    status,
    product,
    cancelAtPeriodEnd,
    currentPeriodEnd,
    student,
    studentVerifiedUntil,
    packsRemaining: Math.max(0, packCredits),
    dailyLimit: limit,
    usedToday: used,
    remainingToday,
  };
};

/** Grant pack credits with a validity window. A new purchase re-windows the
 * whole pool: credits stack, expiry is 30 days from the latest purchase.
 * With an idempotency key the credit increment is atomic and applied at most
 * once per key (retries after a crash finalize without double-crediting). */
async function grantPack(userId, credits, validDays = 30, idempotencyKey) {
  const _id = new mongoose.Types.ObjectId(String(userId));
  const update = {
    $inc: { packCredits: credits },
    $set: { packExpiresAt: new Date(Date.now() + validDays * 24 * 60 * 60 * 1000) },
  };
  if (typeof idempotencyKey === 'string' && idempotencyKey.length > 0) {
    update.$push = { billingGrantKeys: { $each: [idempotencyKey], $slice: -200 } };
    await users().updateOne({ _id, billingGrantKeys: { $ne: idempotencyKey } }, update);
    return;
  }
  await users().updateOne({ _id }, update);
}

/** Claw back pack credits after a refund/void/dispute; never goes below zero. */
async function revokePack(userId, credits) {
  const amount = Number(credits);
  if (!Number.isFinite(amount) || amount <= 0) return;
  const _id = new mongoose.Types.ObjectId(String(userId));
  await users().updateOne({ _id }, { $inc: { packCredits: -amount } });
  await users().updateOne({ _id }, { $max: { packCredits: 0 } });
  await users().updateOne({ _id, packCredits: { $lte: 0 } }, { $set: { packExpiresAt: null } });
}

async function setSubscription(userId, tier, status, product) {
  const set = { subscriptionTier: tier, subscriptionStatus: status };
  if (product) set.subscriptionProduct = product;
  await users().updateOne({ _id: new mongoose.Types.ObjectId(String(userId)) }, { $set: set });
}

/** Remember the provider subscription id so a lapsed student plan can be cancelled. */
async function setSubscriptionId(userId, subscriptionId) {
  if (!subscriptionId) return;
  await users().updateOne(
    { _id: new mongoose.Types.ObjectId(String(userId)) },
    { $set: { dodoSubscriptionId: String(subscriptionId) } },
  );
}

/** Marks a paid plan as cancelling at the end of its current period (or resumes it). */
async function setCancelAtPeriodEnd(userId, value) {
  const set = { subscriptionCancelAtPeriodEnd: value === true };
  if (value === true) {
    set.subscriptionCanceledAt = new Date();
  }
  await users().updateOne(
    { _id: new mongoose.Types.ObjectId(String(userId)) },
    value === true ? { $set: set } : { $set: set, $unset: { subscriptionCanceledAt: '' } },
  );
}

/** Schedules a plan change (downgrade) to apply at the end of the current period. */
async function setPendingPlanChange(userId, change) {
  const set = {
    pendingPlanChange: {
      productKey: String(change.productKey),
      tier: String(change.tier),
      effectiveAt: change.effectiveAt ? new Date(change.effectiveAt) : null,
      requestedAt: new Date(),
    },
  };
  await users().updateOne({ _id: new mongoose.Types.ObjectId(String(userId)) }, { $set: set });
}

async function clearPendingPlanChange(userId) {
  await users().updateOne(
    { _id: new mongoose.Types.ObjectId(String(userId)) },
    { $unset: { pendingPlanChange: '' } },
  );
}

/**
 * Applies a scheduled plan change when its effective date has passed (or when
 * forced by the provider cancellation/expiry webhook). Returns the applied
 * change, or null when nothing is pending/applicable.
 */
async function applyPendingPlanChange(userId, { force = false, now = new Date() } = {}) {
  const _id = new mongoose.Types.ObjectId(String(userId));
  const user = await users().findOne(
    { _id },
    { projection: { pendingPlanChange: 1, subscriptionCurrentPeriodEnd: 1 } },
  );
  const pending = user?.pendingPlanChange;
  if (!pending || !pending.tier || !pending.productKey) return null;
  let effectiveAt = null;
  if (pending.effectiveAt) {
    effectiveAt = new Date(pending.effectiveAt);
  } else if (user?.subscriptionCurrentPeriodEnd) {
    effectiveAt = new Date(user.subscriptionCurrentPeriodEnd);
  }
  if (!force && effectiveAt && effectiveAt.getTime() > now.getTime()) {
    return null;
  }
  await users().updateOne(
    { _id },
    {
      $set: {
        subscriptionTier: String(pending.tier).toLowerCase(),
        subscriptionStatus: 'active',
        subscriptionProduct: String(pending.productKey),
        subscriptionCancelAtPeriodEnd: false,
      },
      $unset: { pendingPlanChange: '', subscriptionCanceledAt: '' },
    },
  );
  return { tier: String(pending.tier).toLowerCase(), productKey: String(pending.productKey) };
}

/** Records the period end the provider reported, so the UI can say "until <date>". */
async function setCurrentPeriodEnd(userId, date) {
  if (!date) return;
  const parsed = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(parsed.getTime())) return;
  await users().updateOne(
    { _id: new mongoose.Types.ObjectId(String(userId)) },
    { $set: { subscriptionCurrentPeriodEnd: parsed } },
  );
}

module.exports = {
  TIER_LIMITS,
  enforce,
  summary,
  grantPack,
  revokePack,
  setSubscription,
  setSubscriptionId,
  setCancelAtPeriodEnd,
  setCurrentPeriodEnd,
  setPendingPlanChange,
  clearPendingPlanChange,
  applyPendingPlanChange,
  today,
};
