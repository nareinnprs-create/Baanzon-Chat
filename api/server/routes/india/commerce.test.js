const mockApi = {
  listIndiaPaymentPlans: jest.fn(),
  createIndiaUpiPayment: jest.fn(),
  verifyIndiaUpiPayment: jest.fn(),
  listIndiaPaymentTransactions: jest.fn(),
  getIndiaPaymentCredits: jest.fn(),
  listReferrals: jest.fn(),
  applyReferralCode: jest.fn(),
  listIndiaConnectors: jest.fn(),
  getIndiaConnectorStatus: jest.fn(),
  connectIndiaConnector: jest.fn(),
  disconnectIndiaConnector: jest.fn(),
  executeIndiaConnector: jest.fn(),
  listIndiaTemplates: jest.fn(),
  getIndiaTemplate: jest.fn(),
  applyIndiaTemplate: jest.fn(),
  listIndiaExperts: jest.fn(),
  getIndiaExpert: jest.fn(),
  rateIndiaExpert: jest.fn(),
  bookIndiaExpert: jest.fn(),
  createIndiaCreditEnforcement: jest.fn(() => ({ env: process.env })),
  runIndiaCreditedAction: jest.fn(({ execute }) => execute()),
  listIndiaPlanSubscriptions: jest.fn(),
  enrollIndiaPlanSubscription: jest.fn(),
  cancelIndiaPlanSubscription: jest.fn(),
  runIndiaPlanRenewals: jest.fn(),
  reverseIndiaPaymentCredits: jest.fn(),
  reverseIndiaCreditGrant: jest.fn(),
  listIndiaPlanSeats: jest.fn(),
  allocateIndiaPlanSeats: jest.fn(),
  releaseIndiaPlanSeat: jest.fn(),
  calculateIndiaPlanProration: jest.fn(),
  generateIndiaPlanInvoice: jest.fn(),
  listIndiaPlanInvoices: jest.fn(),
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
jest.mock('~/server/middleware/config/app', () => (req, _res, next) => next());

const express = require('express');
const request = require('supertest');
const db = require('~/models');

describe('india commerce route wiring', () => {
  function buildApp(user = { id: 'u1' }) {
    const router = require('./commerce');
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

  it('wires payment plan, create, verify, transactions and credits routes', async () => {
    mockApi.listIndiaPaymentPlans.mockReturnValue({ plans: [{ id: 'student-daily' }] });
    mockApi.createIndiaUpiPayment.mockResolvedValue({
      ok: true,
      payment: { id: 'p1' },
      mode: 'mock',
    });
    mockApi.verifyIndiaUpiPayment.mockResolvedValue({
      ok: true,
      payment: { id: 'p1', status: 'paid' },
    });
    mockApi.listIndiaPaymentTransactions.mockResolvedValue({ transactions: [] });
    mockApi.getIndiaPaymentCredits.mockResolvedValue({ balance: 0, credits: [] });
    const app = buildApp();

    let res = await request(app).get('/api/india/payments/plans');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ plans: [{ id: 'student-daily' }] });

    res = await request(app)
      .post('/api/india/payments/upi/create')
      .send({ planId: 'student-daily', amountInr: 9, purpose: 'Study' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true, payment: { id: 'p1' }, mode: 'mock' });
    expect(mockApi.createIndiaUpiPayment).toHaveBeenCalledWith({
      db,
      userId: 'u1',
      body: { planId: 'student-daily', amountInr: 9, purpose: 'Study' },
      env: process.env,
    });

    res = await request(app)
      .post('/api/india/payments/upi/verify')
      .send({ paymentId: 'p1', providerTxnId: 'txn1' });
    expect(res.status).toBe(200);
    expect(mockApi.verifyIndiaUpiPayment).toHaveBeenCalledWith({
      db,
      userId: 'u1',
      body: { paymentId: 'p1', providerTxnId: 'txn1' },
      env: process.env,
    });

    res = await request(app).get('/api/india/payments/transactions');
    expect(res.status).toBe(200);
    expect(mockApi.listIndiaPaymentTransactions).toHaveBeenCalledWith({ db, userId: 'u1' });

    res = await request(app).get('/api/india/payments/credits');
    expect(res.status).toBe(200);
    expect(mockApi.getIndiaPaymentCredits).toHaveBeenCalledWith({ db, userId: 'u1' });
  });

  it('wires referral list and apply routes with auth and body validation', async () => {
    mockApi.listReferrals.mockResolvedValue({ code: 'BZ12345678', referrals: [] });
    mockApi.applyReferralCode.mockResolvedValue({ ok: true, referral: { id: 'r1' } });
    const app = buildApp();

    let res = await request(app).get('/api/india/payments/referrals');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ code: 'BZ12345678', referrals: [] });
    expect(mockApi.listReferrals).toHaveBeenCalledWith({
      db,
      userId: 'u1',
      env: process.env,
    });

    res = await request(app)
      .post('/api/india/payments/referrals/apply')
      .send({ code: 'BZABCD1234' });
    expect(res.status).toBe(200);
    expect(mockApi.applyReferralCode).toHaveBeenCalledWith({
      db,
      userId: 'u1',
      body: { code: 'BZABCD1234' },
      env: process.env,
    });

    mockApi.applyReferralCode.mockRejectedValueOnce(
      Object.assign(new Error('code must be a valid referral code'), { status: 400 }),
    );
    res = await request(app).post('/api/india/payments/referrals/apply').send({});
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'code must be a valid referral code' });
  });

  it('wires subscription, renewal and refund reversal lifecycle routes', async () => {
    mockApi.listIndiaPlanSubscriptions.mockResolvedValue({ subscriptions: [] });
    mockApi.enrollIndiaPlanSubscription.mockResolvedValue({
      ok: true,
      created: true,
      subscription: { id: 'sub1', planId: 'student-weekly', status: 'active' },
    });
    mockApi.cancelIndiaPlanSubscription.mockResolvedValue({
      ok: true,
      idempotent: false,
      subscription: { id: 'sub1', status: 'cancelled' },
    });
    mockApi.runIndiaPlanRenewals.mockResolvedValue({
      ok: true,
      processed: 1,
      renewedCount: 1,
      failedCount: 0,
      renewed: [],
      failed: [],
    });
    mockApi.reverseIndiaPaymentCredits.mockResolvedValue({
      ok: true,
      idempotent: false,
      payment: { id: 'p1', status: 'refunded' },
      revokedGrantIds: ['g1'],
      reversedReferralIds: [],
      balance: 0,
    });
    mockApi.reverseIndiaCreditGrant.mockResolvedValue({
      ok: true,
      idempotent: false,
      grant: { id: 'g1', status: 'revoked' },
      balance: 0,
    });
    const userApp = buildApp();
    const operatorApp = buildApp({
      id: 'u1',
      capabilities: ['access:admin'],
      twoFactorEnabled: true,
    });

    let res = await request(userApp).get('/api/india/payments/subscriptions');
    expect(res.status).toBe(200);
    expect(mockApi.listIndiaPlanSubscriptions).toHaveBeenCalledWith({ db, userId: 'u1' });

    res = await request(userApp).post('/api/india/payments/subscriptions/sub1/cancel');
    expect(res.status).toBe(200);
    expect(mockApi.cancelIndiaPlanSubscription).toHaveBeenCalledWith(
      expect.objectContaining({
        db,
        userId: 'u1',
        subscriptionId: 'sub1',
        now: expect.any(Date),
      }),
    );

    res = await request(operatorApp)
      .post('/api/india/payments/subscriptions')
      .send({ planId: 'student-weekly' });
    expect(res.status).toBe(200);
    expect(mockApi.enrollIndiaPlanSubscription).toHaveBeenCalledWith(
      expect.objectContaining({
        db,
        userId: 'u1',
        planId: 'student-weekly',
        now: expect.any(Date),
      }),
    );

    res = await request(operatorApp)
      .post('/api/india/payments/renewals/run')
      .send({ maxAttempts: 2 });
    expect(res.status).toBe(200);
    expect(mockApi.runIndiaPlanRenewals).toHaveBeenCalledWith(
      expect.objectContaining({ db, userId: 'u1', maxAttempts: 2, now: expect.any(Date) }),
    );

    res = await request(operatorApp)
      .post('/api/india/payments/refunds')
      .send({ paymentId: 'p1', reason: 'customer_request' });
    expect(res.status).toBe(200);
    expect(mockApi.reverseIndiaPaymentCredits).toHaveBeenCalledWith(
      expect.objectContaining({
        db,
        userId: 'u1',
        paymentId: 'p1',
        reason: 'customer_request',
        now: expect.any(Date),
      }),
    );

    res = await request(operatorApp)
      .post('/api/india/payments/grants/g1/reverse')
      .send({ reason: 'goodwill' });
    expect(res.status).toBe(200);
    expect(mockApi.reverseIndiaCreditGrant).toHaveBeenCalledWith(
      expect.objectContaining({
        db,
        userId: 'u1',
        grantId: 'g1',
        reason: 'goodwill',
        now: expect.any(Date),
      }),
    );

    mockApi.reverseIndiaPaymentCredits.mockRejectedValueOnce(
      Object.assign(new Error('Payment not found'), { status: 404 }),
    );
    res = await request(operatorApp)
      .post('/api/india/payments/refunds')
      .send({ paymentId: 'missing' });
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'Payment not found' });
  });

  it('blocks regular users from enrollment, renewals, refunds and grant reversal', async () => {
    const app = buildApp();
    const requests = [
      request(app).post('/api/india/payments/subscriptions').send({ planId: 'student-weekly' }),
      request(app).post('/api/india/payments/renewals/run').send({}),
      request(app).post('/api/india/payments/refunds').send({ paymentId: 'p1' }),
      request(app).post('/api/india/payments/grants/g1/reverse').send({}),
    ];
    for (const res of await Promise.all(requests)) {
      expect(res.status).toBe(403);
    }
    expect(mockApi.enrollIndiaPlanSubscription).not.toHaveBeenCalled();
    expect(mockApi.runIndiaPlanRenewals).not.toHaveBeenCalled();
    expect(mockApi.reverseIndiaPaymentCredits).not.toHaveBeenCalled();
    expect(mockApi.reverseIndiaCreditGrant).not.toHaveBeenCalled();
  });

  it('wires plan seat, proration and plan invoice routes', async () => {
    mockApi.listIndiaPlanSeats.mockResolvedValue({ seats: [], seatLimit: 3 });
    mockApi.allocateIndiaPlanSeats.mockResolvedValue({
      ok: true,
      idempotent: false,
      allocated: [{ id: 's1', seatIndex: 1 }],
      seats: [{ id: 's1', seatIndex: 1 }],
    });
    mockApi.releaseIndiaPlanSeat.mockResolvedValue({ ok: true, idempotent: false });
    mockApi.calculateIndiaPlanProration.mockReturnValue({ proratedCreditInr: 100 });
    mockApi.generateIndiaPlanInvoice.mockResolvedValue({
      ok: true,
      created: true,
      invoice: { invoiceNumber: 'BZP-202612-0001' },
    });
    mockApi.listIndiaPlanInvoices.mockResolvedValue({ invoices: [] });

    const app = buildApp();
    let res = await request(app).get(
      '/api/india/payments/subscriptions/seats?planId=group-seat-pack',
    );
    expect(res.status).toBe(200);
    expect(mockApi.listIndiaPlanSeats).toHaveBeenCalledWith({
      db,
      userId: 'u1',
      planId: 'group-seat-pack',
      includeReleased: false,
    });

    res = await request(app)
      .post('/api/india/payments/subscriptions/seats')
      .send({
        planId: 'group-seat-pack',
        seats: [{ email: 'a@example.com' }],
        referenceId: 'order-1',
      });
    expect(res.status).toBe(200);
    expect(mockApi.allocateIndiaPlanSeats).toHaveBeenCalledWith(
      expect.objectContaining({
        db,
        userId: 'u1',
        planId: 'group-seat-pack',
        seats: [{ email: 'a@example.com' }],
        referenceId: 'order-1',
      }),
    );

    res = await request(app).post('/api/india/payments/subscriptions/seats/s1/release').send({});
    expect(res.status).toBe(200);
    expect(mockApi.releaseIndiaPlanSeat).toHaveBeenCalledWith(
      expect.objectContaining({ db, userId: 'u1', seatId: 's1' }),
    );

    res = await request(app).post('/api/india/payments/subscriptions/proration').send({
      planId: 'college-cohort-monthly',
      periodStart: '2026-12-01',
      periodEnd: '2026-12-31',
      changeAt: '2026-12-16',
      seats: 1,
    });
    expect(res.status).toBe(200);
    expect(mockApi.calculateIndiaPlanProration).toHaveBeenCalledWith({
      planId: 'college-cohort-monthly',
      periodStart: '2026-12-01',
      periodEnd: '2026-12-31',
      changeAt: '2026-12-16',
      seats: 1,
    });

    res = await request(app).get('/api/india/payments/subscriptions/invoices');
    expect(res.status).toBe(200);
    expect(mockApi.listIndiaPlanInvoices).toHaveBeenCalledWith({ db, userId: 'u1' });

    res = await request(app).post('/api/india/payments/subscriptions/invoices').send({
      planId: 'sme-monthly',
      referenceId: 'pay-1',
    });
    expect(res.status).toBe(403);

    const adminApp = buildApp({ id: 'u1', capabilities: ['access:admin'], twoFactorEnabled: true });
    res = await request(adminApp)
      .post('/api/india/payments/subscriptions/invoices')
      .send({ planId: 'sme-monthly', referenceId: 'pay-1' });
    expect(res.status).toBe(200);
    expect(mockApi.generateIndiaPlanInvoice).toHaveBeenCalledWith(
      expect.objectContaining({ db, userId: 'u1', planId: 'sme-monthly', referenceId: 'pay-1' }),
    );
  });

  it('wires connector list, status, connect, disconnect and execute routes', async () => {
    mockApi.listIndiaConnectors.mockResolvedValue({ connectors: [] });
    mockApi.getIndiaConnectorStatus.mockResolvedValue({ connector: { provider: 'razorpay' } });
    mockApi.connectIndiaConnector.mockResolvedValue({ ok: true, mode: 'mock' });
    mockApi.disconnectIndiaConnector.mockResolvedValue({ ok: true, connected: false });
    mockApi.executeIndiaConnector.mockResolvedValue({ ok: true, result: {} });
    const app = buildApp();

    let res = await request(app).get('/api/india/india-connectors');
    expect(res.status).toBe(200);
    expect(mockApi.listIndiaConnectors).toHaveBeenCalledWith({
      db,
      userId: 'u1',
      env: process.env,
    });

    res = await request(app).get('/api/india/india-connectors/razorpay/status');
    expect(res.status).toBe(200);
    expect(mockApi.getIndiaConnectorStatus).toHaveBeenCalledWith({
      db,
      userId: 'u1',
      providerId: 'razorpay',
      env: process.env,
    });

    res = await request(app)
      .post('/api/india/india-connectors/razorpay/connect')
      .send({ accountLabel: 'Shop' });
    expect(res.status).toBe(200);
    expect(mockApi.connectIndiaConnector).toHaveBeenCalledWith({
      db,
      userId: 'u1',
      providerId: 'razorpay',
      body: { accountLabel: 'Shop' },
      env: process.env,
    });

    res = await request(app).post('/api/india/india-connectors/razorpay/disconnect');
    expect(res.status).toBe(200);
    expect(mockApi.disconnectIndiaConnector).toHaveBeenCalledWith({
      db,
      userId: 'u1',
      providerId: 'razorpay',
      env: process.env,
    });

    res = await request(app)
      .post('/api/india/india-connectors/razorpay/execute')
      .send({ operation: 'create_payment_link', params: { amount: 10 } });
    expect(res.status).toBe(200);
    expect(mockApi.executeIndiaConnector).toHaveBeenCalledWith({
      db,
      userId: 'u1',
      providerId: 'razorpay',
      body: { operation: 'create_payment_link', params: { amount: 10 } },
      env: process.env,
    });
    expect(mockApi.runIndiaCreditedAction).toHaveBeenCalledWith(
      expect.objectContaining({
        db,
        userId: 'u1',
        action: 'connector.execute',
        metadata: { providerId: 'razorpay', operation: 'create_payment_link' },
        enforcement: { env: process.env },
      }),
    );
  });

  it('wires template list, get and apply routes with query filters', async () => {
    mockApi.listIndiaTemplates.mockReturnValue({ templates: [] });
    mockApi.getIndiaTemplate.mockReturnValue({ template: { id: 'sme-gst-invoice' } });
    mockApi.applyIndiaTemplate.mockResolvedValue({ ok: true, rendered: 'Invoice' });
    const app = buildApp();

    let res = await request(app).get('/api/india/templates?category=sme&role=owner&q=gst');
    expect(res.status).toBe(200);
    expect(mockApi.listIndiaTemplates).toHaveBeenCalledWith({
      category: 'sme',
      role: 'owner',
      q: 'gst',
    });

    res = await request(app).get('/api/india/templates/sme-gst-invoice');
    expect(res.status).toBe(200);
    expect(mockApi.getIndiaTemplate).toHaveBeenCalledWith('sme-gst-invoice');

    res = await request(app)
      .post('/api/india/templates/sme-gst-invoice/apply')
      .send({ fields: { businessName: 'Shree Traders' } });
    expect(res.status).toBe(200);
    expect(mockApi.applyIndiaTemplate).toHaveBeenCalledWith({
      db,
      userId: 'u1',
      templateId: 'sme-gst-invoice',
      body: { fields: { businessName: 'Shree Traders' } },
    });
    expect(mockApi.runIndiaCreditedAction).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'u1',
        action: 'template.apply',
        metadata: { templateId: 'sme-gst-invoice' },
      }),
    );
  });

  it('wires marketplace expert list, get, rate and book routes', async () => {
    mockApi.listIndiaExperts.mockResolvedValue({ experts: [] });
    mockApi.getIndiaExpert.mockResolvedValue({ expert: { id: 'ca-gst-advisor' } });
    mockApi.rateIndiaExpert.mockResolvedValue({ ok: true, expert: { id: 'ca-gst-advisor' } });
    mockApi.bookIndiaExpert.mockResolvedValue({ ok: true, booking: { id: 'b1' } });
    const app = buildApp();

    let res = await request(app).get('/api/india/marketplace/experts?role=ca-gst&q=priya');
    expect(res.status).toBe(200);
    expect(mockApi.listIndiaExperts).toHaveBeenCalledWith({
      db,
      userId: 'u1',
      role: 'ca-gst',
      q: 'priya',
    });

    res = await request(app).get('/api/india/marketplace/experts/ca-gst-advisor');
    expect(res.status).toBe(200);
    expect(mockApi.getIndiaExpert).toHaveBeenCalledWith({
      db,
      userId: 'u1',
      expertId: 'ca-gst-advisor',
    });

    res = await request(app)
      .post('/api/india/marketplace/experts/ca-gst-advisor/rate')
      .send({ rating: 5, review: 'Helpful' });
    expect(res.status).toBe(200);
    expect(mockApi.rateIndiaExpert).toHaveBeenCalledWith({
      db,
      userId: 'u1',
      expertId: 'ca-gst-advisor',
      body: { rating: 5, review: 'Helpful' },
    });

    res = await request(app)
      .post('/api/india/marketplace/experts/ca-gst-advisor/book')
      .send({ topic: 'GST filing', slot: '2026-12-24 11:00' });
    expect(res.status).toBe(200);
    expect(mockApi.bookIndiaExpert).toHaveBeenCalledWith({
      db,
      userId: 'u1',
      expertId: 'ca-gst-advisor',
      body: { topic: 'GST filing', slot: '2026-12-24 11:00' },
    });
    expect(mockApi.runIndiaCreditedAction).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'u1',
        action: 'marketplace.booking',
        metadata: { expertId: 'ca-gst-advisor' },
      }),
    );
  });

  it('maps 402/403 credit guard errors from guarded routes', async () => {
    mockApi.runIndiaCreditedAction.mockRejectedValueOnce(
      Object.assign(new Error('Not enough credits for this action'), {
        status: 402,
        details: {
          code: 'insufficient_credits',
          action: 'template.apply',
          requiredCredits: 1,
          balance: 0,
        },
      }),
    );
    mockApi.runIndiaCreditedAction.mockRejectedValueOnce(
      Object.assign(new Error('Your current plan does not include this feature'), {
        status: 403,
        details: { code: 'plan_not_eligible', action: 'marketplace.booking', plan: 'free' },
      }),
    );
    const app = buildApp();

    let res = await request(app).post('/api/india/templates/sme-gst-invoice/apply').send({});
    expect(res.status).toBe(402);
    expect(res.body).toMatchObject({
      error: 'Not enough credits for this action',
      code: 'insufficient_credits',
      action: 'template.apply',
      requiredCredits: 1,
      balance: 0,
    });

    res = await request(app).post('/api/india/marketplace/experts/ca-gst-advisor/book').send({});
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({
      code: 'plan_not_eligible',
      action: 'marketplace.booking',
      plan: 'free',
    });
  });

  it('maps CommerceError status/details and unknown errors', async () => {
    mockApi.createIndiaUpiPayment.mockRejectedValue(
      Object.assign(new Error('Missing required fields: topic'), {
        status: 400,
        details: { missing: ['topic'] },
      }),
    );
    mockApi.listIndiaExperts.mockRejectedValue(new Error('boom'));
    const app = buildApp();

    let res = await request(app).post('/api/india/payments/upi/create').send({});
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'Missing required fields: topic', missing: ['topic'] });

    res = await request(app).get('/api/india/marketplace/experts');
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'boom' });
  });

  it('handles missing JSON bodies without throwing', async () => {
    mockApi.applyIndiaTemplate.mockResolvedValue({ ok: true });
    mockApi.bookIndiaExpert.mockResolvedValue({ ok: true });
    const app = buildApp();

    let res = await request(app).post('/api/india/templates/sme-gst-invoice/apply');
    expect(res.status).toBe(200);
    expect(mockApi.applyIndiaTemplate).toHaveBeenCalledWith({
      db,
      userId: 'u1',
      templateId: 'sme-gst-invoice',
      body: {},
    });

    res = await request(app).post('/api/india/marketplace/experts/ca-gst-advisor/book');
    expect(res.status).toBe(200);
    expect(mockApi.bookIndiaExpert).toHaveBeenCalledWith({
      db,
      userId: 'u1',
      expertId: 'ca-gst-advisor',
      body: {},
    });
  });

  it('validates admin target userId and passes partial refund amounts', async () => {
    mockApi.reverseIndiaPaymentCredits.mockResolvedValue({
      ok: true,
      partial: true,
      payment: { id: 'p1', status: 'partially_refunded' },
      revokedGrantIds: [],
      reversedReferralIds: [],
      reversedCredits: 100,
      balance: -50,
      debt: true,
    });
    const adminApp = buildApp({ id: 'u1', capabilities: ['access:admin'], twoFactorEnabled: true });
    let res = await request(adminApp)
      .post('/api/india/payments/refunds')
      .send({ userId: 'not-a-user-id', paymentId: 'p1' });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/valid user id/i);

    const target = '507f1f77bcf86cd799439012';
    res = await request(adminApp)
      .post('/api/india/payments/refunds')
      .send({ userId: target, paymentId: 'p1', amountInr: 50, reason: 'partial' });
    expect(res.status).toBe(200);
    expect(mockApi.reverseIndiaPaymentCredits).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: target,
        paymentId: 'p1',
        amountInr: 50,
        reason: 'partial',
      }),
    );
  });

  it('keeps billing list endpoints caller-scoped unless an admin targets a validated userId', async () => {
    const target = '507f1f77bcf86cd799439012';
    const originalGetUserById = db.getUserById;
    db.getUserById = jest.fn(async (id) => (id === target ? { _id: target } : null));
    mockApi.listIndiaPaymentTransactions.mockResolvedValue({ transactions: [] });
    mockApi.getIndiaPaymentCredits.mockResolvedValue({ balance: 0 });
    mockApi.listReferrals.mockResolvedValue({ referrals: [] });
    mockApi.listIndiaPlanSubscriptions.mockResolvedValue({ subscriptions: [] });
    mockApi.listIndiaPlanSeats.mockResolvedValue({ seats: [] });
    mockApi.listIndiaPlanInvoices.mockResolvedValue({ invoices: [] });
    const userApp = buildApp();
    const adminNoMfa = buildApp({
      id: 'admin',
      capabilities: ['access:admin'],
      twoFactorEnabled: false,
    });
    const adminApp = buildApp({
      id: 'admin',
      capabilities: ['access:admin'],
      twoFactorEnabled: true,
    });

    let res = await request(userApp).get(`/api/india/payments/transactions?userId=${target}`);
    expect(res.status).toBe(403);
    expect(mockApi.listIndiaPaymentTransactions).not.toHaveBeenCalled();

    res = await request(adminNoMfa).get(`/api/india/payments/subscriptions?userId=${target}`);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('mfa_required');

    res = await request(adminApp).get('/api/india/payments/transactions?userId=not-an-id');
    expect(res.status).toBe(400);

    res = await request(adminApp).get(
      '/api/india/payments/transactions?userId=507f1f77bcf86cd799439099',
    );
    expect(res.status).toBe(404);
    expect(mockApi.listIndiaPaymentTransactions).not.toHaveBeenCalled();

    res = await request(adminApp).get(`/api/india/payments/transactions?userId=${target}`);
    expect(res.status).toBe(200);
    expect(mockApi.listIndiaPaymentTransactions).toHaveBeenLastCalledWith({
      db,
      userId: target,
    });

    res = await request(adminApp).get(`/api/india/payments/credits?userId=${target}`);
    expect(res.status).toBe(200);
    expect(mockApi.getIndiaPaymentCredits).toHaveBeenLastCalledWith({ db, userId: target });

    res = await request(adminApp).get(`/api/india/payments/referrals?userId=${target}`);
    expect(res.status).toBe(200);
    expect(mockApi.listReferrals).toHaveBeenLastCalledWith({
      db,
      userId: target,
      env: process.env,
    });

    res = await request(adminApp).get(`/api/india/payments/subscriptions?userId=${target}`);
    expect(res.status).toBe(200);
    expect(mockApi.listIndiaPlanSubscriptions).toHaveBeenLastCalledWith({
      db,
      userId: target,
    });

    res = await request(adminApp).get(
      `/api/india/payments/subscriptions/seats?userId=${target}&planId=group-seat-pack`,
    );
    expect(res.status).toBe(200);
    expect(mockApi.listIndiaPlanSeats).toHaveBeenLastCalledWith({
      db,
      userId: target,
      planId: 'group-seat-pack',
      includeReleased: false,
    });

    res = await request(adminApp).get(
      `/api/india/payments/subscriptions/invoices?userId=${target}`,
    );
    expect(res.status).toBe(200);
    expect(mockApi.listIndiaPlanInvoices).toHaveBeenLastCalledWith({ db, userId: target });

    // Without ?userId the endpoint remains the caller's own data (no admin needed).
    res = await request(userApp).get('/api/india/payments/transactions');
    expect(res.status).toBe(200);
    expect(mockApi.listIndiaPaymentTransactions).toHaveBeenLastCalledWith({
      db,
      userId: 'u1',
    });
    expect(db.getUserById).toHaveBeenCalledWith(target, '_id');

    if (originalGetUserById === undefined) {
      delete db.getUserById;
    } else {
      db.getUserById = originalGetUserById;
    }
  });
});
