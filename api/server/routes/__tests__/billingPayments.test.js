jest.mock('~/server/middleware/requireJwtAuth', () => (req, _res, next) => {
  req.user = {
    id: 'u1',
    email: 'u1@example.com',
    role: req.headers['x-role'] || 'USER',
  };
  next();
});

jest.mock('~/server/middleware/roles/capabilities', () => ({
  requireCapability: () => (req, res, next) => {
    if (req.user?.role !== 'ADMIN') {
      return res.status(403).json({ message: 'Forbidden' });
    }
    return next();
  },
}));

jest.mock('@librechat/data-schemas', () => ({
  SystemCapabilities: { ACCESS_ADMIN: 'access:admin' },
}));

jest.mock('~/server/services/billing/usage', () => ({
  setSubscriptionId: jest.fn(),
  setSubscription: jest.fn(),
  grantPack: jest.fn(),
  revokePack: jest.fn(),
  summary: jest.fn(() => jest.fn()),
}));

jest.mock('~/server/services/billing/student', () => ({
  status: jest.fn(),
}));

jest.mock('~/db/models', () => ({
  BillingPayment: {
    create: jest.fn(),
    findOne: jest.fn(),
    updateOne: jest.fn(),
    deleteOne: jest.fn(),
    find: jest.fn(),
  },
}));

const express = require('express');
const request = require('supertest');
const crypto = require('crypto');
const usage = require('~/server/services/billing/usage');
const { BillingPayment } = require('~/db/models');
const { PACKS, PRODUCTS } = require('~/server/services/billing/catalog');
const router = require('../billing-payments');

const SECRET = `whsec_${Buffer.from('test-dodo-webhook-secret').toString('base64')}`;

function buildApp() {
  const app = express();
  // Mirrors api/server/index.js: raw parser mounted before the global JSON parser.
  app.use('/api/billing/webhook', express.raw({ type: '*/*', limit: '256kb' }));
  app.use(express.json());
  app.use('/api/billing', router);
  return app;
}

function signHeaders(raw, { id = 'evt_1', ts = Math.floor(Date.now() / 1000) } = {}) {
  const key = Buffer.from(SECRET.slice(6), 'base64');
  const sig = crypto
    .createHmac('sha256', key)
    .update(`${id}.${ts}.`)
    .update(raw)
    .digest('base64');
  return {
    'webhook-id': id,
    'webhook-timestamp': String(ts),
    'webhook-signature': `v1,${sig}`,
    'content-type': 'application/json',
  };
}

function packEvent(overrides = {}) {
  return {
    id: 'evt_1',
    type: 'payment.succeeded',
    data: {
      payment_id: 'pay_1',
      product_id: PACKS.pro_pack.dodoProductId,
      total_amount: 199,
      currency: 'INR',
      customer: { email: 'u1@example.com' },
      metadata: { userId: 'u1', pack: 'pro_pack' },
      ...overrides,
    },
  };
}

describe('Dodo billing webhook and admin routes', () => {
  const originalFetch = global.fetch;
  const originalSecret = process.env.DODO_WEBHOOK_SECRET;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.DODO_WEBHOOK_SECRET = SECRET;
    BillingPayment.create.mockImplementation(async (doc) => ({ _id: 'row1', ...doc }));
    BillingPayment.findOne.mockResolvedValue(null);
    BillingPayment.updateOne.mockResolvedValue({ modifiedCount: 1 });
    BillingPayment.deleteOne.mockResolvedValue({ deletedCount: 1 });
    BillingPayment.find.mockImplementation((query) => ({
      sort: () => ({
        limit: () => ({
          lean: async () => (query?.source === 'play' ? [] : []),
        }),
      }),
    }));
    usage.grantPack.mockResolvedValue(undefined);
    usage.revokePack.mockResolvedValue(undefined);
    usage.setSubscription.mockResolvedValue(undefined);
    usage.setSubscriptionId.mockResolvedValue(undefined);
  });

  afterEach(() => {
    process.env.DODO_WEBHOOK_SECRET = originalSecret;
    global.fetch = originalFetch;
  });

  it('verifies the signature over the raw bytes and grants the pack', async () => {
    // Deliberately non-canonical whitespace so a re-serialized body would not match.
    const raw = `{\n  "id": "evt_1",\n  "type": "payment.succeeded",\n  "data": ${JSON.stringify(
      packEvent().data,
    )}\n}`;
    const res = await request(buildApp())
      .post('/api/billing/webhook')
      .set(signHeaders(raw))
      .send(raw);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ received: true, pack: 'pro_pack' });
    expect(BillingPayment.create).toHaveBeenCalledWith(
      expect.objectContaining({
        source: 'dodo',
        userId: 'u1',
        externalId: 'pay_1',
        kind: 'pack',
        pack: 'pro_pack',
        amount: 199,
        currency: 'INR',
        status: 'paid',
      }),
    );
    expect(usage.grantPack).toHaveBeenCalledWith('u1', 500, 30);
  });

  it('rejects a bad signature and a missing secret', async () => {
    const raw = JSON.stringify(packEvent());
    const headers = signHeaders(raw);
    headers['webhook-signature'] = 'v1,AAAA';

    let res = await request(buildApp())
      .post('/api/billing/webhook')
      .set(headers)
      .send(raw);
    expect(res.status).toBe(401);
    expect(usage.grantPack).not.toHaveBeenCalled();

    delete process.env.DODO_WEBHOOK_SECRET;
    res = await request(buildApp())
      .post('/api/billing/webhook')
      .set(signHeaders(raw))
      .send(raw);
    expect(res.status).toBe(503);
    expect(usage.grantPack).not.toHaveBeenCalled();
  });

  it('dedupes a redelivered payment.succeeded event', async () => {
    const raw = JSON.stringify(packEvent({ payment_id: 'pay_dup' }));
    const headers = signHeaders(raw, { id: 'evt_dup' });
    BillingPayment.create
      .mockResolvedValueOnce({ _id: 'row1', externalId: 'pay_dup' })
      .mockRejectedValueOnce(Object.assign(new Error('E11000 duplicate key'), { code: 11000 }));

    let res = await request(buildApp()).post('/api/billing/webhook').set(headers).send(raw);
    expect(res.status).toBe(200);
    expect(res.body.pack).toBe('pro_pack');

    res = await request(buildApp()).post('/api/billing/webhook').set(headers).send(raw);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ received: true, duplicate: true, pack: 'pro_pack' });
    expect(usage.grantPack).toHaveBeenCalledTimes(1);
  });

  it('claws back pack credits on refund and dispute events', async () => {
    BillingPayment.findOne.mockResolvedValue({
      source: 'dodo',
      externalId: 'pay_ref',
      status: 'paid',
      kind: 'pack',
      pack: 'pro_pack',
      productId: PACKS.pro_pack.dodoProductId,
    });
    const refundRaw = JSON.stringify({
      id: 'evt_ref',
      type: 'refund.succeeded',
      data: {
        payment_id: 'pay_ref',
        product_id: PACKS.pro_pack.dodoProductId,
        metadata: { userId: 'u1', pack: 'pro_pack' },
      },
    });
    let res = await request(buildApp())
      .post('/api/billing/webhook')
      .set(signHeaders(refundRaw, { id: 'evt_ref' }))
      .send(refundRaw);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ received: true, refunded: 'pro_pack' });
    expect(usage.revokePack).toHaveBeenCalledWith('u1', 500);
    expect(usage.setSubscription).not.toHaveBeenCalled();
    expect(BillingPayment.updateOne).toHaveBeenCalledWith(
      { source: 'dodo', externalId: 'pay_ref' },
      { $set: { status: 'revoked' } },
    );

    usage.revokePack.mockClear();
    BillingPayment.findOne.mockResolvedValue({
      source: 'dodo',
      externalId: 'pay_dispute',
      status: 'paid',
      kind: 'pack',
      pack: 'lite_pack',
      productId: PACKS.lite_pack.dodoProductId,
    });
    const disputeRaw = JSON.stringify({
      id: 'evt_dispute',
      type: 'dispute.opened',
      data: {
        payment_id: 'pay_dispute',
        product_id: PACKS.lite_pack.dodoProductId,
        metadata: { userId: 'u1' },
      },
    });
    res = await request(buildApp())
      .post('/api/billing/webhook')
      .set(signHeaders(disputeRaw, { id: 'evt_dispute' }))
      .send(disputeRaw);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ received: true, refunded: 'lite_pack' });
    expect(usage.revokePack).toHaveBeenCalledWith('u1', 200);
  });

  it('keeps plan refund behavior and ignores duplicate revoked refunds', async () => {
    BillingPayment.findOne.mockResolvedValue(null);
    const raw = JSON.stringify({
      id: 'evt_plan_refund',
      type: 'refund.succeeded',
      data: {
        payment_id: 'pay_plan',
        product_id: PRODUCTS.pro.dodoProductId,
        metadata: { userId: 'u1', tier: 'pro' },
      },
    });
    const res = await request(buildApp())
      .post('/api/billing/webhook')
      .set(signHeaders(raw, { id: 'evt_plan_refund' }))
      .send(raw);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ received: true, refunded: 'pro' });
    expect(usage.setSubscription).toHaveBeenCalledWith('u1', 'free', 'canceled');
    expect(usage.revokePack).not.toHaveBeenCalled();

    BillingPayment.findOne.mockResolvedValue({
      source: 'dodo',
      externalId: 'pay_ref',
      status: 'revoked',
      kind: 'pack',
      pack: 'pro_pack',
    });
    const duplicateRaw = JSON.stringify({
      id: 'evt_ref_again',
      type: 'refund.succeeded',
      data: {
        payment_id: 'pay_ref',
        metadata: { userId: 'u1', pack: 'pro_pack' },
      },
    });
    const duplicate = await request(buildApp())
      .post('/api/billing/webhook')
      .set(signHeaders(duplicateRaw, { id: 'evt_ref_again' }))
      .send(duplicateRaw);
    expect(duplicate.status).toBe(200);
    expect(duplicate.body.duplicate).toBe(true);
    expect(usage.revokePack).not.toHaveBeenCalled();
  });

  it('records Dodo paid events so /invoices includes them', async () => {
    const rows = [];
    BillingPayment.create.mockImplementation(async (doc) => {
      const row = {
        _id: 'row_inv',
        createdAt: new Date('2026-12-27T00:00:00.000Z'),
        ...doc,
      };
      rows.push(row);
      return row;
    });
    BillingPayment.find.mockImplementation((query) => ({
      sort: () => ({
        limit: () => ({
          lean: async () =>
            query?.source === 'play'
              ? []
              : rows.filter((row) => String(row.userId) === String(query?.userId)),
        }),
      }),
    }));

    const raw = JSON.stringify(packEvent({ payment_id: 'pay_inv' }));
    const webhook = await request(buildApp())
      .post('/api/billing/webhook')
      .set(signHeaders(raw))
      .send(raw);
    expect(webhook.status).toBe(200);

    const res = await request(buildApp()).get('/api/billing/invoices');
    expect(res.status).toBe(200);
    expect(res.body.invoices).toHaveLength(1);
    expect(res.body.invoices[0]).toMatchObject({
      source: 'dodo',
      product: 'pro_pack',
      pack: 'pro_pack',
      kind: 'pack',
      amount: 199,
      currency: 'INR',
      status: 'paid',
      externalId: 'pay_inv',
    });
  });

  it('cleans up the payment reservation when granting fails', async () => {
    usage.grantPack.mockRejectedValueOnce(new Error('grant failed'));
    const raw = JSON.stringify(packEvent({ payment_id: 'pay_fail' }));
    const res = await request(buildApp())
      .post('/api/billing/webhook')
      .set(signHeaders(raw))
      .send(raw);
    expect(res.status).toBe(500);
    expect(BillingPayment.deleteOne).toHaveBeenCalledWith({ _id: 'row1' });
  });

  it('requires the admin capability for billing admin routes', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ items: [] }),
    });

    let res = await request(buildApp()).get('/api/billing/admin/recent-dodo');
    expect(res.status).toBe(403);
    expect(global.fetch).not.toHaveBeenCalled();

    res = await request(buildApp())
      .get('/api/billing/admin/recent-dodo')
      .set('x-role', 'ADMIN');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ items: [], playItems: [] });

    res = await request(buildApp())
      .post('/api/billing/admin/apply-payment')
      .send({ paymentId: 'pay_1' });
    expect(res.status).toBe(403);
  });

  it('makes admin apply-payment idempotent', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        payment_id: 'pay_apply',
        status: 'succeeded',
        product_id: PACKS.pro_pack.dodoProductId,
        total_amount: 199,
        currency: 'INR',
        customer: { email: 'u1@example.com' },
        metadata: { userId: 'u1', pack: 'pro_pack' },
      }),
    });
    BillingPayment.create.mockRejectedValueOnce(
      Object.assign(new Error('duplicate'), { code: 11000 }),
    );
    const res = await request(buildApp())
      .post('/api/billing/admin/apply-payment')
      .set('x-role', 'ADMIN')
      .send({ paymentId: 'pay_apply' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      applied: 'pack',
      pack: 'pro_pack',
      credits: 500,
      userId: 'u1',
      idempotent: true,
    });
    expect(usage.grantPack).not.toHaveBeenCalled();
  });
});
