/**
 * Dodo Payments billing routes. DODO_MODE=mock for dev, live for production.
 * API key + webhook secret in .env only.
 */
const express = require('express');
const crypto = require('crypto');
const { SystemCapabilities } = require('@librechat/data-schemas');
const requireJwtAuth = require('~/server/middleware/requireJwtAuth');
const requireAdminMfa = require('~/server/middleware/requireAdminMfa');
const { requireCapability } = require('~/server/middleware/roles/capabilities');
const usage = require('~/server/services/billing/usage');
const { BillingPayment } = require('~/db/models');
const studentService = require('~/server/services/billing/student');
const { PRODUCTS, PACKS, resolveProductId, isMock } = require('~/server/services/billing/catalog');
const webhookEvents = require('~/server/services/billing/webhookEvents');
const indiaInvoices = require('~/server/services/billing/indiaInvoices');

const router = express.Router();
const authed = requireJwtAuth;
const requireAdminAccess = requireCapability(SystemCapabilities.ACCESS_ADMIN);
const DODO_BASE = process.env.DODO_BASE_URL || 'https://live.dodopayments.com';
const DODO_KEY = process.env.DODO_API_KEY || '';

function rawWebhookBody(req) {
  if (Buffer.isBuffer(req.body)) return req.body;
  if (typeof req.body === 'string') return Buffer.from(req.body, 'utf8');
  return null;
}

function isDuplicateKeyError(err) {
  return Boolean(err && (err.code === 11000 || err.code === 11001));
}

/**
 * Webhook auth: Dodo follows the Standard Webhooks spec — HMAC-SHA256 of
 * `${webhook-id}.${webhook-timestamp}.${rawBody}` with the (base64) secret,
 * signatures listed space-separated in `webhook-signature` as `v1,<b64>`.
 * 5-minute timestamp tolerance; the plain-secret header fallback is not
 * accepted (it has no timestamp/replay protection). Signature is always
 * computed over the raw request bytes, never re-serialized JSON; a missing raw
 * body fails closed.
 */
function verifyWebhookSignature(req) {
  const raw = rawWebhookBody(req);
  const secret = process.env.DODO_WEBHOOK_SECRET || '';
  if (!raw || !secret) return false;
  const id = req.headers['webhook-id'];
  const ts = req.headers['webhook-timestamp'];
  const sigHeader = req.headers['webhook-signature'];
  if (!id || !ts || !sigHeader) return false;

  const key = secret.startsWith('whsec_') ? secret.slice(6) : secret;
  const keyBuf = Buffer.from(key, 'base64');
  const expected = crypto
    .createHmac('sha256', keyBuf)
    .update(`${id}.${ts}.`)
    .update(raw)
    .digest('base64');
  const age = Math.abs(Date.now() / 1000 - Number(ts));
  if (Number.isNaN(age) || age > 300) {
    return false;
  }
  return sigHeader.split(' ').some((part) => {
    const sig = part.replace(/^v1,/, '');
    const a = Buffer.from(sig, 'base64');
    const b = Buffer.from(expected, 'base64');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  });
}

function webhookPaymentId(event, payload, req) {
  return (
    payload?.payment_id ||
    payload?.payment?.payment_id ||
    event?.payment_id ||
    event?.id ||
    req?.headers?.['webhook-id'] ||
    null
  );
}

function dodoExternalId(event, payload, req, raw) {
  const paymentId = webhookPaymentId(event, payload, req);
  if (paymentId) return String(paymentId);
  return `dodo:${crypto.createHash('sha256').update(raw).digest('hex')}`;
}

function dodoAmount(payload, fallback = 0) {
  const raw = payload?.total_amount ?? payload?.amount ?? payload?.payment?.total_amount;
  const amount = Number(raw);
  return Number.isFinite(amount) ? amount : fallback;
}

function isFinalDodoStatus(status) {
  return !status || status === 'paid' || status === 'revoked' || status === 'canceled';
}

/**
 * Reserves the unique payment row as `pending` before granting. A duplicate
 * delivery returns the existing row so the caller can either short-circuit
 * (already final) or resume a pending/processing reservation left by a crash.
 */
async function reserveDodoPayment(entry) {
  const doc = { ...entry, status: 'pending' };
  try {
    return { payment: await BillingPayment.create(doc), duplicate: false };
  } catch (err) {
    if (isDuplicateKeyError(err)) {
      const existing = await BillingPayment.findOne({
        source: entry.source,
        externalId: entry.externalId,
      });
      return { payment: existing || null, duplicate: true };
    }
    throw err;
  }
}

async function cleanupReservation(payment) {
  if (!payment?._id) return;
  try {
    await BillingPayment.deleteOne({ _id: payment._id });
  } catch {
    // The unique reservation still prevents a double grant on redelivery.
  }
}

async function finalizeDodoPayment(payment) {
  if (!payment?._id) return;
  await BillingPayment.updateOne({ _id: payment._id }, { $set: { status: 'paid' } });
}

async function markPaymentRevoked(paymentId) {
  if (!paymentId) return;
  await BillingPayment.updateOne(
    { source: 'dodo', externalId: String(paymentId) },
    { $set: { status: 'revoked' } },
  );
}

async function markPaymentProcessing(payment) {
  if (!payment?._id) return;
  try {
    await BillingPayment.updateOne(
      { _id: payment._id, status: 'pending' },
      { $set: { status: 'processing' } },
    );
  } catch {
    // The idempotent grant key below still makes concurrent recovery safe.
  }
}

/** Grants the entitlement idempotently, then finalizes the reservation as paid. */
async function grantAndFinalizeDodoPayment(params) {
  const { payment, userId, kind, packKey, tier, productKey, resolved } = params;
  await markPaymentProcessing(payment);
  if (kind === 'pack' || packKey) {
    const credits = PACKS[packKey]?.credits ?? resolved?.credits;
    if (!credits || credits <= 0) {
      throw new Error('Unknown pack');
    }
    await usage.grantPack(
      userId,
      credits,
      PACKS[packKey]?.validDays ?? 30,
      `dodo:${payment.externalId}`,
    );
    await finalizeDodoPayment(payment);
    const planInvoice = await indiaInvoices.recordPlanInvoice({
      userId,
      planId: packKey || productKey,
      planName: PACKS[packKey]?.label || productKey,
      amountInr: payment.amount || PACKS[packKey]?.priceInr,
      referenceId: indiaInvoices.planInvoiceReference('dodo', payment.externalId),
      now: new Date(),
    });
    return { pack: packKey, ...(planInvoice ? { planInvoice } : {}) };
  }
  await usage.setSubscription(userId, tier, 'active', productKey);
  await finalizeDodoPayment(payment);
  const planInvoice = await indiaInvoices.recordPlanInvoice({
    userId,
    planId: productKey || tier,
    planName: PRODUCTS[productKey]?.label || tier,
    amountInr:
      payment.amount ||
      PRODUCTS[productKey]?.inr ||
      PRODUCTS[String(productKey || '').replace(/^pro_student$/, 'pro')]?.inr,
    referenceId: indiaInvoices.planInvoiceReference('dodo', payment.externalId),
    now: new Date(),
  });
  return { tier, ...(planInvoice ? { planInvoice } : {}) };
}

/* products (public) */
router.get('/products', (req, res) => {
  const products = Object.entries(PRODUCTS).map(([product, p]) => ({
    product,
    tier: p.tier,
    label: p.label,
    inrMonthly: p.inr,
    inrYearly: p.yearlyInr || null,
    student: p.student === true,
  }));
  const packs = Object.entries(PACKS).map(([key, p]) => ({
    pack: key,
    label: p.label,
    inr: p.priceInr,
    credits: p.credits,
  }));
  res.json({ products, packs });
});

/* checkout (authed) — creates a Dodo checkout session or mock redirect */
router.post('/checkout', authed, async (req, res) => {
  try {
    const { tier: rawTier, cycle = 'monthly', pack: rawPack } = req.body || {};
    const packKey = rawPack && PACKS[rawPack] ? rawPack : null;
    const productKey = (rawTier || '').toLowerCase();
    const product = PRODUCTS[productKey];
    if (!packKey && !product) return res.status(400).json({ message: 'Unknown tier' });

    /** Student pricing is only sellable to a verified student account. */
    if (product?.student) {
      const verification = await studentService.status(req.user.id);
      if (verification.status !== 'verified') {
        return res.status(403).json({
          code: 'student_verification_required',
          message: 'Verify your student status before buying the student plan.',
        });
      }
    }

    if (isMock()) {
      if (packKey)
        return res.json({ mock: true, url: `/pricing?mock_checkout=${packKey}`, pack: packKey });
      return res.json({
        mock: true,
        url: `/pricing?mock_checkout=${productKey}&cycle=${cycle}`,
        tier: productKey,
        cycle,
      });
    }

    let productId;
    if (packKey) {
      productId = PACKS[packKey].dodoProductId;
    } else {
      productId = cycle === 'yearly' ? product.dodoProductIdYearly : product.dodoProductId;
    }
    if (!productId) return res.status(400).json({ message: 'Product not configured' });

    const metadata = { userId: String(req.user?.id || '') };
    if (packKey) {
      metadata.pack = packKey;
    } else {
      metadata.tier = product.tier;
      metadata.product = productKey;
      metadata.cycle = cycle;
      if (product.student) metadata.student = 'true';
    }

    const cr = await fetch(`${DODO_BASE}/checkouts`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${DODO_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        product_cart: [{ product_id: productId, quantity: 1 }],
        customer: { email: req.user?.email || '', name: req.user?.name || '' },
        billing_currency: 'INR',
        return_url: (process.env.DOMAIN_CLIENT || '') + '/settings?billing=return',
        metadata,
      }),
    });
    const cb = await cr.json().catch(() => ({}));
    if (!cr.ok || !cb.checkout_url)
      return res.status(cr.status || 500).json({ message: cb.message || 'Checkout failed' });
    return res.json({ url: cb.checkout_url });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
});

async function handleDodoWebhookEvent({ event, payload, type, userId, raw, req }) {
  const subscriptionId = payload?.subscription_id || payload?.subscription?.subscription_id;
  if (subscriptionId) {
    await usage.setSubscriptionId(userId, subscriptionId);
  }

  /**
   * A refunded or disputed payment must revoke what it bought. Pack refunds
   * claw back the pack credits; plan refunds fall back to the free tier. A
   * per-payment claim makes clawback idempotent across distinct event ids.
   */
  if (type.startsWith('refund.') || type.startsWith('dispute.')) {
    const refundTier = String(
      payload?.metadata?.tier || payload?.subscription?.metadata?.tier || '',
    ).toLowerCase();
    const metaPack = String(
      payload?.metadata?.pack || payload?.subscription?.metadata?.pack || '',
    ).trim();
    const refundProductId = payload?.product_id || payload?.subscription?.product_id || '';
    const resolved = resolveProductId(refundProductId);
    const paymentId = webhookPaymentId(event, payload, req);
    const existing = paymentId
      ? await BillingPayment.findOne({ source: 'dodo', externalId: String(paymentId) })
      : null;
    const packKey =
      (metaPack && PACKS[metaPack] ? metaPack : null) ||
      resolved?.pack ||
      (existing?.pack && PACKS[existing.pack] ? existing.pack : null) ||
      resolveProductId(existing?.productId || '')?.pack ||
      null;
    if (existing?.status === 'revoked') {
      return {
        received: true,
        duplicate: true,
        refunded: packKey || refundTier || 'already_revoked',
      };
    }
    let clawbackClaim = null;
    if (paymentId) {
      clawbackClaim = await webhookEvents.claimEvent({
        scope: 'dodo-clawback',
        eventId: String(paymentId),
        type,
      });
      if (clawbackClaim.duplicate) {
        return {
          received: true,
          duplicate: true,
          refunded: packKey || refundTier || 'already_revoked',
        };
      }
    }
    try {
      if (packKey) {
        const credits = PACKS[packKey]?.credits ?? resolved?.credits ?? 0;
        if (credits > 0) {
          await usage.revokePack(userId, credits);
        }
        await markPaymentRevoked(paymentId);
        if (clawbackClaim) {
          await webhookEvents.markEventProcessed(clawbackClaim.key, 'processed');
        }
        return { received: true, refunded: packKey };
      }
      if (refundTier && refundTier !== 'free') {
        await usage.setSubscription(userId, 'free', 'canceled');
        await markPaymentRevoked(paymentId);
        if (clawbackClaim) {
          await webhookEvents.markEventProcessed(clawbackClaim.key, 'processed');
        }
        return { received: true, refunded: refundTier };
      }
      if (clawbackClaim) {
        await webhookEvents.markEventProcessed(clawbackClaim.key, 'ignored');
      }
      return { received: true, ignored: 'refund without tier or pack' };
    } catch (err) {
      if (clawbackClaim) {
        await webhookEvents.releaseEvent(clawbackClaim.key);
      }
      throw err;
    }
  }
  const productId = payload?.product_id || payload?.subscription?.product_id || '';
  const resolved = resolveProductId(productId);

  if (type.startsWith('subscription.') && resolved?.tier) {
    /**
     * Cancel/expire/on-hold falls back to the free tier for life - never a
     * lockout. The status stays for the UI; usage.enforce treats it as free.
     */
    const ended =
      type === 'subscription.cancelled' ||
      type === 'subscription.expired' ||
      type === 'subscription.on_hold' ||
      payload?.status === 'cancelled' ||
      payload?.status === 'expired' ||
      payload?.status === 'on_hold';
    if (ended) {
      let applied = null;
      if (typeof usage.applyPendingPlanChange === 'function') {
        applied = await usage.applyPendingPlanChange(userId, { force: true });
      }
      if (!applied) {
        await usage.setSubscription(userId, 'free', 'canceled');
      }
    } else {
      await usage.setSubscription(userId, resolved.tier, 'active', resolved.product);
    }
    return { received: true };
  }
  // Checkout-based subscriptions/renewals fire payment.succeeded with the tier
  // in metadata (Dodo may not create a subscription object for manual renewals).
  const metaTier = String(
    payload?.metadata?.tier || payload?.subscription?.metadata?.tier || '',
  ).toLowerCase();
  const isPaid = type === 'payment.succeeded' || payload?.status === 'succeeded';
  if (isPaid) {
    const metaPack = String(
      payload?.metadata?.pack || payload?.subscription?.metadata?.pack || '',
    ).trim();
    const packKey = resolved?.pack || (metaPack && PACKS[metaPack] ? metaPack : null);
    const tier = resolved?.tier || (metaTier && metaTier !== 'free' ? metaTier : null);
    if (!packKey && !tier) {
      return { received: true, ignored: 'payment without tier or pack' };
    }
    const externalId = dodoExternalId(event, payload, req, raw);
    const kind = packKey ? 'pack' : 'subscription';
    const productKey =
      resolved?.product ||
      payload?.metadata?.product ||
      payload?.subscription?.metadata?.product ||
      tier ||
      packKey;
    const rowProductId = productId || (packKey && PACKS[packKey]?.dodoProductId) || productKey;
    const { payment: reservation, duplicate } = await reserveDodoPayment({
      source: 'dodo',
      userId,
      email: payload?.customer?.email || payload?.subscription?.customer?.email || '',
      externalId,
      productId: String(rowProductId || 'unknown'),
      product: productKey || undefined,
      kind,
      ...(kind === 'pack' ? { pack: packKey } : { tier }),
      amount: dodoAmount(payload, kind === 'pack' ? (PACKS[packKey]?.priceInr ?? 0) : 0),
      currency: payload?.currency || 'INR',
    });
    if (duplicate && (!reservation || isFinalDodoStatus(reservation.status))) {
      return {
        received: true,
        duplicate: true,
        ...(packKey ? { pack: packKey } : { tier }),
      };
    }
    try {
      const granted = await grantAndFinalizeDodoPayment({
        payment: reservation,
        userId,
        kind,
        packKey,
        tier,
        productKey,
        resolved,
      });
      return { received: true, ...(duplicate ? { recovered: true } : {}), ...granted };
    } catch (grantErr) {
      if (!duplicate) {
        await cleanupReservation(reservation);
      }
      throw grantErr;
    }
  }
  if (type.startsWith('subscription.cancelled') && metaTier) {
    await usage.setSubscription(userId, 'free', 'canceled');
    return { received: true, canceled: metaTier };
  }
  return { received: true, ignored: type || 'unmatched' };
}

/* webhook (Dodo -> us) */
router.post('/webhook', express.raw({ type: '*/*', limit: '256kb' }), async (req, res) => {
  let claim = null;
  try {
    // Fail closed: an unset secret must never mean "accept anything". This route
    // grants plans and credits, so a missing secret is a configuration outage.
    if (!process.env.DODO_WEBHOOK_SECRET) {
      return res.status(503).json({ message: 'billing webhook is not configured' });
    }
    const raw = rawWebhookBody(req);
    if (!raw) {
      return res.status(415).json({ message: 'raw webhook body required' });
    }
    if (!verifyWebhookSignature(req)) {
      return res.status(401).json({ message: 'invalid webhook signature' });
    }
    let event;
    try {
      event = JSON.parse(raw.toString('utf8'));
    } catch {
      return res.status(400).json({ message: 'invalid JSON payload' });
    }
    if (!event || typeof event !== 'object') {
      return res.status(400).json({ message: 'invalid webhook payload' });
    }
    const type = event.type || '';
    const payload = event.data || event;
    const userId = payload?.metadata?.userId || payload?.subscription?.metadata?.userId;
    if (!userId) return res.json({ received: true, ignored: 'no userId' });

    const eventId = String(
      event.id ||
        req.headers['webhook-id'] ||
        crypto.createHash('sha256').update(raw).digest('hex'),
    );
    claim = await webhookEvents.claimEvent({ scope: 'dodo', eventId, type });
    if (claim.duplicate) {
      const metaPack = String(
        payload?.metadata?.pack || payload?.subscription?.metadata?.pack || '',
      ).trim();
      const metaTier = String(
        payload?.metadata?.tier || payload?.subscription?.metadata?.tier || '',
      ).toLowerCase();
      return res.json({
        received: true,
        duplicate: true,
        ...(metaPack && PACKS[metaPack] ? { pack: metaPack } : {}),
        ...(metaTier ? { tier: metaTier } : {}),
      });
    }

    const result = await handleDodoWebhookEvent({ event, payload, type, userId, raw, req });
    await webhookEvents.markEventProcessed(claim.key, result.ignored ? 'ignored' : 'processed');
    return res.json(result);
  } catch (err) {
    if (claim && !claim.duplicate) {
      await webhookEvents.releaseEvent(claim.key);
    }
    return res.status(500).json({ message: err.message });
  }
});

/* admin: recent Dodo payments joined with our applied subscription state (verification view) */
router.get('/admin/recent-dodo', authed, requireAdminMfa, requireAdminAccess, async (req, res) => {
  try {
    if (isMock()) return res.json({ items: [], mock: true });
    const key = process.env.DODO_API_KEY || '';
    const base = DODO_BASE;
    const cr = await fetch(`${base}/payments?limit=20`, {
      headers: { Authorization: `Bearer ${key}` },
    });
    const body = await cr.json();
    const items = (body.items || []).map((p) => ({
      paymentId: p.payment_id,
      status: p.status,
      amount: p.total_amount,
      currency: p.currency,
      email: p.customer?.email,
      createdAt: p.created_at,
      source: 'dodo',
      metadata: p.metadata || {},
    }));
    // Play purchases recorded locally at verify time (Google has no admin API
    // for this view): merged so one list covers both rails.
    let playItems = [];
    try {
      playItems = await BillingPayment.find({ source: 'play' })
        .sort({ createdAt: -1 })
        .limit(20)
        .lean();
    } catch (_e) {
      playItems = [];
    }
    return res.json({
      items,
      playItems: playItems.map((p) => ({
        orderId: p.externalId,
        status: p.status || 'paid',
        amount: p.amount,
        currency: p.currency || 'INR',
        email: p.email,
        createdAt: p.createdAt,
        productId: p.productId,
        kind: p.kind,
        source: 'play',
      })),
    });
  } catch (err) {
    return res.status(502).json({ message: err.message });
  }
});

/* admin: apply a missed payment (replay of the webhook logic) */
router.post(
  '/admin/apply-payment',
  authed,
  requireAdminMfa,
  requireAdminAccess,
  async (req, res) => {
    try {
      const { paymentId } = req.body || {};
      if (!paymentId) return res.status(400).json({ message: 'paymentId required' });
      const key = process.env.DODO_API_KEY || '';
      const pr = await fetch(`${DODO_BASE}/payments/${paymentId}`, {
        headers: { Authorization: `Bearer ${key}` },
      });
      const p = await pr.json();
      if (!pr.ok)
        return res.status(p.status || 502).json({ message: p.message || 'Dodo fetch failed' });
      if (p.status !== 'succeeded')
        return res.status(400).json({ message: `payment status is ${p.status}` });
      const userId = p.metadata?.userId;
      if (!userId) return res.status(400).json({ message: 'payment has no userId metadata' });
      const metaTier = String(p.metadata?.tier || '').toLowerCase();
      const productId = p.product_id || '';
      const resolved = resolveProductId(productId);
      const isSubscription = metaTier && ['free', 'lite', 'pro', 'enterprise'].includes(metaTier);
      if (!isSubscription && !resolved?.pack) {
        return res.status(400).json({ message: 'could not resolve product from payment' });
      }
      const externalId = String(p.payment_id || paymentId);
      const kind = resolved?.pack ? 'pack' : 'subscription';
      const { payment: reservation, duplicate } = await reserveDodoPayment({
        source: 'dodo',
        userId,
        email: p.customer?.email || '',
        externalId,
        productId: String(
          productId || (resolved?.pack ? PACKS[resolved.pack].dodoProductId : metaTier),
        ),
        product: p.metadata?.product || resolved?.product || metaTier,
        kind,
        ...(kind === 'pack' ? { pack: resolved.pack } : { tier: metaTier }),
        amount: dodoAmount(p, resolved?.pack ? PACKS[resolved.pack].priceInr : 0),
        currency: p.currency || 'INR',
      });
      if (duplicate && (!reservation || isFinalDodoStatus(reservation.status))) {
        if (resolved?.pack) {
          return res.json({
            applied: 'pack',
            pack: resolved.pack,
            credits: resolved.credits,
            userId,
            idempotent: true,
          });
        }
        return res.json({ applied: 'subscription', tier: metaTier, userId, idempotent: true });
      }
      try {
        await grantAndFinalizeDodoPayment({
          payment: reservation,
          userId,
          kind,
          packKey: resolved?.pack,
          tier: metaTier,
          productKey: p.metadata?.product || resolved?.product || metaTier,
          resolved,
        });
        if (resolved?.pack) {
          return res.json({
            applied: 'pack',
            pack: resolved.pack,
            credits: resolved.credits,
            userId,
            ...(duplicate ? { recovered: true } : {}),
          });
        }
        return res.json({
          applied: 'subscription',
          tier: metaTier,
          userId,
          ...(duplicate ? { recovered: true } : {}),
        });
      } catch (grantErr) {
        if (!duplicate) {
          await cleanupReservation(reservation);
        }
        throw grantErr;
      }
    } catch (err) {
      return res.status(500).json({ message: err.message });
    }
  },
);

/* subscription summary (authed, no numbers exposed) */
router.get('/subscription', authed, async (req, res) => {
  try {
    const s = await usage.summary()(req.user.id);
    return res.json(s);
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
});

const PLAN_RANK = { free: 0, lite: 1, pro: 2, enterprise: 3 };

/** PATCH the provider subscription so it stops renewing (or resumes renewing). */
async function setProviderCancel(subscriptionId, cancel) {
  const key = process.env.DODO_API_KEY || '';
  if (!key || !subscriptionId) {
    return { ok: true, skipped: true };
  }
  const response = await fetch(`${DODO_BASE}/subscriptions/${subscriptionId}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      cancel_at_next_billing_date: cancel,
      ...(cancel ? { cancel_reason: 'cancelled_by_customer' } : {}),
    }),
  });
  return { ok: response.ok, status: response.status };
}

/* cancel at period end: the plan stays until the period ends, then the webhook ends it */
router.post('/cancel', authed, async (req, res) => {
  try {
    const summary = await usage.summary()(req.user.id);
    if (!summary.tier || summary.tier === 'free') {
      return res.status(400).json({ message: 'There is no paid plan to cancel.' });
    }
    const mongoose = require('mongoose');
    const user = await mongoose.connection.db
      .collection('users')
      .findOne(
        { _id: new mongoose.Types.ObjectId(String(req.user.id)) },
        { projection: { dodoSubscriptionId: 1 } },
      );
    if (!isMock() && user?.dodoSubscriptionId) {
      const provider = await setProviderCancel(user.dodoSubscriptionId, true);
      if (!provider.ok) {
        return res.status(502).json({ message: 'The payment provider rejected the cancellation.' });
      }
    }
    await usage.setCancelAtPeriodEnd(req.user.id, true);
    return res.json({ ok: true, cancelAtPeriodEnd: true });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
});

/* undo a pending cancellation before the period ends */
router.post('/resume', authed, async (req, res) => {
  try {
    const mongoose = require('mongoose');
    const user = await mongoose.connection.db
      .collection('users')
      .findOne(
        { _id: new mongoose.Types.ObjectId(String(req.user.id)) },
        { projection: { dodoSubscriptionId: 1 } },
      );
    if (!isMock() && user?.dodoSubscriptionId) {
      const provider = await setProviderCancel(user.dodoSubscriptionId, false);
      if (!provider.ok) {
        return res.status(502).json({ message: 'The payment provider rejected the change.' });
      }
    }
    await usage.setCancelAtPeriodEnd(req.user.id, false);
    return res.json({ ok: true, cancelAtPeriodEnd: false });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
});

/**
 * In-place plan change. Upgrading goes through checkout so the higher price is
 * actually collected; downgrading applies immediately and stops the current
 * subscription from renewing so the customer is not billed twice.
 */
router.post('/change-plan', authed, async (req, res) => {
  try {
    const productKey = String(req.body?.tier || '').toLowerCase();
    const product = PRODUCTS[productKey];
    if (!product) {
      return res.status(400).json({ message: 'Unknown plan' });
    }
    const summary = await usage.summary()(req.user.id);
    const current = summary.tier || 'free';
    if (product.tier === current) {
      return res.status(400).json({ message: 'You are already on this plan.' });
    }
    if (product.student) {
      const verification = await studentService.status(req.user.id);
      if (verification.status !== 'verified') {
        return res.status(403).json({ code: 'student_verification_required' });
      }
    }
    const upgrading = (PLAN_RANK[product.tier] ?? 0) > (PLAN_RANK[current] ?? 0);
    if (upgrading && !isMock()) {
      return res.json({ requiresCheckout: true, tier: productKey });
    }
    const mongoose = require('mongoose');
    const user = await mongoose.connection.db
      .collection('users')
      .findOne(
        { _id: new mongoose.Types.ObjectId(String(req.user.id)) },
        { projection: { dodoSubscriptionId: 1 } },
      );
    if (!isMock() && user?.dodoSubscriptionId) {
      const provider = await setProviderCancel(user.dodoSubscriptionId, true);
      if (!provider.ok) {
        return res.status(502).json({
          message: 'The payment provider rejected the plan change. No changes were applied.',
        });
      }
    }
    const periodEnd = summary.currentPeriodEnd ? new Date(summary.currentPeriodEnd) : null;
    const hasFuturePeriodEnd = periodEnd && periodEnd.getTime() > Date.now();
    if (!isMock() && hasFuturePeriodEnd) {
      // Downgrades take effect at the end of the current paid period.
      await usage.setPendingPlanChange(req.user.id, {
        productKey,
        tier: product.tier,
        effectiveAt: periodEnd,
      });
      await usage.setCancelAtPeriodEnd(req.user.id, true);
      return res.json({
        ok: true,
        tier: product.tier,
        pending: true,
        effectiveAt: periodEnd.toISOString(),
      });
    }
    if (typeof usage.clearPendingPlanChange === 'function') {
      await usage.clearPendingPlanChange(req.user.id);
    }
    await usage.setSubscription(req.user.id, product.tier, 'active', productKey);
    await usage.setCancelAtPeriodEnd(req.user.id, false);
    return res.json({ ok: true, tier: product.tier });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
});

/* the caller's own receipts + GST plan invoices, newest first */
router.get('/invoices', authed, async (req, res) => {
  try {
    const [rows, planInvoices] = await Promise.all([
      BillingPayment.find({ userId: req.user.id }).sort({ createdAt: -1 }).limit(100).lean(),
      indiaInvoices.listUserPlanInvoices(req.user.id),
    ]);
    const planByRef = new Map();
    for (const invoice of planInvoices) {
      if (invoice.referenceId) planByRef.set(String(invoice.referenceId), invoice);
    }
    const matchedIds = new Set();
    const paymentInvoices = rows.map((row) => {
      const matched = planByRef.get(indiaInvoices.planInvoiceReference(row.source, row.externalId));
      if (matched) matchedIds.add(String(matched.id));
      return {
        id: String(row._id),
        date: row.createdAt,
        source: row.source,
        product: row.product || row.productId || null,
        tier: row.tier || null,
        pack: row.pack || null,
        kind: row.kind,
        amount: row.amount,
        currency: row.currency || 'INR',
        status: row.status || 'paid',
        externalId: row.externalId,
        downloadUrl: `/api/billing/invoices/${String(row._id)}/download`,
        ...(matched
          ? {
              invoiceId: matched.id,
              invoiceNumber: matched.invoiceNumber,
              tax: {
                gstRate: matched.gstRate,
                taxableValueInr: matched.taxableValueInr,
                cgst: matched.cgst,
                sgst: matched.sgst,
                igst: matched.igst,
                totalGstInr: matched.totalGstInr,
                grandTotalInr: matched.grandTotalInr,
                interState: matched.interState,
                placeOfSupply: matched.placeOfSupply,
              },
              gstin: {
                seller: matched.sellerGstin || null,
                buyer: matched.buyerGstin || null,
              },
              downloadUrl: `/api/billing/invoices/${matched.id}/download`,
            }
          : {}),
      };
    });
    const taxInvoices = planInvoices
      .filter((invoice) => !matchedIds.has(String(invoice.id)))
      .map((invoice) => ({
        id: invoice.id,
        date: invoice.date || invoice.createdAt,
        source: 'plan_invoice',
        product: invoice.planId || null,
        tier: null,
        pack: null,
        kind: 'tax_invoice',
        amount: invoice.grandTotalInr,
        currency: invoice.currency || 'INR',
        status: invoice.status || 'issued',
        externalId: invoice.referenceId || null,
        invoiceNumber: invoice.invoiceNumber,
        tax: {
          gstRate: invoice.gstRate,
          taxableValueInr: invoice.taxableValueInr,
          cgst: invoice.cgst,
          sgst: invoice.sgst,
          igst: invoice.igst,
          totalGstInr: invoice.totalGstInr,
          grandTotalInr: invoice.grandTotalInr,
          interState: invoice.interState,
          placeOfSupply: invoice.placeOfSupply,
        },
        gstin: {
          seller: invoice.sellerGstin || null,
          buyer: invoice.buyerGstin || null,
        },
        downloadUrl: `/api/billing/invoices/${invoice.id}/download`,
      }));
    return res.json({ invoices: [...paymentInvoices, ...taxInvoices] });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
});

/* downloadable PDF receipt / GST tax invoice for the caller's own rows */
router.get('/invoices/:id/download', authed, async (req, res) => {
  try {
    const { buildInvoicePdf } = require('@librechat/api');
    const planInvoice = await indiaInvoices.getPlanInvoice(req.user.id, req.params.id);
    let lines = [];
    let filename = 'invoice.pdf';
    if (planInvoice) {
      filename = `${planInvoice.invoiceNumber || 'plan-invoice'}.pdf`;
      lines = [
        `Invoice: ${planInvoice.invoiceNumber || ''}`,
        `Date: ${planInvoice.date || ''}`,
        `Plan: ${planInvoice.planName || planInvoice.planId || ''}`,
        `Amount (INR, incl. GST): ${Number(planInvoice.grandTotalInr ?? planInvoice.amountInr ?? 0).toFixed(2)}`,
        `Taxable value: ${Number(planInvoice.taxableValueInr ?? 0).toFixed(2)}`,
        `GST rate: ${planInvoice.gstRate ?? 18}%`,
        `CGST: ${Number(planInvoice.cgst ?? 0).toFixed(2)}  SGST: ${Number(planInvoice.sgst ?? 0).toFixed(2)}  IGST: ${Number(planInvoice.igst ?? 0).toFixed(2)}`,
        `Total GST: ${Number(planInvoice.totalGstInr ?? 0).toFixed(2)}`,
        `Place of supply: ${planInvoice.placeOfSupply || ''}`,
        `Seller GSTIN: ${planInvoice.sellerGstin || '-'}`,
        `Buyer GSTIN: ${planInvoice.buyerGstin || '-'}`,
        `Reference: ${planInvoice.referenceId || '-'}`,
      ];
    } else {
      const row = await BillingPayment.findOne({ _id: req.params.id, userId: req.user.id }).lean();
      if (!row) return res.status(404).json({ message: 'Invoice not found' });
      filename = `${row.source}-${row.externalId || row._id}.pdf`;
      lines = [
        `Receipt: ${row.source} ${row.externalId || ''}`,
        `Date: ${row.createdAt ? new Date(row.createdAt).toISOString() : ''}`,
        `Product: ${row.product || row.productId || ''}`,
        `Kind: ${row.kind || ''}`,
        `Amount (INR): ${Number(row.amount || 0).toFixed(2)}`,
        `Status: ${row.status || 'paid'}`,
        `Seller GSTIN: ${process.env.SELLER_GSTIN || '-'}`,
      ];
    }
    const pdf = buildInvoicePdf({ title: 'Baanzon Chat - GST Invoice', lines });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${filename.replace(/[^A-Za-z0-9._-]/g, '_')}"`,
    );
    res.setHeader('Cache-Control', 'no-store');
    return res.send(pdf);
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
});

/* mock purchase (mock mode only, authed) */
router.post('/mock/purchase', authed, async (req, res) => {
  if (!isMock()) return res.status(403).json({ message: 'mock only' });
  try {
    const { tier, cycle, pack } = req.body || {};
    if (pack && PACKS[pack]) {
      await usage.grantPack(req.user.id, PACKS[pack].credits, PACKS[pack].validDays);
      return res.json({ ok: true, pack, credits: PACKS[pack].credits });
    }
    const product = PRODUCTS[(tier || '').toLowerCase()];
    if (!product) return res.status(400).json({ message: 'Unknown tier' });
    await usage.setSubscription(req.user.id, product.tier, 'active');
    return res.json({ ok: true, tier: product.tier, cycle });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
});

module.exports = router;
module.exports.verifyWebhookSignature = verifyWebhookSignature;
