/**
 * Play Billing verification for the Android app (TWA, Digital Goods API).
 *
 * Flow: the client purchases through Play inside the TWA, then posts the
 * purchase token + product id here. This endpoint validates the purchase
 * against the Google Play Developer API, acknowledges it (Google requires
 * acknowledgement within 3 days or the purchase refunds itself), grants the
 * entitlement exactly like the Dodo webhook does, and records the payment in
 * the local billingpayments collection so both payment rails surface in one
 * admin view.
 *
 * Credentials: a Google Play service account with the androidpublisher scope,
 * in `GOOGLE_PLAY_SERVICE_ACCOUNT_FILE` (path to the JSON) or
 * `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` (inline JSON).
 */
const express = require('express');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { logger } = require('@librechat/data-schemas');
const requireJwtAuth = require('~/server/middleware/requireJwtAuth');
const usage = require('~/server/services/billing/usage');
const studentService = require('~/server/services/billing/student');
const {
  PRODUCTS,
  PLAY_PRODUCTS,
  PACKS,
  resolvePlayProduct,
} = require('~/server/services/billing/catalog');
const { BillingPayment } = require('~/db/models');
const webhookEvents = require('~/server/services/billing/webhookEvents');
const indiaInvoices = require('~/server/services/billing/indiaInvoices');

require('~/models');

const router = express.Router();
const authed = requireJwtAuth;

const PACKAGE_NAME = process.env.PLAY_PACKAGE_NAME || 'com.opraiz.baanzonchat';
const ANDROIDPUBLISHER = 'https://androidpublisher.googleapis.com/androidpublisher/v3';
const OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const PLAY_SCOPE = 'https://www.googleapis.com/auth/androidpublisher';

/** Least-recently-used-ish single-entry token cache keyed by expiry. */
let cachedAccessToken = null;

function serviceAccount() {
  const inline = process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON;
  if (inline) {
    try {
      return JSON.parse(inline);
    } catch (_e) {
      return null;
    }
  }
  const file = process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_FILE;
  if (file) {
    try {
      return JSON.parse(require('fs').readFileSync(file, 'utf8'));
    } catch (_e) {
      return null;
    }
  }
  return null;
}

function base64url(buf) {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** RS256 JWT assertion signed with the service account private key. */
function makeAssertion(sa) {
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })));
  const claims = base64url(
    Buffer.from(
      JSON.stringify({
        iss: sa.client_email,
        scope: PLAY_SCOPE,
        aud: OAUTH_TOKEN_URL,
        iat: now,
        exp: now + 3600,
      }),
    ),
  );
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${header}.${claims}`);
  const signature = base64url(signer.sign(sa.private_key));
  return `${header}.${claims}.${signature}`;
}

async function accessToken() {
  const now = Date.now();
  if (cachedAccessToken && cachedAccessToken.expiresAt > now + 60_000) {
    return cachedAccessToken.token;
  }
  const sa = serviceAccount();
  if (!sa || !sa.client_email || !sa.private_key) {
    throw new Error('Play Billing is not configured');
  }
  const res = await fetch(OAUTH_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: makeAssertion(sa),
    }),
  });
  if (!res.ok) {
    throw new Error(`Google auth failed (${res.status})`);
  }
  const body = await res.json();
  cachedAccessToken = {
    token: body.access_token,
    expiresAt: now + (body.expires_in ?? 3600) * 1000,
  };
  return cachedAccessToken.token;
}

async function publisher(path, method = 'GET') {
  const token = await accessToken();
  const res = await fetch(`${ANDROIDPUBLISHER}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}` },
  });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body };
}

function isDuplicateKeyError(err) {
  return Boolean(err && (err.code === 11000 || err.code === 11001));
}

function hashPurchaseToken(purchaseToken) {
  return crypto.createHash('sha256').update(purchaseToken).digest('hex');
}

function playResponse(payment, fallbackSku, { acknowledged, idempotent = false } = {}) {
  const sku = resolvePlayProduct(payment.productId) || fallbackSku;
  const credits =
    sku?.credits ?? (payment.pack && PACKS[payment.pack] ? PACKS[payment.pack].credits : undefined);
  return {
    verified: true,
    ...(idempotent ? { idempotent: true } : {}),
    acknowledged: acknowledged ?? Boolean(payment.acknowledgedAt),
    kind: payment.kind || sku?.kind,
    tier: payment.tier ?? sku?.tier,
    pack: payment.pack ?? sku?.pack,
    ...(credits != null ? { credits } : {}),
    orderId: payment.externalId,
  };
}

function sameOwner(payment, userId) {
  return !payment.userId || String(payment.userId) === String(userId);
}

async function findExistingPlayPayment(query) {
  return BillingPayment.findOne({ source: 'play', ...query });
}

function playEntitlement(payment, fallbackSku) {
  const sku = resolvePlayProduct(payment?.productId || '') || fallbackSku;
  if (!sku) {
    return null;
  }
  const credits =
    sku.credits ?? (payment?.pack && PACKS[payment.pack] ? PACKS[payment.pack].credits : undefined);
  return { sku, credits };
}

/**
 * Crash-safe reservation finalization: the row is created `pending`, moved to
 * `processing`, granted idempotently, then finalized `paid`. A retry on a
 * pending/processing row resumes the same grant key, so a crash between any
 * two steps neither loses nor duplicates the entitlement.
 */
async function grantAndFinalizePlayPayment(payment, fallbackSku, { acknowledged } = {}) {
  const entitlement = playEntitlement(payment, fallbackSku);
  if (!entitlement) {
    throw new Error('Unknown product');
  }
  const { sku, credits } = entitlement;
  if (payment._id) {
    await BillingPayment.updateOne(
      { _id: payment._id, status: 'pending' },
      { $set: { status: 'processing' } },
    ).catch(() => {});
  }
  if (sku.kind === 'pack') {
    await usage.grantPack(
      payment.userId,
      credits ?? 0,
      sku.validDays || 30,
      `play:${payment.externalId || payment._id}`,
    );
  } else {
    await usage.setSubscription(
      payment.userId,
      payment.tier || sku.tier,
      'active',
      payment.product || sku.product,
    );
  }
  const acknowledgedAt = acknowledged ? new Date() : payment.acknowledgedAt;
  if (payment._id) {
    await BillingPayment.updateOne(
      { _id: payment._id },
      { $set: { status: 'paid', ...(acknowledged ? { acknowledgedAt } : {}) } },
    );
  }
  const planId =
    payment.product ||
    sku.product ||
    (payment.kind === 'pack' ? payment.pack : payment.tier) ||
    payment.productId;
  await indiaInvoices.recordPlanInvoice({
    userId: payment.userId,
    planId,
    planName:
      PACKS[payment.pack]?.label ||
      PRODUCTS[payment.product]?.label ||
      payment.product ||
      payment.tier ||
      planId,
    amountInr: payment.amount,
    referenceId: indiaInvoices.planInvoiceReference(
      'play',
      payment.externalId || payment._id || '',
    ),
    now: new Date(),
  });
  return { ...payment, status: 'paid', acknowledgedAt };
}

function isFinalPlayStatus(status) {
  return !status || status === 'paid' || status === 'revoked' || status === 'canceled';
}

const GOOGLE_OIDC_CERTS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
let cachedGoogleCerts = null;

async function googleOidcCerts(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && cachedGoogleCerts && cachedGoogleCerts.expiresAt > now) {
    return cachedGoogleCerts.keys;
  }
  const res = await fetch(GOOGLE_OIDC_CERTS_URL);
  if (!res.ok) {
    throw new Error(`Google certs fetch failed (${res.status})`);
  }
  const body = await res.json();
  const keys = {};
  for (const jwk of body?.keys || []) {
    if (jwk?.kid) keys[jwk.kid] = jwk;
  }
  const cacheControl = res.headers?.get?.('cache-control') || '';
  const maxAge = Number(/max-age=(\d+)/i.exec(cacheControl)?.[1]) || 3600;
  cachedGoogleCerts = {
    keys,
    expiresAt: now + Math.max(60, maxAge) * 1000,
  };
  return keys;
}

async function verifyRtdnOidc(req) {
  const audience = process.env.PLAY_RTDN_OIDC_AUDIENCE;
  const match = /^Bearer\s+(.+)$/i.exec(req.get('authorization') || '');
  if (!audience || !match) return false;
  const token = match[1].trim();
  try {
    const decoded = jwt.decode(token, { complete: true });
    if (!decoded || decoded.header?.alg !== 'RS256' || !decoded.header?.kid) return false;
    let keys = await googleOidcCerts(false);
    let jwk = keys[decoded.header.kid];
    if (!jwk) {
      keys = await googleOidcCerts(true);
      jwk = keys[decoded.header.kid];
    }
    if (!jwk) return false;
    const publicKey = crypto
      .createPublicKey({ key: jwk, format: 'jwk' })
      .export({ type: 'spki', format: 'pem' });
    const payload = jwt.verify(token, publicKey, {
      algorithms: ['RS256'],
      audience,
      issuer: ['https://accounts.google.com', 'accounts.google.com'],
    });
    if (payload?.email_verified === false) return false;
    const expectedEmail = process.env.PLAY_RTDN_SERVICE_ACCOUNT_EMAIL;
    if (
      expectedEmail &&
      String(payload?.email || '').toLowerCase() !== expectedEmail.trim().toLowerCase()
    ) {
      return false;
    }
    return true;
  } catch (err) {
    logger.warn('[billing-play] RTDN OIDC verification failed:', err?.message || err);
    return false;
  }
}

/* Catalog for the Digital Goods API query (sku ids + kind; no money figures). */ router.get(
  '/products',
  authed,
  async (req, res) => {
    let studentVerified = false;
    try {
      studentVerified = (await studentService.status(req.user.id)).status === 'verified';
    } catch {
      studentVerified = false;
    }
    const items = Object.keys(PLAY_PRODUCTS)
      .filter((sku) => !PLAY_PRODUCTS[sku].student || studentVerified)
      .map((sku) => ({ sku, kind: PLAY_PRODUCTS[sku].kind }));
    return res.json({ items });
  },
);

router.post('/verify', authed, async (req, res) => {
  try {
    const { purchaseToken, productId } = req.body || {};
    const sku = resolvePlayProduct(productId || '');
    if (!purchaseToken || !sku) {
      return res.status(400).json({ message: 'Unknown product or missing purchase token' });
    }

    /** Student pricing requires a verified student account. */
    if (sku.student) {
      const verification = await studentService.status(req.user.id);
      if (verification.status !== 'verified') {
        return res.status(403).json({
          code: 'student_verification_required',
          message: 'Verify your student status before buying the student plan.',
        });
      }
    }

    const userId = req.user?.id;
    const email = req.user?.email || '';
    const tokenHash = hashPurchaseToken(purchaseToken);

    // A replayed purchase token is already recorded: return the original grant,
    // or resume a reservation left pending/processing by a crash.
    const prior = await findExistingPlayPayment({ tokenHash });
    if (prior) {
      if (!sameOwner(prior, userId)) {
        return res
          .status(409)
          .json({ message: 'Purchase token has already been used by another account' });
      }
      if (isFinalPlayStatus(prior.status)) {
        return res.json(playResponse(prior, sku, { idempotent: true }));
      }
      const recovered = await grantAndFinalizePlayPayment(prior, sku, {
        acknowledged: Boolean(prior.acknowledgedAt),
      });
      return res.json(
        playResponse(recovered, sku, {
          idempotent: true,
          acknowledged: Boolean(recovered.acknowledgedAt),
        }),
      );
    }

    let verified = false;
    let acknowledged = false;
    let orderId = '';

    if (sku.kind === 'subscription') {
      const { status, body } = await publisher(
        `/applications/${PACKAGE_NAME}/purchases/subscriptionsv2/tokens/${encodeURIComponent(purchaseToken)}`,
      );
      if (status !== 200) {
        return res.status(400).json({ message: 'Purchase could not be verified' });
      }
      const state = body?.subscriptionState;
      verified =
        state === 'SUBSCRIPTION_STATE_ACTIVE' || state === 'SUBSCRIPTION_STATE_IN_GRACE_PERIOD';
      const line = (body?.lineItems || []).find((li) => li.productId === productId);
      orderId = body?.orderId || line?.orderId || '';
      if (
        verified &&
        (line?.acknowledgementState ?? body?.acknowledgementState) !== 'ACKNOWLEDGED'
      ) {
        const ack = await publisher(
          `/applications/${PACKAGE_NAME}/purchases/subscriptionsv2/tokens/${encodeURIComponent(purchaseToken)}:acknowledge`,
          'POST',
          { orderId },
        );
        acknowledged = ack.status === 204 || ack.status === 200;
      } else {
        acknowledged = true;
      }
    } else {
      const { status, body } = await publisher(
        `/applications/${PACKAGE_NAME}/purchases/products/${encodeURIComponent(productId)}/tokens/${encodeURIComponent(purchaseToken)}`,
      );
      if (status !== 200) {
        return res.status(400).json({ message: 'Purchase could not be verified' });
      }
      verified = body?.purchaseState === 0;
      orderId = body?.orderId || '';
      if (verified && body?.acknowledgementState !== 1) {
        const ack = await publisher(
          `/applications/${PACKAGE_NAME}/purchases/products/${encodeURIComponent(productId)}/tokens/${encodeURIComponent(purchaseToken)}:acknowledge`,
          'POST',
          {},
        );
        acknowledged = ack.status === 204 || ack.status === 200;
      } else {
        acknowledged = true;
      }
    }

    if (!verified) {
      return res.status(400).json({ message: 'The purchase is not active' });
    }

    const externalId = orderId || purchaseToken.slice(0, 64);

    /**
     * Reserve the unique payment row before granting anything. The unique
     * (source, externalId) index makes concurrent/duplicate deliveries land on
     * one row; losers return the existing result without granting again.
     */
    let payment;
    try {
      payment = await BillingPayment.create({
        source: 'play',
        userId,
        email,
        externalId,
        productId,
        product: sku.product,
        tokenHash,
        kind: sku.kind,
        tier: sku.tier,
        pack: sku.pack,
        amount: sku.amountInr,
        currency: 'INR',
        status: 'pending',
      });
    } catch (err) {
      if (!isDuplicateKeyError(err)) {
        throw err;
      }
      const existing = await findExistingPlayPayment({
        $or: [{ externalId }, { tokenHash }],
      });
      if (!existing) {
        throw err;
      }
      if (!sameOwner(existing, userId)) {
        return res
          .status(409)
          .json({ message: 'Purchase has already been recorded for another account' });
      }
      if (isFinalPlayStatus(existing.status)) {
        return res.json(playResponse(existing, sku, { idempotent: true }));
      }
      const recovered = await grantAndFinalizePlayPayment(existing, sku, {
        acknowledged: Boolean(existing.acknowledgedAt),
      });
      return res.json(
        playResponse(recovered, sku, {
          idempotent: true,
          acknowledged: Boolean(recovered.acknowledgedAt),
        }),
      );
    }

    // Grant the entitlement exactly like the Dodo webhook does.
    let finalized;
    try {
      finalized = await grantAndFinalizePlayPayment(payment, sku, { acknowledged });
    } catch (grantErr) {
      // Remove the un-granted reservation so a retry can verify cleanly. If the
      // process died instead, the pending row is resumed by the prior lookup.
      try {
        await BillingPayment.deleteOne({ _id: payment._id });
      } catch (cleanupErr) {
        logger.error('[billing-play] reservation cleanup failed:', cleanupErr);
      }
      throw grantErr;
    }

    return res.json(
      playResponse(finalized, sku, { acknowledged: Boolean(finalized.acknowledgedAt) }),
    );
  } catch (err) {
    logger.error('[billing-play] verify failed:', err);
    return res.status(500).json({ message: err.message || 'Verification failed' });
  }
});

/* The client's purchases, for the pricing page's current-state rendering. */
router.get('/purchases', authed, async (req, res) => {
  try {
    const items = await BillingPayment.find({ userId: req.user.id, source: 'play' })
      .sort({ createdAt: -1 })
      .limit(10)
      .lean();
    return res.json({ items });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
});

/**
 * Google Play Real-time Developer Notifications (Pub/Sub push).
 *
 * Verify only runs at purchase, so cancellations, expiries, holds and voids
 * never reached us. Pub/Sub posts a base64 JSON message here; the token hash
 * identifies the buyer and the notification type drives the entitlement.
 * Auth is Google OIDC when PLAY_RTDN_OIDC_AUDIENCE is configured; the legacy
 * shared secret is accepted only outside production. Fail closed otherwise.
 */
const RTDN_TYPES = {
  1: 'recovered',
  2: 'renewed',
  3: 'canceled',
  4: 'purchased',
  5: 'on_hold',
  6: 'in_grace',
  7: 'restarted',
  12: 'revoked',
  13: 'expired',
  20: 'pending_canceled',
};
/** Cancelled at period end: plan stays active until expiry. */
const RTDN_PENDING_END = new Set(['canceled', 'pending_canceled']);
/** Terminal states: entitlement ends now. */
const RTDN_ENDED = new Set(['expired', 'revoked', 'on_hold', 'voided']);

function safeTokenEqual(provided, expected) {
  if (typeof provided !== 'string' || typeof expected !== 'string') return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

router.post('/rtdn', async (req, res) => {
  const oidcAudience = process.env.PLAY_RTDN_OIDC_AUDIENCE;
  const secret = process.env.PLAY_RTDN_TOKEN;
  if (oidcAudience) {
    if (!(await verifyRtdnOidc(req))) {
      return res.status(401).json({ message: 'invalid RTDN OIDC token' });
    }
  } else if (process.env.NODE_ENV !== 'production' && secret) {
    const provided = req.get('x-rtdn-token') || req.query.token;
    if (!safeTokenEqual(provided, secret)) {
      return res.status(401).json({ message: 'invalid RTDN token' });
    }
  } else {
    return res.status(503).json({ message: 'RTDN is not configured' });
  }

  let payload;
  try {
    const raw = req.body?.message?.data;
    payload = raw ? JSON.parse(Buffer.from(raw, 'base64').toString('utf8')) : req.body;
  } catch {
    return res.json({ received: true, ignored: 'malformed payload' });
  }
  const notification = payload?.subscriptionNotification;
  const voided = payload?.voidedPurchaseNotification;
  const kind = voided ? 'voided' : RTDN_TYPES[notification?.notificationType];
  const eventId =
    req.body?.message?.messageId ||
    crypto
      .createHash('sha256')
      .update(JSON.stringify(req.body ?? {}))
      .digest('hex');

  let claim;
  try {
    claim = await webhookEvents.claimEvent({ scope: 'play-rtdn', eventId, type: kind || '' });
  } catch (err) {
    logger.error('[billing-play] rtdn claim failed:', err);
    return res.status(500).json({ received: false, error: 'processing failed' });
  }
  if (claim.duplicate) {
    return res.json({ received: true, duplicate: true });
  }

  try {
    const purchaseToken = notification?.purchaseToken || voided?.purchaseToken;
    if (!purchaseToken) {
      await webhookEvents.markEventProcessed(claim.key, 'ignored');
      return res.json({ received: true, ignored: 'no purchase token' });
    }

    const tokenHash = crypto.createHash('sha256').update(purchaseToken).digest('hex');
    const payment = await BillingPayment.findOne({ tokenHash }).sort({ createdAt: -1 });
    if (!payment?.userId) {
      await webhookEvents.markEventProcessed(claim.key, 'ignored');
      return res.json({ received: true, ignored: 'unknown purchase token' });
    }

    if (payment.kind === 'subscription' && RTDN_PENDING_END.has(kind)) {
      // User cancelled / pending cancellation: keep the plan until expiry.
      if (typeof usage.setCancelAtPeriodEnd === 'function') {
        await usage.setCancelAtPeriodEnd(payment.userId, true);
      }
      if (typeof usage.setSubscription === 'function' && !usage.setCancelAtPeriodEnd) {
        await usage.setSubscription(payment.userId, payment.tier, 'active', payment.product);
      }
      payment.status = 'canceled';
    } else if (RTDN_ENDED.has(kind)) {
      if (payment.kind === 'pack') {
        if (payment.status !== 'revoked') {
          const sku = resolvePlayProduct(payment.productId || '');
          const credits =
            (payment.pack && PACKS[payment.pack] ? PACKS[payment.pack].credits : null) ??
            sku?.credits ??
            0;
          if (credits > 0) {
            await usage.revokePack(payment.userId, credits);
          }
        }
      } else {
        await usage.setSubscription(payment.userId, 'free', 'canceled');
        if (typeof usage.setCancelAtPeriodEnd === 'function') {
          await usage.setCancelAtPeriodEnd(payment.userId, false);
        }
      }
      payment.status = 'revoked';
    } else if (payment.kind === 'subscription') {
      await usage.setSubscription(payment.userId, payment.tier, 'active', payment.product);
      if (typeof usage.setCancelAtPeriodEnd === 'function') {
        await usage.setCancelAtPeriodEnd(payment.userId, false);
      }
      payment.status = 'paid';
    }
    await payment.save();
    await webhookEvents.markEventProcessed(claim.key, 'processed');
    logger.info(`[billing-play] rtdn ${kind || 'unknown'} for ${payment.userId}`);
    return res.json({ received: true, kind: kind || 'unknown' });
  } catch (err) {
    await webhookEvents.releaseEvent(claim.key);
    // Surface a retryable failure so Pub/Sub redelivers instead of dropping it.
    logger.error('[billing-play] rtdn failed:', err);
    return res.status(500).json({ received: false, error: 'processing failed' });
  }
});

module.exports = router;
