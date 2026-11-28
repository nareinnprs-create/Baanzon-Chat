jest.mock('~/server/middleware/requireJwtAuth', () => (req, _res, next) => {
  req.user = { id: 'u1' };
  next();
});

jest.mock('~/models', () => ({}));

jest.mock('~/server/services/billing/usage', () => ({
  setSubscription: jest.fn(),
  grantPack: jest.fn(),
}));

jest.mock('~/db/models', () => ({
  BillingPayment: { findOne: jest.fn() },
}));

const express = require('express');
const request = require('supertest');
const crypto = require('crypto');
const usage = require('~/server/services/billing/usage');
const { BillingPayment } = require('~/db/models');
const router = require('../billing-play');

function app() {
  const instance = express();
  instance.use(express.json());
  instance.use('/', router);
  return instance;
}

function pushBody(payload) {
  return { message: { data: Buffer.from(JSON.stringify(payload)).toString('base64') } };
}

describe('Play RTDN', () => {
  const token = 'rtdn-secret';
  const purchaseToken = 'play-token-123';
  const tokenHash = crypto.createHash('sha256').update(purchaseToken).digest('hex');

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.PLAY_RTDN_TOKEN = token;
  });

  afterEach(() => {
    delete process.env.PLAY_RTDN_TOKEN;
  });

  it('fails closed when the shared secret is not configured', async () => {
    delete process.env.PLAY_RTDN_TOKEN;
    const res = await request(app()).post('/rtdn').send({});
    expect(res.status).toBe(503);
  });

  it('rejects a bad token', async () => {
    const res = await request(app()).post('/rtdn').set('x-rtdn-token', 'nope').send({});
    expect(res.status).toBe(401);
  });

  it('downgrades on cancellation', async () => {
    BillingPayment.findOne.mockReturnValue({
      sort: jest.fn().mockResolvedValue({
        userId: 'u1',
        tier: 'pro',
        product: 'pro',
        kind: 'subscription',
        status: 'paid',
        save: jest.fn().mockResolvedValue(undefined),
      }),
    });
    const res = await request(app())
      .post(`/rtdn?token=${token}`)
      .send(pushBody({ subscriptionNotification: { purchaseToken, notificationType: 3 } }));
    expect(res.status).toBe(200);
    expect(res.body.kind).toBe('canceled');
    expect(usage.setSubscription).toHaveBeenCalledWith('u1', 'free', 'canceled');
  });

  it('keeps the plan active on renewal', async () => {
    BillingPayment.findOne.mockReturnValue({
      sort: jest.fn().mockResolvedValue({
        userId: 'u1',
        tier: 'pro',
        product: 'pro_student',
        kind: 'subscription',
        status: 'paid',
        save: jest.fn().mockResolvedValue(undefined),
      }),
    });
    const res = await request(app())
      .post(`/rtdn?token=${token}`)
      .send(pushBody({ subscriptionNotification: { purchaseToken, notificationType: 2 } }));
    expect(res.status).toBe(200);
    expect(usage.setSubscription).toHaveBeenCalledWith('u1', 'pro', 'active', 'pro_student');
  });

  it('ignores an unknown purchase token without failing the push', async () => {
    BillingPayment.findOne.mockReturnValue({ sort: jest.fn().mockResolvedValue(null) });
    const res = await request(app())
      .post(`/rtdn?token=${token}`)
      .send(pushBody({ subscriptionNotification: { purchaseToken, notificationType: 3 } }));
    expect(res.status).toBe(200);
    expect(res.body.ignored).toBe('unknown purchase token');
    expect(usage.setSubscription).not.toHaveBeenCalled();
  });

  it('revokes on a voided purchase', async () => {
    BillingPayment.findOne.mockReturnValue({
      sort: jest.fn().mockResolvedValue({
        userId: 'u1',
        tier: 'pro',
        kind: 'subscription',
        status: 'paid',
        save: jest.fn().mockResolvedValue(undefined),
      }),
    });
    const res = await request(app())
      .post(`/rtdn?token=${token}`)
      .send(pushBody({ voidedPurchaseNotification: { purchaseToken } }));
    expect(res.status).toBe(200);
    expect(usage.setSubscription).toHaveBeenCalledWith('u1', 'free', 'canceled');
  });

  it('looks the payment up by the hashed token', async () => {
    BillingPayment.findOne.mockResolvedValue(null);
    await request(app())
      .post(`/rtdn?token=${token}`)
      .send(pushBody({ subscriptionNotification: { purchaseToken, notificationType: 2 } }));
    expect(BillingPayment.findOne).toHaveBeenCalledWith({ tokenHash });
  });
});
