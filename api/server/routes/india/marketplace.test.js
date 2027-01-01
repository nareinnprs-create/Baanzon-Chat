const mockApi = {
  listIndiaExpertBookings: jest.fn(),
  updateIndiaExpertBookingStatus: jest.fn(),
  transitionIndiaExpertBookingAsOwner: jest.fn(),
  rescheduleIndiaExpertBooking: jest.fn(),
  cancelIndiaExpertBooking: jest.fn(),
  initiateIndiaExpertPayment: jest.fn(),
  requestIndiaExpertPayout: jest.fn(),
  retryIndiaExpertPayout: jest.fn(),
  settleIndiaExpertBookingPayment: jest.fn(),
  refundIndiaExpertBooking: jest.fn(),
  updateIndiaExpertPayoutStatus: jest.fn(),
  getIndiaExpertPayoutLedger: jest.fn(),
};

jest.mock('@librechat/api', () => mockApi, { virtual: true });
jest.mock('~/models', () => ({ __db: true }));
jest.mock('@librechat/data-schemas', () => ({
  SystemCapabilities: { ACCESS_ADMIN: 'access:admin' },
}));
jest.mock('~/server/middleware/roles/capabilities', () => ({
  requireCapability: () => (req, res, next) => {
    if (!req.user?.capabilities?.includes('access:admin')) {
      return res.status(403).json({ message: 'Forbidden' });
    }
    return next();
  },
}));
jest.mock('~/server/middleware/requireJwtAuth', () => (req, _res, next) => next());

const express = require('express');
const request = require('supertest');
const db = require('~/models');

describe('india marketplace booking route wiring', () => {
  function buildApp(user = { id: 'u1' }) {
    const router = require('./marketplace');
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.user = user;
      next();
    });
    app.use('/api/india', router);
    return app;
  }

  beforeEach(() => {
    jest.clearAllMocks();
  });

  const operator = { id: 'u1', capabilities: ['access:admin'], twoFactorEnabled: true };

  it('wires user-scoped booking list, reschedule and cancel routes', async () => {
    mockApi.listIndiaExpertBookings.mockResolvedValue({ bookings: [{ id: 'b1' }] });
    mockApi.rescheduleIndiaExpertBooking.mockResolvedValue({
      ok: true,
      booking: { id: 'b1', slot: 'Wed 6 PM' },
    });
    mockApi.cancelIndiaExpertBooking.mockResolvedValue({
      ok: true,
      booking: { id: 'b1', status: 'cancelled' },
    });
    const app = buildApp();

    let res = await request(app).get(
      '/api/india/marketplace/bookings?expertId=ca-gst&status=requested',
    );
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ bookings: [{ id: 'b1' }] });
    expect(mockApi.listIndiaExpertBookings).toHaveBeenCalledWith({
      db,
      userId: 'u1',
      expertId: 'ca-gst',
      status: 'requested',
    });

    res = await request(app)
      .post('/api/india/marketplace/bookings/b1/reschedule')
      .send({ slot: 'Wed 6 PM' });
    expect(res.status).toBe(200);
    expect(mockApi.rescheduleIndiaExpertBooking).toHaveBeenCalledWith({
      db,
      userId: 'u1',
      bookingId: 'b1',
      body: { slot: 'Wed 6 PM' },
    });

    res = await request(app)
      .post('/api/india/marketplace/bookings/b1/cancel')
      .send({ reason: 'Schedule clash' });
    expect(res.status).toBe(200);
    expect(mockApi.cancelIndiaExpertBooking).toHaveBeenCalledWith({
      db,
      userId: 'u1',
      bookingId: 'b1',
      body: { reason: 'Schedule clash' },
    });
  });

  it('allows operators to update booking status', async () => {
    mockApi.updateIndiaExpertBookingStatus.mockResolvedValue({
      ok: true,
      booking: { id: 'b1', status: 'confirmed' },
    });
    const app = buildApp(operator);
    const res = await request(app)
      .patch('/api/india/marketplace/bookings/b1/status')
      .send({ status: 'confirmed', paymentStatus: 'pending' });
    expect(res.status).toBe(200);
    expect(mockApi.updateIndiaExpertBookingStatus).toHaveBeenCalledWith({
      db,
      userId: 'u1',
      bookingId: 'b1',
      body: { status: 'confirmed', paymentStatus: 'pending' },
    });
  });

  it('handles missing bodies and ObjectId users without throwing', async () => {
    mockApi.updateIndiaExpertBookingStatus.mockResolvedValue({ ok: true, booking: { id: 'b1' } });
    mockApi.cancelIndiaExpertBooking.mockResolvedValue({ ok: true, booking: { id: 'b1' } });
    const app = buildApp({
      _id: { toString: () => 'oid1' },
      capabilities: ['access:admin'],
      twoFactorEnabled: true,
    });

    const res = await request(app).patch('/api/india/marketplace/bookings/b1/status');
    expect(res.status).toBe(200);
    expect(mockApi.updateIndiaExpertBookingStatus).toHaveBeenCalledWith({
      db,
      userId: 'oid1',
      bookingId: 'b1',
      body: {},
    });
  });

  it('wires configurable payment/payout initiation and ledger routes', async () => {
    mockApi.initiateIndiaExpertPayment.mockResolvedValue({
      ok: true,
      status: 'pending',
      provider: 'manual',
      configured: true,
      paymentStatus: 'pending',
      booking: { id: 'b1' },
    });
    mockApi.requestIndiaExpertPayout.mockResolvedValue({
      ok: true,
      status: 'pending',
      provider: 'manual',
      configured: true,
      payoutStatus: 'pending',
      booking: { id: 'b1' },
    });
    mockApi.getIndiaExpertPayoutLedger.mockResolvedValue({
      provider: 'manual',
      configured: true,
      entries: [],
    });
    const app = buildApp(operator);

    let res = await request(app).post('/api/india/marketplace/bookings/b1/payment');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'pending', provider: 'manual', configured: true });
    expect(mockApi.initiateIndiaExpertPayment).toHaveBeenCalledWith({
      db,
      userId: 'u1',
      bookingId: 'b1',
    });

    res = await request(app).post('/api/india/marketplace/bookings/b1/payout');
    expect(res.status).toBe(200);
    expect(res.body.payoutStatus).toBe('pending');
    expect(mockApi.requestIndiaExpertPayout).toHaveBeenCalledWith({
      db,
      userId: 'u1',
      bookingId: 'b1',
    });

    res = await request(buildApp()).get('/api/india/marketplace/payouts');
    expect(res.status).toBe(200);
    expect(mockApi.getIndiaExpertPayoutLedger).toHaveBeenCalledWith({ db, userId: 'u1' });
  });

  it('wires manual settlement and payout status transition routes', async () => {
    mockApi.settleIndiaExpertBookingPayment.mockResolvedValue({
      ok: true,
      idempotent: false,
      paymentStatus: 'paid',
      payoutStatus: 'pending',
      booking: { id: 'b1' },
    });
    mockApi.updateIndiaExpertPayoutStatus.mockResolvedValue({
      ok: true,
      idempotent: false,
      payoutStatus: 'approved',
      booking: { id: 'b1' },
    });
    mockApi.refundIndiaExpertBooking.mockResolvedValue({
      ok: true,
      idempotent: false,
      paymentStatus: 'refunded',
      payoutStatus: 'cancelled',
      booking: { id: 'b1' },
    });
    const app = buildApp(operator);

    let res = await request(app)
      .post('/api/india/marketplace/bookings/b1/settle')
      .send({ paymentRef: 'UTR123', note: 'Cash received' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ paymentStatus: 'paid', payoutStatus: 'pending' });
    expect(mockApi.settleIndiaExpertBookingPayment).toHaveBeenCalledWith({
      db,
      userId: 'u1',
      bookingId: 'b1',
      body: { paymentRef: 'UTR123', note: 'Cash received' },
    });

    res = await request(app)
      .post('/api/india/marketplace/bookings/b1/refund')
      .send({ reason: 'Expert unavailable', refundRef: 'RF1' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ paymentStatus: 'refunded', payoutStatus: 'cancelled' });
    expect(mockApi.refundIndiaExpertBooking).toHaveBeenCalledWith({
      db,
      userId: 'u1',
      bookingId: 'b1',
      body: { reason: 'Expert unavailable', refundRef: 'RF1' },
    });

    res = await request(app)
      .patch('/api/india/marketplace/bookings/b1/payout/status')
      .send({ payoutStatus: 'approved' });
    expect(res.status).toBe(200);
    expect(res.body.payoutStatus).toBe('approved');
    expect(mockApi.updateIndiaExpertPayoutStatus).toHaveBeenCalledWith({
      db,
      userId: 'u1',
      bookingId: 'b1',
      body: { payoutStatus: 'approved' },
    });

    res = await request(app).post('/api/india/marketplace/bookings/b1/settle');
    expect(res.status).toBe(200);
    expect(mockApi.settleIndiaExpertBookingPayment).toHaveBeenLastCalledWith({
      db,
      userId: 'u1',
      bookingId: 'b1',
      body: {},
    });

    mockApi.updateIndiaExpertPayoutStatus.mockRejectedValueOnce(
      Object.assign(new Error('Cannot change payout status from pending to paid'), { status: 409 }),
    );
    res = await request(app)
      .patch('/api/india/marketplace/bookings/b1/payout/status')
      .send({ payoutStatus: 'paid' });
    expect(res.status).toBe(409);
    expect(res.body.error).toContain('Cannot change payout status');
  });

  it('returns 403 to regular users for operator booking routes', async () => {
    const app = buildApp();
    const responses = await Promise.all([
      request(app)
        .patch('/api/india/marketplace/bookings/b1/status')
        .send({ paymentStatus: 'paid' }),
      request(app).post('/api/india/marketplace/bookings/b1/payment'),
      request(app).post('/api/india/marketplace/bookings/b1/payout'),
      request(app).post('/api/india/marketplace/bookings/b1/settle').send({ paymentRef: 'UTR123' }),
      request(app).post('/api/india/marketplace/bookings/b1/refund').send({ reason: 'x' }),
      request(app)
        .patch('/api/india/marketplace/bookings/b1/payout/status')
        .send({ payoutStatus: 'paid', payoutRef: 'UTR123' }),
    ]);
    for (const res of responses) {
      expect(res.status).toBe(403);
    }
    expect(mockApi.updateIndiaExpertBookingStatus).not.toHaveBeenCalled();
    expect(mockApi.initiateIndiaExpertPayment).not.toHaveBeenCalled();
    expect(mockApi.requestIndiaExpertPayout).not.toHaveBeenCalled();
    expect(mockApi.settleIndiaExpertBookingPayment).not.toHaveBeenCalled();
    expect(mockApi.refundIndiaExpertBooking).not.toHaveBeenCalled();
    expect(mockApi.updateIndiaExpertPayoutStatus).not.toHaveBeenCalled();
  });

  it('maps CommerceError status/details and unknown errors', async () => {
    mockApi.cancelIndiaExpertBooking.mockRejectedValue(
      Object.assign(new Error('Cannot cancel a completed booking'), {
        status: 409,
        details: { bookingId: 'b1' },
      }),
    );
    mockApi.listIndiaExpertBookings.mockRejectedValue(new Error('boom'));
    const app = buildApp();

    let res = await request(app).post('/api/india/marketplace/bookings/b1/cancel').send({});
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: 'Cannot cancel a completed booking', bookingId: 'b1' });

    res = await request(app).get('/api/india/marketplace/bookings');
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'boom' });
  });

  it('returns 401 when no authenticated user id is present', async () => {
    const app = buildApp(null);
    const res = await request(app).get('/api/india/marketplace/bookings');
    expect(res.status).toBe(401);
    expect(mockApi.listIndiaExpertBookings).not.toHaveBeenCalled();
  });

  it('wires owner transitions and admin payout retry', async () => {
    mockApi.transitionIndiaExpertBookingAsOwner.mockResolvedValue({
      ok: true,
      booking: { id: 'b1', status: 'completed' },
    });
    mockApi.retryIndiaExpertPayout.mockResolvedValue({
      ok: true,
      payoutStatus: 'pending',
    });
    const userApp = buildApp();
    let res = await request(userApp)
      .patch('/api/india/marketplace/bookings/b1/owner-status')
      .send({ status: 'completed' });
    expect(res.status).toBe(200);
    expect(mockApi.transitionIndiaExpertBookingAsOwner).toHaveBeenCalledWith({
      db,
      userId: 'u1',
      bookingId: 'b1',
      body: { status: 'completed' },
    });

    res = await request(userApp).post('/api/india/marketplace/bookings/b1/payout/retry').send({});
    expect(res.status).toBe(403);

    res = await request(buildApp(operator))
      .post('/api/india/marketplace/bookings/b1/payout/retry')
      .send({});
    expect(res.status).toBe(200);
    expect(mockApi.retryIndiaExpertPayout).toHaveBeenCalledWith({
      db,
      userId: 'u1',
      bookingId: 'b1',
      body: {},
    });
  });
});
