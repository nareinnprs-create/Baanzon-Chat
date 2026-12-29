jest.mock('~/server/middleware/requireJwtAuth', () => (req, _res, next) => {
  req.user = { id: 'u1', email: 'u1@example.com' };
  next();
});

jest.mock('~/models', () => ({}));

jest.mock('~/server/services/billing/usage', () => ({
  grantPack: jest.fn(),
  setSubscription: jest.fn(),
  revokePack: jest.fn(),
}));

jest.mock('~/server/services/billing/student', () => ({
  status: jest.fn().mockResolvedValue({ status: 'verified' }),
}));

jest.mock('~/db/models', () => ({
  BillingPayment: {
    findOne: jest.fn(),
    create: jest.fn(),
    updateOne: jest.fn(),
    deleteOne: jest.fn(),
  },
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
const usage = require('~/server/services/billing/usage');
const { BillingPayment } = require('~/db/models');
const router = require('../billing-play');

const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON = JSON.stringify({
  client_email: 'play@test.iam.gserviceaccount.com',
  private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
});

function app() {
  const instance = express();
  instance.use(express.json());
  instance.use('/', router);
  return instance;
}

const PACK_PRODUCT = 'baanzon_pack_pro';

function installGoogleFetch(orderId = 'GPA.ORDER-1') {
  const calls = { publisherGets: 0 };
  global.fetch = jest.fn(async (url, _options = {}) => {
    const target = String(url);
    if (target.includes('oauth2.googleapis.com')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ access_token: 'play-access-token', expires_in: 3600 }),
      };
    }
    if (target.includes(':acknowledge')) {
      return { ok: true, status: 204, json: async () => ({}) };
    }
    calls.publisherGets += 1;
    return {
      ok: true,
      status: 200,
      json: async () => ({
        purchaseState: 0,
        orderId,
        acknowledgementState: 0,
      }),
    };
  });
  return calls;
}

function createdDoc(doc, id = 'pay1') {
  return { _id: id, ...doc };
}

describe('Play verify idempotency', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
    BillingPayment.findOne.mockResolvedValue(null);
    BillingPayment.deleteOne.mockResolvedValue({ deletedCount: 1 });
    BillingPayment.updateOne.mockResolvedValue({ modifiedCount: 1 });
    BillingPayment.create.mockImplementation(async (doc) => createdDoc(doc));
    usage.grantPack.mockResolvedValue(undefined);
    usage.setSubscription.mockResolvedValue(undefined);
    installGoogleFetch();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('records the payment before granting on first verification', async () => {
    const res = await request(app())
      .post('/verify')
      .send({ purchaseToken: 'token-1', productId: PACK_PRODUCT });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      verified: true,
      acknowledged: true,
      kind: 'pack',
      pack: 'pro_pack',
      credits: 500,
      orderId: 'GPA.ORDER-1',
    });
    expect(BillingPayment.create).toHaveBeenCalledWith(
      expect.objectContaining({
        source: 'play',
        userId: 'u1',
        externalId: 'GPA.ORDER-1',
        productId: PACK_PRODUCT,
        pack: 'pro_pack',
        kind: 'pack',
        status: 'pending',
      }),
    );
    expect(usage.grantPack).toHaveBeenCalledTimes(1);
    expect(usage.grantPack).toHaveBeenCalledWith('u1', 500, 30, 'play:GPA.ORDER-1');
    expect(BillingPayment.create.mock.invocationCallOrder[0]).toBeLessThan(
      usage.grantPack.mock.invocationCallOrder[0],
    );
    expect(BillingPayment.updateOne).toHaveBeenCalledWith(
      { _id: 'pay1' },
      { $set: { status: 'paid', acknowledgedAt: expect.any(Date) } },
    );
  });

  it('returns the same result for a replayed purchase token without granting again', async () => {
    const calls = installGoogleFetch();
    const first = await request(app())
      .post('/verify')
      .send({ purchaseToken: 'token-replay', productId: PACK_PRODUCT });
    expect(first.status).toBe(200);
    expect(usage.grantPack).toHaveBeenCalledTimes(1);
    expect(calls.publisherGets).toBe(1);

    const stored = createdDoc(BillingPayment.create.mock.calls[0][0]);
    stored.status = 'paid';
    BillingPayment.findOne.mockResolvedValue(stored);

    const replay = await request(app())
      .post('/verify')
      .send({ purchaseToken: 'token-replay', productId: PACK_PRODUCT });

    expect(replay.status).toBe(200);
    expect(replay.body).toMatchObject({
      verified: true,
      idempotent: true,
      kind: 'pack',
      pack: 'pro_pack',
      credits: 500,
      orderId: 'GPA.ORDER-1',
    });
    expect(usage.grantPack).toHaveBeenCalledTimes(1);
    expect(BillingPayment.create).toHaveBeenCalledTimes(1);
    expect(calls.publisherGets).toBe(1);
  });

  it('treats a duplicate order from a second token as idempotent success', async () => {
    const first = await request(app())
      .post('/verify')
      .send({ purchaseToken: 'token-a', productId: PACK_PRODUCT });
    expect(first.status).toBe(200);
    const existing = createdDoc(BillingPayment.create.mock.calls[0][0]);
    existing.status = 'paid';

    BillingPayment.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce(existing);
    BillingPayment.create.mockRejectedValueOnce(
      Object.assign(new Error('E11000 duplicate key'), { code: 11000 }),
    );

    const duplicate = await request(app())
      .post('/verify')
      .send({ purchaseToken: 'token-b', productId: PACK_PRODUCT });

    expect(duplicate.status).toBe(200);
    expect(duplicate.body).toMatchObject({
      verified: true,
      idempotent: true,
      pack: 'pro_pack',
      credits: 500,
      orderId: 'GPA.ORDER-1',
    });
    expect(usage.grantPack).toHaveBeenCalledTimes(1);
    expect(BillingPayment.create).toHaveBeenCalledTimes(2);
  });

  it('cleans up the reservation when granting fails and allows a retry', async () => {
    usage.grantPack.mockRejectedValueOnce(new Error('usage store unavailable'));

    const failed = await request(app())
      .post('/verify')
      .send({ purchaseToken: 'token-fail', productId: PACK_PRODUCT });

    expect(failed.status).toBe(500);
    expect(usage.grantPack).toHaveBeenCalledTimes(1);
    expect(BillingPayment.deleteOne).toHaveBeenCalledWith({ _id: 'pay1' });
    expect(usage.setSubscription).not.toHaveBeenCalled();

    const retry = await request(app())
      .post('/verify')
      .send({ purchaseToken: 'token-fail', productId: PACK_PRODUCT });
    expect(retry.status).toBe(200);
    expect(usage.grantPack).toHaveBeenCalledTimes(2);
    expect(usage.grantPack.mock.calls[0][3]).toBe(usage.grantPack.mock.calls[1][3]);
  });

  it('resumes a pending/processing reservation left by a crash without re-verifying', async () => {
    const calls = installGoogleFetch();
    BillingPayment.findOne.mockResolvedValue({
      _id: 'pay-stuck',
      source: 'play',
      userId: 'u1',
      externalId: 'GPA.STUCK',
      productId: PACK_PRODUCT,
      kind: 'pack',
      pack: 'pro_pack',
      status: 'processing',
    });
    const res = await request(app())
      .post('/verify')
      .send({ purchaseToken: 'token-stuck', productId: PACK_PRODUCT });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ verified: true, idempotent: true, pack: 'pro_pack' });
    expect(usage.grantPack).toHaveBeenCalledWith('u1', 500, 30, 'play:GPA.STUCK');
    expect(BillingPayment.updateOne).toHaveBeenCalledWith(
      { _id: 'pay-stuck' },
      { $set: { status: 'paid' } },
    );
    expect(calls.publisherGets).toBe(0);
    expect(BillingPayment.create).not.toHaveBeenCalled();
  });

  it('re-grants with the same idempotency key after a crash between grant and finalize', async () => {
    BillingPayment.updateOne
      .mockResolvedValueOnce({ modifiedCount: 1 })
      .mockRejectedValueOnce(new Error('crash before finalize'));

    const first = await request(app())
      .post('/verify')
      .send({ purchaseToken: 'token-crash', productId: PACK_PRODUCT });
    expect(first.status).toBe(500);
    expect(usage.grantPack).toHaveBeenCalledTimes(1);
    expect(BillingPayment.deleteOne).toHaveBeenCalledWith({ _id: 'pay1' });

    const retry = await request(app())
      .post('/verify')
      .send({ purchaseToken: 'token-crash', productId: PACK_PRODUCT });
    expect(retry.status).toBe(200);
    expect(usage.grantPack).toHaveBeenCalledTimes(2);
    expect(usage.grantPack.mock.calls[0][3]).toBe('play:GPA.ORDER-1');
    expect(usage.grantPack.mock.calls[1][3]).toBe('play:GPA.ORDER-1');
  });

  it('rejects a purchase token already recorded for another account', async () => {
    BillingPayment.findOne.mockResolvedValue({
      userId: 'u2',
      externalId: 'GPA.OTHER',
      productId: PACK_PRODUCT,
      kind: 'pack',
      pack: 'pro_pack',
      status: 'paid',
    });

    const res = await request(app())
      .post('/verify')
      .send({ purchaseToken: 'token-stolen', productId: PACK_PRODUCT });

    expect(res.status).toBe(409);
    expect(usage.grantPack).not.toHaveBeenCalled();
    expect(BillingPayment.create).not.toHaveBeenCalled();
  });
});
