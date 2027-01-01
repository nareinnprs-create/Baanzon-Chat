const express = require('express');
const { SystemCapabilities } = require('@librechat/data-schemas');
const requireJwtAuth = require('~/server/middleware/requireJwtAuth');
const requireAdminMfa = require('~/server/middleware/requireAdminMfa');
const { requireCapability } = require('~/server/middleware/roles/capabilities');
const db = require('~/models');
const {
  listIndiaExpertBookings,
  updateIndiaExpertBookingStatus,
  transitionIndiaExpertBookingAsOwner,
  rescheduleIndiaExpertBooking,
  cancelIndiaExpertBooking,
  initiateIndiaExpertPayment,
  requestIndiaExpertPayout,
  retryIndiaExpertPayout,
  settleIndiaExpertBookingPayment,
  refundIndiaExpertBooking,
  updateIndiaExpertPayoutStatus,
  getIndiaExpertPayoutLedger,
} = require('@librechat/api');

const router = express.Router();
const requireAdminAccess = requireCapability(SystemCapabilities.ACCESS_ADMIN);

function resolveUserId(req) {
  const user = req.user;
  if (!user) return null;
  if (user._id) return String(user._id);
  return user.id || null;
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

router.use(requireJwtAuth);
router.use((req, res, next) => {
  const userId = resolveUserId(req);
  if (!userId) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  req.indiaUserId = userId;
  return next();
});

/* Expert marketplace bookings (user-scoped) */
router.get(
  '/marketplace/bookings',
  route(async (req) =>
    listIndiaExpertBookings({
      db,
      userId: req.indiaUserId,
      expertId: typeof req.query.expertId === 'string' ? req.query.expertId : undefined,
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
    }),
  ),
);

router.patch(
  '/marketplace/bookings/:id/status',
  requireAdminAccess,
  requireAdminMfa,
  route(async (req) =>
    updateIndiaExpertBookingStatus({
      db,
      userId: req.indiaUserId,
      bookingId: req.params.id,
      body: req.body || {},
    }),
  ),
);

/* Booking owner self-service transitions: cancel or mark confirmed session completed. */
router.patch(
  '/marketplace/bookings/:id/owner-status',
  route(async (req) =>
    transitionIndiaExpertBookingAsOwner({
      db,
      userId: req.indiaUserId,
      bookingId: req.params.id,
      body: req.body || {},
    }),
  ),
);

router.post(
  '/marketplace/bookings/:id/reschedule',
  route(async (req) =>
    rescheduleIndiaExpertBooking({
      db,
      userId: req.indiaUserId,
      bookingId: req.params.id,
      body: req.body || {},
    }),
  ),
);

router.post(
  '/marketplace/bookings/:id/cancel',
  route(async (req) =>
    cancelIndiaExpertBooking({
      db,
      userId: req.indiaUserId,
      bookingId: req.params.id,
      // Owners may cancel with a reason only; payment transitions stay operator-only.
      body: req.body?.reason !== undefined ? { reason: req.body.reason } : {},
    }),
  ),
);

/* Payment/payout: configurable manual/PSP flow (fails closed when a PSP is unconfigured) */
router.post(
  '/marketplace/bookings/:id/payment',
  requireAdminAccess,
  requireAdminMfa,
  route(async (req) =>
    initiateIndiaExpertPayment({
      db,
      userId: req.indiaUserId,
      bookingId: req.params.id,
    }),
  ),
);

router.post(
  '/marketplace/bookings/:id/payout',
  requireAdminAccess,
  requireAdminMfa,
  route(async (req) =>
    requestIndiaExpertPayout({
      db,
      userId: req.indiaUserId,
      bookingId: req.params.id,
    }),
  ),
);

router.post(
  '/marketplace/bookings/:id/payout/retry',
  requireAdminAccess,
  requireAdminMfa,
  route(async (req) =>
    retryIndiaExpertPayout({
      db,
      userId: req.indiaUserId,
      bookingId: req.params.id,
      body: req.body || {},
    }),
  ),
);

/* Manual/operator settlement and payout transitions (no live PSP required) */
router.post(
  '/marketplace/bookings/:id/settle',
  requireAdminAccess,
  requireAdminMfa,
  route(async (req) =>
    settleIndiaExpertBookingPayment({
      db,
      userId: req.indiaUserId,
      bookingId: req.params.id,
      body: req.body || {},
    }),
  ),
);

router.post(
  '/marketplace/bookings/:id/refund',
  requireAdminAccess,
  requireAdminMfa,
  route(async (req) =>
    refundIndiaExpertBooking({
      db,
      userId: req.indiaUserId,
      bookingId: req.params.id,
      body: req.body || {},
    }),
  ),
);

router.patch(
  '/marketplace/bookings/:id/payout/status',
  requireAdminAccess,
  requireAdminMfa,
  route(async (req) =>
    updateIndiaExpertPayoutStatus({
      db,
      userId: req.indiaUserId,
      bookingId: req.params.id,
      body: req.body || {},
    }),
  ),
);

router.get(
  '/marketplace/payouts',
  route(async (req) => getIndiaExpertPayoutLedger({ db, userId: req.indiaUserId })),
);

module.exports = router;
