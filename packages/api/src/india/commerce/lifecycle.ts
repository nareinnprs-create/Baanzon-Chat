import {
  INDIA_CREDIT_GRANT_KIND,
  INDIA_PAYMENT_KIND,
  INDIA_REFERRAL_KIND,
  computeIndiaCreditBalance,
  listIndiaCreditGrants,
  toGrantEntry,
  type IndiaCreditGrantEntry,
} from './credits';
import {
  findIndiaPaymentPlan,
  generateIndiaPlanInvoice,
  planExpiry,
  renewIndiaPlan,
  type IndiaPayment,
  type IndiaPlanInvoice,
} from './payments';
import {
  CommerceError,
  hydrateRecord,
  requireString,
  type IndiaStore,
  type IndiaStoreRecord,
} from './errors';

export const INDIA_PLAN_SUBSCRIPTION_KIND = 'india_credit_subscription';
export const INDIA_RENEWAL_DEFAULT_MAX_ATTEMPTS = 3;
export const INDIA_RENEWAL_RETRY_MS = 24 * 60 * 60 * 1000;

export type IndiaPlanSubscriptionStatus = 'active' | 'dunning' | 'suspended' | 'cancelled';

export interface IndiaPlanSubscription {
  id: string;
  planId: string;
  planName: string;
  status: IndiaPlanSubscriptionStatus;
  nextRenewalAt: string;
  lastRenewedAt: string | null;
  renewalCount: number;
  dunningAttempts: number;
  lastAttemptAt: string | null;
  lastFailureReason: string | null;
  cancelledAt: string | null;
  createdAt?: string;
  updatedAt?: string;
}

function toSubscription(record: IndiaStoreRecord): IndiaPlanSubscription {
  const data = record.data ?? {};
  const rawStatus = String(data.status ?? 'active');
  const status: IndiaPlanSubscriptionStatus =
    rawStatus === 'dunning' || rawStatus === 'suspended' || rawStatus === 'cancelled'
      ? rawStatus
      : 'active';
  return {
    id: record.id,
    planId: String(data.planId ?? ''),
    planName: String(data.planName ?? ''),
    status,
    nextRenewalAt: String(data.nextRenewalAt ?? ''),
    lastRenewedAt: typeof data.lastRenewedAt === 'string' ? data.lastRenewedAt : null,
    renewalCount: Number(data.renewalCount) || 0,
    dunningAttempts: Number(data.dunningAttempts) || 0,
    lastAttemptAt: typeof data.lastAttemptAt === 'string' ? data.lastAttemptAt : null,
    lastFailureReason: typeof data.lastFailureReason === 'string' ? data.lastFailureReason : null,
    cancelledAt: typeof data.cancelledAt === 'string' ? data.cancelledAt : null,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

function nextRenewalFor(planId: string, now: Date): string {
  const plan = findIndiaPaymentPlan(planId);
  return (
    planExpiry(plan.period, now) ?? new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString()
  );
}

export async function listIndiaPlanSubscriptions(params: {
  db: IndiaStore;
  userId: string;
}): Promise<{ subscriptions: IndiaPlanSubscription[] }> {
  const records = await params.db.listIndiaRecords(params.userId, INDIA_PLAN_SUBSCRIPTION_KIND, {
    limit: 200,
  });
  return { subscriptions: records.map(toSubscription) };
}

export async function enrollIndiaPlanSubscription(params: {
  db: IndiaStore;
  userId: string;
  planId: unknown;
  now?: Date;
}): Promise<{ ok: true; created: boolean; subscription: IndiaPlanSubscription }> {
  const planId = requireString(params.planId, 'planId', { maxLength: 80 });
  const plan = findIndiaPaymentPlan(planId);
  if (plan.period === 'pack') {
    throw new CommerceError(
      400,
      'Credit packs do not expire and cannot be enrolled in recurring renewal',
    );
  }
  const now = params.now ?? new Date();
  const { subscriptions } = await listIndiaPlanSubscriptions(params);
  const existing = subscriptions.filter((subscription) => subscription.status !== 'cancelled');
  const samePlan = existing.find((subscription) => subscription.planId === plan.id);
  if (samePlan) {
    return { ok: true, created: false, subscription: samePlan };
  }
  if (existing.length > 0) {
    throw new CommerceError(409, 'An active subscription already exists for another plan');
  }
  const timestamp = now.toISOString();
  const record = await params.db.createIndiaRecord(params.userId, INDIA_PLAN_SUBSCRIPTION_KIND, {
    planId: plan.id,
    planName: plan.name,
    status: 'active',
    nextRenewalAt: nextRenewalFor(plan.id, now),
    lastRenewedAt: null,
    renewalCount: 0,
    dunningAttempts: 0,
    lastAttemptAt: null,
    lastFailureReason: null,
    cancelledAt: null,
    createdAt: timestamp,
    updatedAt: timestamp,
  });
  return { ok: true, created: true, subscription: toSubscription(record) };
}

export async function cancelIndiaPlanSubscription(params: {
  db: IndiaStore;
  userId: string;
  subscriptionId: unknown;
  now?: Date;
}): Promise<{ ok: true; idempotent: boolean; subscription: IndiaPlanSubscription }> {
  const subscriptionId = requireString(params.subscriptionId, 'subscriptionId', { maxLength: 100 });
  const now = params.now ?? new Date();
  const record = await params.db.getIndiaRecord(
    params.userId,
    INDIA_PLAN_SUBSCRIPTION_KIND,
    subscriptionId,
  );
  if (!record) {
    throw new CommerceError(404, `Unknown subscription: ${subscriptionId}`);
  }
  const current = toSubscription(record);
  if (current.status === 'cancelled') {
    return { ok: true, idempotent: true, subscription: current };
  }
  const timestamp = now.toISOString();
  const patch = {
    ...record.data,
    status: 'cancelled',
    cancelledAt: timestamp,
    updatedAt: timestamp,
  };
  const updated =
    params.db.updateIndiaRecordIf && record.data.status !== undefined
      ? await params.db.updateIndiaRecordIf(
          params.userId,
          INDIA_PLAN_SUBSCRIPTION_KIND,
          subscriptionId,
          { status: current.status },
          patch,
        )
      : await params.db.updateIndiaRecord(
          params.userId,
          INDIA_PLAN_SUBSCRIPTION_KIND,
          subscriptionId,
          patch,
        );
  if (!updated) {
    const latest = await params.db.getIndiaRecord(
      params.userId,
      INDIA_PLAN_SUBSCRIPTION_KIND,
      subscriptionId,
    );
    if (!latest) {
      throw new CommerceError(404, `Unknown subscription: ${subscriptionId}`);
    }
    const latestSubscription = toSubscription(latest);
    if (latestSubscription.status === 'cancelled') {
      return { ok: true, idempotent: true, subscription: latestSubscription };
    }
    throw new CommerceError(409, 'Subscription state changed; retry cancellation');
  }
  return { ok: true, idempotent: false, subscription: toSubscription(updated) };
}

async function updateSubscriptionRecord(
  db: IndiaStore,
  userId: string,
  subscription: IndiaPlanSubscription,
  fields: Record<string, unknown>,
): Promise<{ subscription: IndiaPlanSubscription; changed: boolean } | null> {
  const record = await db.getIndiaRecord(userId, INDIA_PLAN_SUBSCRIPTION_KIND, subscription.id);
  if (!record) {
    return null;
  }
  const patch = { ...record.data, ...fields };
  if (
    db.updateIndiaRecordIf &&
    record.data.status !== undefined &&
    record.data.nextRenewalAt !== undefined
  ) {
    const updated = await db.updateIndiaRecordIf(
      userId,
      INDIA_PLAN_SUBSCRIPTION_KIND,
      subscription.id,
      { status: subscription.status, nextRenewalAt: subscription.nextRenewalAt },
      patch,
    );
    if (updated) {
      return { subscription: toSubscription(updated), changed: true };
    }
    const latest = await db.getIndiaRecord(userId, INDIA_PLAN_SUBSCRIPTION_KIND, subscription.id);
    return latest ? { subscription: toSubscription(latest), changed: false } : null;
  }
  const updated = await db.updateIndiaRecord(
    userId,
    INDIA_PLAN_SUBSCRIPTION_KIND,
    subscription.id,
    patch,
  );
  return updated ? { subscription: toSubscription(updated), changed: true } : null;
}

export interface IndiaRenewalRenewed {
  subscription: IndiaPlanSubscription;
  grant: IndiaCreditGrantEntry;
  created: boolean;
  invoice?: IndiaPlanInvoice;
}

export interface IndiaRenewalFailed {
  subscription: IndiaPlanSubscription;
  attempts: number;
  suspended: boolean;
  reason: string;
}

export type IndiaRenewalGrantFn = (args: {
  db: IndiaStore;
  userId: string;
  planId: string;
  referenceId: string;
  metadata: Record<string, unknown>;
  now: Date;
}) => Promise<{ grant: IndiaCreditGrantEntry; created: boolean }>;

/**
 * Processes due recurring plan renewals for one user. Each successful cycle
 * grants the plan credits idempotently (reference includes the subscription id
 * and due timestamp) and advances nextRenewalAt; failures move the
 * subscription to dunning and then suspended after maxAttempts. A scheduler
 * can invoke this per user on its own interval; no payment provider is called.
 */
export async function runIndiaPlanRenewals(params: {
  db: IndiaStore;
  userId: string;
  now?: Date;
  maxAttempts?: number;
  maxRenewals?: number;
  renew?: IndiaRenewalGrantFn;
}): Promise<{
  ok: true;
  processed: number;
  renewedCount: number;
  failedCount: number;
  renewed: IndiaRenewalRenewed[];
  failed: IndiaRenewalFailed[];
}> {
  const { db, userId } = params;
  const now = params.now ?? new Date();
  const nowIso = now.toISOString();
  const maxAttempts = Math.max(
    1,
    Math.floor(params.maxAttempts ?? INDIA_RENEWAL_DEFAULT_MAX_ATTEMPTS),
  );
  const maxRenewals = Math.max(1, Math.floor(params.maxRenewals ?? 50));
  const { subscriptions } = await listIndiaPlanSubscriptions({ db, userId });
  const due = subscriptions
    .filter(
      (subscription) =>
        (subscription.status === 'active' || subscription.status === 'dunning') &&
        subscription.nextRenewalAt !== '' &&
        subscription.nextRenewalAt <= nowIso,
    )
    .slice(0, maxRenewals);
  const renewed: IndiaRenewalRenewed[] = [];
  const failed: IndiaRenewalFailed[] = [];

  for (const subscription of due) {
    const referenceId = `renewal:${subscription.id}:${subscription.nextRenewalAt}`;
    try {
      const plan = findIndiaPaymentPlan(subscription.planId);
      const result = params.renew
        ? await params.renew({
            db,
            userId,
            planId: subscription.planId,
            referenceId,
            metadata: { subscriptionId: subscription.id, cycle: subscription.nextRenewalAt },
            now,
          })
        : await renewIndiaPlan({
            db,
            userId,
            planId: subscription.planId,
            source: 'renewal',
            referenceId,
            metadata: { subscriptionId: subscription.id, cycle: subscription.nextRenewalAt },
            now,
          });
      const outcome = await updateSubscriptionRecord(db, userId, subscription, {
        status: 'active',
        lastRenewedAt: nowIso,
        nextRenewalAt: planExpiry(plan.period, now) ?? nextRenewalFor(plan.id, now),
        renewalCount: subscription.renewalCount + 1,
        dunningAttempts: 0,
        lastAttemptAt: nowIso,
        lastFailureReason: null,
        updatedAt: nowIso,
      });
      if (!outcome || !outcome.changed) {
        continue;
      }
      let invoice: IndiaPlanInvoice | undefined;
      try {
        const invoiceResult = await generateIndiaPlanInvoice({
          db,
          userId,
          planId: subscription.planId,
          amountInr: plan.priceInr,
          referenceId,
          subscriptionId: subscription.id,
          now,
        });
        invoice = invoiceResult.invoice;
      } catch {
        // renewal credits were granted; invoice generation is idempotent and retryable
      }
      renewed.push({
        subscription: outcome.subscription,
        grant: result.grant,
        created: result.created,
        ...(invoice ? { invoice } : {}),
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      const attempts = subscription.dunningAttempts + 1;
      const suspended = attempts >= maxAttempts;
      const outcome = await updateSubscriptionRecord(db, userId, subscription, {
        status: suspended ? 'suspended' : 'dunning',
        dunningAttempts: attempts,
        lastAttemptAt: nowIso,
        lastFailureReason: reason.slice(0, 200),
        nextRenewalAt: new Date(now.getTime() + INDIA_RENEWAL_RETRY_MS).toISOString(),
        updatedAt: nowIso,
      });
      if (!outcome || !outcome.changed) {
        continue;
      }
      failed.push({
        subscription: outcome.subscription,
        attempts,
        suspended,
        reason: outcome.subscription.lastFailureReason ?? reason,
      });
    }
  }

  return {
    ok: true,
    processed: due.length,
    renewedCount: renewed.length,
    failedCount: failed.length,
    renewed,
    failed,
  };
}

export async function reverseIndiaCreditGrant(params: {
  db: IndiaStore;
  userId: string;
  grantId: unknown;
  reason?: unknown;
  now?: Date;
}): Promise<{
  ok: true;
  idempotent: boolean;
  grant: IndiaCreditGrantEntry;
  balance: number;
}> {
  const { db, userId } = params;
  const grantId = requireString(params.grantId, 'grantId', { maxLength: 100 });
  const now = params.now ?? new Date();
  const record = await db.getIndiaRecord(userId, INDIA_CREDIT_GRANT_KIND, grantId);
  if (!record) {
    throw new CommerceError(404, `Unknown credit grant: ${grantId}`);
  }
  const current = toGrantEntry(record);
  if (current.status === 'revoked') {
    return {
      ok: true,
      idempotent: true,
      grant: current,
      balance: await computeIndiaCreditBalance({ db, userId }),
    };
  }
  const timestamp = now.toISOString();
  const reason =
    typeof params.reason === 'string' && params.reason.trim()
      ? params.reason.trim().slice(0, 200)
      : 'reversed';
  const patch = {
    status: 'revoked',
    revokedAt: timestamp,
    revokedReason: reason,
    updatedAt: timestamp,
  };
  const updated =
    db.updateIndiaRecordIf && record.data.status !== undefined
      ? await db.updateIndiaRecordIf(
          userId,
          INDIA_CREDIT_GRANT_KIND,
          grantId,
          { status: 'granted' },
          patch,
        )
      : await db.updateIndiaRecord(userId, INDIA_CREDIT_GRANT_KIND, grantId, patch);
  if (!updated) {
    const latest = await db.getIndiaRecord(userId, INDIA_CREDIT_GRANT_KIND, grantId);
    if (!latest) {
      throw new CommerceError(404, `Unknown credit grant: ${grantId}`);
    }
    const latestGrant = toGrantEntry(latest);
    if (latestGrant.status === 'revoked') {
      return {
        ok: true,
        idempotent: true,
        grant: latestGrant,
        balance: await computeIndiaCreditBalance({ db, userId }),
      };
    }
    throw new CommerceError(409, 'Credit grant state changed; retry reversal');
  }
  return {
    ok: true,
    idempotent: false,
    grant: toGrantEntry(updated),
    balance: await computeIndiaCreditBalance({ db, userId }),
  };
}

export interface IndiaPaymentRefundResult {
  ok: true;
  idempotent: boolean;
  partial: boolean;
  payment: IndiaPayment;
  revokedGrantIds: string[];
  reversedReferralIds: string[];
  reversedCredits: number;
  debt: boolean;
  balance: number;
}

/**
 * Reverses a paid payment (fully, or partially when `amountInr` is given):
 * marks it refunded/partially_refunded, revokes payment-linked credit grants
 * (proportionally for partial refunds, which can leave a negative credit
 * balance as debt) and reverses referral rewards on full refunds. Idempotent
 * on repeat calls and scoped to the owning user.
 */
export async function reverseIndiaPaymentCredits(params: {
  db: IndiaStore;
  userId: string;
  paymentId: unknown;
  amountInr?: unknown;
  reason?: unknown;
  now?: Date;
}): Promise<IndiaPaymentRefundResult> {
  const { db, userId } = params;
  const paymentId = requireString(params.paymentId, 'paymentId', { maxLength: 100 });
  const now = params.now ?? new Date();
  const timestamp = now.toISOString();
  const reason =
    typeof params.reason === 'string' && params.reason.trim()
      ? params.reason.trim().slice(0, 200)
      : 'refund_requested';
  const record = await db.getIndiaRecord(userId, INDIA_PAYMENT_KIND, paymentId);
  if (!record) {
    throw new CommerceError(404, 'Payment not found');
  }
  let payment = hydrateRecord<IndiaPayment>(record);
  let idempotent = false;
  let partial = false;
  let reversedCredits = 0;
  const alreadyRefunded = Number(payment.refundedAmountInr) || 0;
  const paidAmount = Number(payment.amountInr) || 0;
  const requestedAmount =
    params.amountInr === undefined || params.amountInr === null || params.amountInr === ''
      ? null
      : Number(params.amountInr);
  if (requestedAmount !== null && (!Number.isFinite(requestedAmount) || requestedAmount <= 0)) {
    throw new CommerceError(400, 'amountInr must be a positive number');
  }
  if (payment.status === 'refunded') {
    idempotent = true;
  } else if (payment.status !== 'paid' && payment.status !== 'partially_refunded') {
    throw new CommerceError(409, 'Only paid payments can be refunded');
  } else {
    const remainingAmount = Math.max(0, paidAmount - alreadyRefunded);
    if (requestedAmount !== null && requestedAmount > remainingAmount + 0.005) {
      throw new CommerceError(409, 'Refund amount exceeds the remaining refundable amount');
    }
    const refundAmount = requestedAmount ?? remainingAmount;
    const full = remainingAmount <= 0.005 || refundAmount >= remainingAmount - 0.005;
    const nextRefunded = full ? paidAmount : alreadyRefunded + refundAmount;
    partial = !full;
    const patch = {
      status: full ? 'refunded' : 'partially_refunded',
      refundedAmountInr: nextRefunded,
      refundedAt: timestamp,
      refundReason: reason,
      updatedAt: timestamp,
    };
    const expectedStatus = payment.status;
    const updated =
      db.updateIndiaRecordIf && record.data.status !== undefined
        ? await db.updateIndiaRecordIf(
            userId,
            INDIA_PAYMENT_KIND,
            paymentId,
            { status: expectedStatus },
            patch,
          )
        : await db.updateIndiaRecord(userId, INDIA_PAYMENT_KIND, paymentId, patch);
    if (!updated) {
      const latest = await db.getIndiaRecord(userId, INDIA_PAYMENT_KIND, paymentId);
      if (!latest) {
        throw new CommerceError(404, 'Payment not found');
      }
      const latestPayment = hydrateRecord<IndiaPayment>(latest);
      if (
        latestPayment.status === 'refunded' ||
        (partial && latestPayment.refundedAmountInr === nextRefunded)
      ) {
        payment = latestPayment;
        idempotent = true;
        partial = latestPayment.status === 'partially_refunded';
      } else {
        throw new CommerceError(409, 'Payment state changed; retry refund');
      }
    } else {
      payment = hydrateRecord<IndiaPayment>(updated);
    }
    if (!idempotent && partial) {
      const totalCredits = Number(payment.credits) || 0;
      const previouslyReversed = Number(payment.refundedCredits) || 0;
      const targetReversed =
        paidAmount > 0 ? Math.floor((totalCredits * nextRefunded) / paidAmount) : totalCredits;
      reversedCredits = Math.max(0, targetReversed - previouslyReversed);
      if (reversedCredits > 0) {
        await db.createIndiaRecord(userId, INDIA_CREDIT_GRANT_KIND, {
          planId: payment.planId,
          planName: payment.planName,
          credits: -reversedCredits,
          amountInr: -refundAmount,
          source: 'payment',
          status: 'granted',
          referenceId: paymentId,
          metadata: { partialRefund: true, refundAmountInr: refundAmount },
          createdAt: timestamp,
          revokedAt: null,
          revokedReason: null,
        });
      }
      await db.updateIndiaRecord(userId, INDIA_PAYMENT_KIND, paymentId, {
        refundedCredits: previouslyReversed + reversedCredits,
      });
    }
  }

  const grants = partial ? [] : await listIndiaCreditGrants({ db, userId });
  const revokedGrantIds: string[] = [];
  for (const grant of grants) {
    if (
      grant.status !== 'granted' ||
      grant.source !== 'payment' ||
      grant.referenceId !== paymentId
    ) {
      continue;
    }
    const reversed = await reverseIndiaCreditGrant({
      db,
      userId,
      grantId: grant.id,
      reason: `payment_refund:${reason}`,
      now,
    });
    if (!reversed.idempotent) {
      revokedGrantIds.push(reversed.grant.id);
    }
  }

  const ownReferrals = await db.listIndiaRecords(userId, INDIA_REFERRAL_KIND, { limit: 200 });
  const referralMap = new Map<string, { ownerId: string; record: IndiaStoreRecord }>();
  for (const record of ownReferrals) {
    referralMap.set(record.id, { ownerId: userId, record });
  }
  const lookup = (
    db as IndiaStore & {
      findIndiaRecordsByFilter?: (
        kind: string,
        filter: Record<string, unknown>,
      ) => Promise<Array<IndiaStoreRecord & { user?: string }>>;
    }
  ).findIndiaRecordsByFilter;
  if (typeof lookup === 'function') {
    try {
      const globalReferrals = await lookup(INDIA_REFERRAL_KIND, { paymentId });
      for (const record of globalReferrals ?? []) {
        const ownerId = typeof record.user === 'string' && record.user ? record.user : userId;
        referralMap.set(record.id, { ownerId, record });
      }
    } catch {
      // global lookup unavailable; own referrals are still reversed below
    }
  }
  const reversedReferralIds: string[] = [];
  for (const { ownerId, record: referralRecord } of partial ? [] : referralMap.values()) {
    if (
      referralRecord.data?.paymentId !== paymentId ||
      referralRecord.data?.status !== 'rewarded'
    ) {
      continue;
    }
    const referralPatch = {
      status: 'reversed',
      reversedAt: timestamp,
      reversalReason: reason,
      updatedAt: timestamp,
    };
    const updatedReferral =
      db.updateIndiaRecordIf && referralRecord.data.status !== undefined
        ? await db.updateIndiaRecordIf(
            ownerId,
            INDIA_REFERRAL_KIND,
            referralRecord.id,
            { status: 'rewarded' },
            referralPatch,
          )
        : await db.updateIndiaRecord(
            ownerId,
            INDIA_REFERRAL_KIND,
            referralRecord.id,
            referralPatch,
          );
    if (updatedReferral) {
      reversedReferralIds.push(updatedReferral.id);
    }
  }

  const balance = await computeIndiaCreditBalance({ db, userId });
  return {
    ok: true,
    idempotent,
    partial,
    payment,
    revokedGrantIds,
    reversedReferralIds,
    reversedCredits,
    debt: balance < 0,
    balance,
  };
}
