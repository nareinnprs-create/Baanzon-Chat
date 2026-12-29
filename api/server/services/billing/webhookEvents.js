/**
 * Durable webhook event claim/dedupe backed by the `billingwebhookevents`
 * collection (unique `eventId`, 30-day TTL). A row is claimed as `processing`
 * before side effects; on success it becomes `processed`/`ignored`, and on
 * failure the claim is released so the provider's retry can run again.
 */
const { BillingWebhookEvent } = require('~/db/models');

function isDuplicateKeyError(err) {
  return Boolean(err && (err.code === 11000 || err.code === 11001));
}

function scopedEventId(scope, eventId) {
  return `${scope}:${eventId}`;
}

async function claimEvent({ scope = 'dodo', eventId, type = '' }) {
  if (!eventId) {
    throw new Error('webhook event id is required');
  }
  const key = scopedEventId(scope, String(eventId));
  try {
    const record = await BillingWebhookEvent.create({
      eventId: key,
      type,
      status: 'processing',
    });
    return { claimed: true, duplicate: false, key, record };
  } catch (err) {
    if (!isDuplicateKeyError(err)) {
      throw err;
    }
    const existing = await BillingWebhookEvent.findOne({ eventId: key });
    if (existing && (existing.status === 'processed' || existing.status === 'ignored')) {
      return { claimed: false, duplicate: true, key, record: existing };
    }
    // A stale `processing` row means a previous attempt crashed; allow an
    // idempotent retry instead of treating it as already handled.
    return { claimed: true, duplicate: false, key, record: existing };
  }
}

async function markEventProcessed(key, status = 'processed') {
  if (!key) return;
  try {
    await BillingWebhookEvent.updateOne(
      { eventId: key },
      { $set: { status, processedAt: new Date() } },
    );
  } catch {
    // Claim expiry still bounds redelivery; processing already succeeded.
  }
}

async function releaseEvent(key) {
  if (!key) return;
  try {
    await BillingWebhookEvent.deleteOne({ eventId: key });
  } catch {
    // Retry after claim TTL; do not mask the original failure.
  }
}

module.exports = { claimEvent, markEventProcessed, releaseEvent, scopedEventId };
