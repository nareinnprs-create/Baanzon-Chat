jest.mock('~/server/middleware/requireJwtAuth', () => (req, _res, next) => {
  req.user = { id: 'u1' };
  next();
});

jest.mock('~/models', () => ({}));

jest.mock('~/server/services/billing/usage', () => ({
  setSubscription: jest.fn(),
  setCancelAtPeriodEnd: jest.fn(),
  grantPack: jest.fn(),
  revokePack: jest.fn(),
}));

jest.mock('~/db/models', () => ({
  BillingPayment: { findOne: jest.fn() },
  BillingWebhookEvent: {
    create: jest.fn(),
    findOne: jest.fn(),
    updateOne: jest.fn(),
    deleteOne: jest.fn(),
  },
}));

const express = require('express');
const request = require('supertest');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const usage = require('~/server/services/billing/usage');
const { BillingPayment, BillingWebhookEvent } = require('~/db/models');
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
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const publicJwk = {
    ...publicKey.export({ format: 'jwk' }),
    kid: 'test-key',
    alg: 'RS256',
    use: 'sig',
  };
  const originalFetch = global.fetch;
  const eventRows = new Map();

  beforeEach(() => {
    jest.clearAllMocks();
    eventRows.clear();
    process.env.PLAY_RTDN_TOKEN = token;
    delete process.env.PLAY_RTDN_OIDC_AUDIENCE;
    delete process.env.PLAY_RTDN_SERVICE_ACCOUNT_EMAIL;
    BillingWebhookEvent.create.mockImplementation(async (doc) => {
      if (eventRows.has(doc.eventId)) {
        throw Object.assign(new Error('E11000 duplicate key'), { code: 11000 });
      }
      const row = { _id: `evt-${doc.eventId}`, ...doc };
      eventRows.set(doc.eventId, row);
      return row;
    });
    BillingWebhookEvent.findOne.mockImplementation(
      async (query) => eventRows.get(query?.eventId) || null,
    );
    BillingWebhookEvent.updateOne.mockImplementation(async (query, update) => {
      const row = eventRows.get(query?.eventId);
      if (row) Object.assign(row, update?.$set || {});
      return { modifiedCount: row ? 1 : 0 };
    });
    BillingWebhookEvent.deleteOne.mockImplementation(async (query) => {
      const deleted = eventRows.delete(query?.eventId);
      return { deletedCount: deleted ? 1 : 0 };
    });
  });

  afterEach(() => {
    delete process.env.PLAY_RTDN_TOKEN;
    delete process.env.PLAY_RTDN_OIDC_AUDIENCE;
    delete process.env.PLAY_RTDN_SERVICE_ACCOUNT_EMAIL;
    process.env.NODE_ENV = 'test';
    global.fetch = originalFetch;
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

  it('does not accept the shared-secret fallback in production', async () => {
    process.env.NODE_ENV = 'production';
    const res = await request(app())
      .post(`/rtdn?token=${token}`)
      .send(pushBody({ subscriptionNotification: { purchaseToken, notificationType: 2 } }));
    expect(res.status).toBe(503);
    expect(BillingPayment.findOne).not.toHaveBeenCalled();
  });

  it('rejects an invalid Google OIDC token', async () => {
    process.env.PLAY_RTDN_OIDC_AUDIENCE = 'https://baanzon.example/api/billing/play/rtdn';
    const res = await request(app())
      .post('/rtdn')
      .set('Authorization', 'Bearer not-a-jwt')
      .send(pushBody({ subscriptionNotification: { purchaseToken, notificationType: 2 } }));
    expect(res.status).toBe(401);
  });

  it('accepts a valid Google OIDC token', async () => {
    process.env.PLAY_RTDN_OIDC_AUDIENCE = 'https://baanzon.example/api/billing/play/rtdn';
    process.env.PLAY_RTDN_SERVICE_ACCOUNT_EMAIL = 'pubsub@baanzon.iam.gserviceaccount.com';
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ keys: [publicJwk] }),
      headers: { get: () => 'max-age=3600' },
    });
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
    const oidcToken = jwt.sign(
      {
        iss: 'https://accounts.google.com',
        aud: process.env.PLAY_RTDN_OIDC_AUDIENCE,
        email: process.env.PLAY_RTDN_SERVICE_ACCOUNT_EMAIL,
        email_verified: true,
      },
      privateKey,
      { algorithm: 'RS256', keyid: 'test-key', expiresIn: '5m' },
    );
    const res = await request(app())
      .post('/rtdn')
      .set('Authorization', `Bearer ${oidcToken}`)
      .send(pushBody({ subscriptionNotification: { purchaseToken, notificationType: 2 } }));
    expect(res.status).toBe(200);
    expect(res.body.kind).toBe('renewed');
    expect(usage.setSubscription).toHaveBeenCalledWith('u1', 'pro', 'active', 'pro');
  });

  it('marks cancel-at-period-end on cancellation without downgrading yet', async () => {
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
    expect(usage.setCancelAtPeriodEnd).toHaveBeenCalledWith('u1', true);
    expect(usage.setSubscription).not.toHaveBeenCalledWith('u1', 'free', 'canceled');
  });

  it('handles pending cancellation the same way', async () => {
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
      .send(pushBody({ subscriptionNotification: { purchaseToken, notificationType: 20 } }));
    expect(res.status).toBe(200);
    expect(res.body.kind).toBe('pending_canceled');
    expect(usage.setCancelAtPeriodEnd).toHaveBeenCalledWith('u1', true);
  });

  it('downgrades on expiry', async () => {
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
      .send(pushBody({ subscriptionNotification: { purchaseToken, notificationType: 13 } }));
    expect(res.status).toBe(200);
    expect(res.body.kind).toBe('expired');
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

  it('claws back pack credits on a voided pack purchase', async () => {
    const payment = {
      userId: 'u1',
      kind: 'pack',
      pack: 'pro_pack',
      productId: 'baanzon_pack_pro',
      status: 'paid',
      save: jest.fn().mockResolvedValue(undefined),
    };
    BillingPayment.findOne.mockReturnValue({
      sort: jest.fn().mockResolvedValue(payment),
    });
    const res = await request(app())
      .post(`/rtdn?token=${token}`)
      .send(pushBody({ voidedPurchaseNotification: { purchaseToken } }));
    expect(res.status).toBe(200);
    expect(usage.revokePack).toHaveBeenCalledWith('u1', 500);
    expect(usage.setSubscription).not.toHaveBeenCalled();
    expect(payment.status).toBe('revoked');
  });

  it('does not claw back the same voided pack twice', async () => {
    const payment = {
      userId: 'u1',
      kind: 'pack',
      pack: 'lite_pack',
      status: 'revoked',
      save: jest.fn().mockResolvedValue(undefined),
    };
    BillingPayment.findOne.mockReturnValue({
      sort: jest.fn().mockResolvedValue(payment),
    });
    const res = await request(app())
      .post(`/rtdn?token=${token}`)
      .send(pushBody({ voidedPurchaseNotification: { purchaseToken } }));
    expect(res.status).toBe(200);
    expect(usage.revokePack).not.toHaveBeenCalled();
  });

  it('looks the payment up by the hashed token', async () => {
    BillingPayment.findOne.mockResolvedValue(null);
    await request(app())
      .post(`/rtdn?token=${token}`)
      .send(pushBody({ subscriptionNotification: { purchaseToken, notificationType: 2 } }));
    expect(BillingPayment.findOne).toHaveBeenCalledWith({ tokenHash });
  });

  it('dedupes a replayed Pub/Sub message id', async () => {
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
    const body = {
      message: {
        messageId: 'pubsub-msg-1',
        data: Buffer.from(
          JSON.stringify({ subscriptionNotification: { purchaseToken, notificationType: 2 } }),
        ).toString('base64'),
      },
    };
    let res = await request(app()).post(`/rtdn?token=${token}`).send(body);
    expect(res.status).toBe(200);
    expect(res.body.kind).toBe('renewed');
    expect(usage.setSubscription).toHaveBeenCalledTimes(1);

    res = await request(app()).post(`/rtdn?token=${token}`).send(body);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ received: true, duplicate: true });
    expect(usage.setSubscription).toHaveBeenCalledTimes(1);
  });
});
