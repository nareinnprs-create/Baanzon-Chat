const express = require('express');
const mongoose = require('mongoose');
const { SystemCapabilities } = require('@librechat/data-schemas');
const requireJwtAuth = require('~/server/middleware/requireJwtAuth');
const requireAdminMfa = require('~/server/middleware/requireAdminMfa');
const { requireCapability } = require('~/server/middleware/roles/capabilities');
const configMiddleware = require('~/server/middleware/config/app');
const db = require('~/models');
const {
  listIndiaPaymentPlans,
  createIndiaUpiPayment,
  verifyIndiaUpiPayment,
  listIndiaPaymentTransactions,
  getIndiaPaymentCredits,
  listReferrals,
  applyReferralCode,
  listIndiaConnectors,
  getIndiaConnectorStatus,
  connectIndiaConnector,
  disconnectIndiaConnector,
  executeIndiaConnector,
  listIndiaTemplates,
  getIndiaTemplate,
  applyIndiaTemplate,
  listIndiaExperts,
  getIndiaExpert,
  rateIndiaExpert,
  bookIndiaExpert,
  createIndiaCreditEnforcement,
  runIndiaCreditedAction,
  listIndiaPlanSubscriptions,
  enrollIndiaPlanSubscription,
  cancelIndiaPlanSubscription,
  runIndiaPlanRenewals,
  reverseIndiaPaymentCredits,
  reverseIndiaCreditGrant,
  listIndiaPlanSeats,
  allocateIndiaPlanSeats,
  releaseIndiaPlanSeat,
  calculateIndiaPlanProration,
  generateIndiaPlanInvoice,
  listIndiaPlanInvoices,
} = require('@librechat/api');

const router = express.Router();
router.use(requireJwtAuth, configMiddleware);

const requireAdminAccess = requireCapability(SystemCapabilities.ACCESS_ADMIN);

/**
 * Global payment-reference lookup for UTR uniqueness across accounts. The
 * India store is user-scoped; this adapter lets verify reject a reference
 * already recorded on another account.
 */
if (typeof db.findIndiaRecordsByFilter !== 'function') {
  db.findIndiaRecordsByFilter = async (kind, filter) => {
    const mongoose = require('mongoose');
    const query = { kind };
    for (const [key, value] of Object.entries(filter || {})) {
      if (value !== undefined) {
        query[`data.${key}`] = value;
      }
    }
    const docs = await mongoose.connection.db
      .collection('indiarecords')
      .find(query)
      .limit(50)
      .toArray();
    return docs.map((doc) => ({
      id: String(doc._id),
      user: String(doc.user),
      kind: doc.kind,
      data: doc.data || {},
      createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : undefined,
      updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : undefined,
    }));
  };
}

const route = (handler) => async (req, res) => {
  try {
    const result = await handler(req);
    return res.json(result);
  } catch (err) {
    const status =
      typeof err?.status === 'number' && err.status >= 400 && err.status < 600 ? err.status : 500;
    return res.status(status).json({
      error: err?.message || 'Request failed',
      ...(err?.details ? err.details : {}),
    });
  }
};

const env = () => process.env;

const requestIndiaConfig = (req) => req.config?.india ?? req.config?.config?.india;

const OBJECT_ID_RE = /^[a-fA-F0-9]{24}$/;

/**
 * Admin endpoints operate on a target user: accept a validated body/query
 * `userId` (or `targetUserId`) and fall back to the caller for compatibility.
 */
async function resolveAdminTargetUserId(req) {
  const raw =
    req.body?.userId ?? req.body?.targetUserId ?? req.query?.userId ?? req.query?.targetUserId;
  if (raw === undefined || raw === null || raw === '') {
    return req.user.id;
  }
  const target = typeof raw === 'string' ? raw.trim() : '';
  if (!OBJECT_ID_RE.test(target)) {
    const err = new Error('userId must be a valid user id');
    err.status = 400;
    throw err;
  }
  if (typeof db.getUserById === 'function') {
    const user = await db.getUserById(target, '_id');
    if (!user) {
      const err = new Error('Target user not found');
      err.status = 404;
      throw err;
    }
  }
  return target;
}

/**
 * List endpoints stay caller-scoped unless an admin explicitly passes
 * `?userId=`/`?targetUserId=`. Targeting another user requires the same
 * admin capability + MFA gate as the other admin billing routes; the handler
 * then validates the target id/user before scoping the read to that user.
 */
const requireAdminForTargetQuery = (req, res, next) => {
  const raw = req.query?.userId ?? req.query?.targetUserId;
  if (raw === undefined || raw === null || raw === '') {
    return next();
  }
  return requireAdminAccess(req, res, (err) => {
    if (err) return next(err);
    return requireAdminMfa(req, res, next);
  });
};

async function nextPlanInvoiceNumber({ prefix }) {
  const counter = await mongoose.connection.db
    .collection('india_counters')
    .findOneAndUpdate(
      { _id: `plan-invoice:${prefix}` },
      { $inc: { seq: 1 } },
      { upsert: true, returnDocument: 'after' },
    );
  const seq = counter?.seq ?? counter?.value?.seq ?? 1;
  return `${prefix}${String(seq).padStart(4, '0')}`;
}

const enforcement = (req) =>
  createIndiaCreditEnforcement({ db, env: env(), config: requestIndiaConfig(req) });

const credited = (req, action, metadata, execute) =>
  runIndiaCreditedAction({
    db,
    userId: req.user.id,
    action,
    metadata,
    config: requestIndiaConfig(req),
    enforcement: enforcement(req),
    execute,
  });

/* Payments */
router.get(
  '/payments/plans',
  route(async () => listIndiaPaymentPlans()),
);

router.post(
  '/payments/upi/create',
  route(async (req) =>
    createIndiaUpiPayment({ db, userId: req.user.id, body: req.body || {}, env: env() }),
  ),
);

router.post(
  '/payments/upi/verify',
  route(async (req) =>
    verifyIndiaUpiPayment({ db, userId: req.user.id, body: req.body || {}, env: env() }),
  ),
);

router.get(
  '/payments/transactions',
  requireAdminForTargetQuery,
  route(async (req) =>
    listIndiaPaymentTransactions({ db, userId: await resolveAdminTargetUserId(req) }),
  ),
);

router.get(
  '/payments/credits',
  requireAdminForTargetQuery,
  route(async (req) => getIndiaPaymentCredits({ db, userId: await resolveAdminTargetUserId(req) })),
);

router.get(
  '/payments/referrals',
  requireAdminForTargetQuery,
  route(async (req) =>
    listReferrals({ db, userId: await resolveAdminTargetUserId(req), env: env() }),
  ),
);

router.post(
  '/payments/referrals/apply',
  route(async (req) =>
    applyReferralCode({ db, userId: req.user.id, body: req.body || {}, env: env() }),
  ),
);

/* Recurring renewal, dunning and refund reversal lifecycle */
router.get(
  '/payments/subscriptions',
  requireAdminForTargetQuery,
  route(async (req) =>
    listIndiaPlanSubscriptions({ db, userId: await resolveAdminTargetUserId(req) }),
  ),
);

router.post(
  '/payments/subscriptions',
  requireAdminAccess,
  requireAdminMfa,
  route(async (req) =>
    enrollIndiaPlanSubscription({
      db,
      userId: await resolveAdminTargetUserId(req),
      planId: req.body?.planId,
      now: new Date(),
    }),
  ),
);

router.post(
  '/payments/subscriptions/:id/cancel',
  route(async (req) =>
    cancelIndiaPlanSubscription({
      db,
      userId: req.user.id,
      subscriptionId: req.params.id,
      now: new Date(),
    }),
  ),
);

router.post(
  '/payments/renewals/run',
  requireAdminAccess,
  requireAdminMfa,
  route(async (req) =>
    runIndiaPlanRenewals({
      db,
      userId: await resolveAdminTargetUserId(req),
      now: new Date(),
      maxAttempts: req.body?.maxAttempts,
    }),
  ),
);

router.post(
  '/payments/refunds',
  requireAdminAccess,
  requireAdminMfa,
  route(async (req) =>
    reverseIndiaPaymentCredits({
      db,
      userId: await resolveAdminTargetUserId(req),
      paymentId: req.body?.paymentId,
      amountInr: req.body?.amountInr ?? req.body?.amount,
      reason: req.body?.reason,
      now: new Date(),
    }),
  ),
);

router.post(
  '/payments/grants/:id/reverse',
  requireAdminAccess,
  requireAdminMfa,
  route(async (req) =>
    reverseIndiaCreditGrant({
      db,
      userId: await resolveAdminTargetUserId(req),
      grantId: req.params.id,
      reason: req.body?.reason,
      now: new Date(),
    }),
  ),
);

/* Group/college/SME plan seats, proration and plan-level GST invoices */
router.get(
  '/payments/subscriptions/seats',
  requireAdminForTargetQuery,
  route(async (req) =>
    listIndiaPlanSeats({
      db,
      userId: await resolveAdminTargetUserId(req),
      planId: typeof req.query.planId === 'string' ? req.query.planId : undefined,
      includeReleased: req.query.includeReleased === 'true',
    }),
  ),
);

router.post(
  '/payments/subscriptions/seats',
  route(async (req) =>
    allocateIndiaPlanSeats({
      db,
      userId: req.user.id,
      planId: req.body?.planId,
      seats: req.body?.seats,
      referenceId: req.body?.referenceId,
      now: new Date(),
    }),
  ),
);

router.post(
  '/payments/subscriptions/seats/:id/release',
  route(async (req) =>
    releaseIndiaPlanSeat({
      db,
      userId: req.user.id,
      seatId: req.params.id,
      now: new Date(),
    }),
  ),
);

router.post(
  '/payments/subscriptions/proration',
  route(async (req) =>
    calculateIndiaPlanProration({
      planId: req.body?.planId,
      periodStart: req.body?.periodStart,
      periodEnd: req.body?.periodEnd,
      changeAt: req.body?.changeAt,
      seats: req.body?.seats,
    }),
  ),
);

router.get(
  '/payments/subscriptions/invoices',
  requireAdminForTargetQuery,
  route(async (req) => listIndiaPlanInvoices({ db, userId: await resolveAdminTargetUserId(req) })),
);

router.post(
  '/payments/subscriptions/invoices',
  requireAdminAccess,
  requireAdminMfa,
  route(async (req) =>
    generateIndiaPlanInvoice({
      db,
      userId: await resolveAdminTargetUserId(req),
      planId: req.body?.planId,
      planName: req.body?.planName,
      amountInr: req.body?.amountInr,
      referenceId: req.body?.referenceId,
      subscriptionId: req.body?.subscriptionId,
      buyerState: req.body?.buyerState,
      sellerState: req.body?.sellerState,
      buyerGstin: req.body?.buyerGstin,
      sellerGstin: req.body?.sellerGstin ?? process.env.SELLER_GSTIN,
      nextInvoiceNumber: nextPlanInvoiceNumber,
      now: new Date(),
    }),
  ),
);

/* Indian app connectors */
router.get(
  '/india-connectors',
  route(async (req) => listIndiaConnectors({ db, userId: req.user.id, env: env() })),
);

router.get(
  '/india-connectors/:provider/status',
  route(async (req) =>
    getIndiaConnectorStatus({
      db,
      userId: req.user.id,
      providerId: req.params.provider,
      env: env(),
    }),
  ),
);

router.post(
  '/india-connectors/:provider/connect',
  route(async (req) =>
    connectIndiaConnector({
      db,
      userId: req.user.id,
      providerId: req.params.provider,
      body: req.body || {},
      env: env(),
    }),
  ),
);

router.post(
  '/india-connectors/:provider/disconnect',
  route(async (req) =>
    disconnectIndiaConnector({
      db,
      userId: req.user.id,
      providerId: req.params.provider,
      env: env(),
    }),
  ),
);

router.post(
  '/india-connectors/:provider/execute',
  route(async (req) =>
    credited(
      req,
      'connector.execute',
      { providerId: req.params.provider, operation: req.body?.operation },
      () =>
        executeIndiaConnector({
          db,
          userId: req.user.id,
          providerId: req.params.provider,
          body: req.body || {},
          env: env(),
        }),
    ),
  ),
);

/* H1 Templates library */
router.get(
  '/templates',
  route(async (req) =>
    listIndiaTemplates({
      category: typeof req.query.category === 'string' ? req.query.category : undefined,
      role: typeof req.query.role === 'string' ? req.query.role : undefined,
      q: typeof req.query.q === 'string' ? req.query.q : undefined,
    }),
  ),
);

router.get(
  '/templates/:id',
  route(async (req) => getIndiaTemplate(req.params.id)),
);

router.post(
  '/templates/:id/apply',
  route(async (req) =>
    credited(req, 'template.apply', { templateId: req.params.id }, () =>
      applyIndiaTemplate({
        db,
        userId: req.user.id,
        templateId: req.params.id,
        body: req.body || {},
      }),
    ),
  ),
);

/* H4 Verified Indian expert marketplace */
router.get(
  '/marketplace/experts',
  route(async (req) =>
    listIndiaExperts({
      db,
      userId: req.user.id,
      role: typeof req.query.role === 'string' ? req.query.role : undefined,
      q: typeof req.query.q === 'string' ? req.query.q : undefined,
    }),
  ),
);

router.get(
  '/marketplace/experts/:id',
  route(async (req) => getIndiaExpert({ db, userId: req.user.id, expertId: req.params.id })),
);

router.post(
  '/marketplace/experts/:id/rate',
  route(async (req) =>
    rateIndiaExpert({
      db,
      userId: req.user.id,
      expertId: req.params.id,
      body: req.body || {},
    }),
  ),
);

router.post(
  '/marketplace/experts/:id/book',
  route(async (req) =>
    credited(req, 'marketplace.booking', { expertId: req.params.id }, () =>
      bookIndiaExpert({
        db,
        userId: req.user.id,
        expertId: req.params.id,
        body: req.body || {},
      }),
    ),
  ),
);

module.exports = router;
