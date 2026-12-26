const express = require('express');
const requireJwtAuth = require('~/server/middleware/requireJwtAuth');
const db = require('~/models');
const {
  listIndiaExpertBookings,
  updateIndiaExpertBookingStatus,
  rescheduleIndiaExpertBooking,
  cancelIndiaExpertBooking,
  initiateIndiaExpertPayment,
  requestIndiaExpertPayout,
  settleIndiaExpertBookingPayment,
  updateIndiaExpertPayoutStatus,
  getIndiaExpertPayoutLedger,
} = require('@librechat/api');

const router = express.Router();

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
  route(async (req) =>
    updateIndiaExpertBookingStatus({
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
      body: req.body || {},
    }),
  ),
);

/* Payment/payout are explicit pending/not_configured until a live provider is wired */
router.post(
  '/marketplace/bookings/:id/payment',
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
  route(async (req) =>
    requestIndiaExpertPayout({
      db,
      userId: req.indiaUserId,
      bookingId: req.params.id,
    }),
  ),
);

/* Manual/operator settlement and payout transitions (no live PSP required) */
router.post(
  '/marketplace/bookings/:id/settle',
  route(async (req) =>
    settleIndiaExpertBookingPayment({
      db,
      userId: req.indiaUserId,
      bookingId: req.params.id,
      body: req.body || {},
    }),
  ),
);

router.patch(
  '/marketplace/bookings/:id/payout/status',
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
