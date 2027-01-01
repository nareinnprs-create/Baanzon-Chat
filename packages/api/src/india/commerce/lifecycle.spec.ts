import type { IndiaStore, IndiaStoreRecord } from './errors';
import {
  INDIA_PLAN_SUBSCRIPTION_KIND,
  cancelIndiaPlanSubscription,
  enrollIndiaPlanSubscription,
  listIndiaPlanSubscriptions,
  reverseIndiaCreditGrant,
  reverseIndiaPaymentCredits,
  runIndiaPlanRenewals,
} from './lifecycle';
import {
  INDIA_CREDIT_BALANCE_KIND,
  computeIndiaCreditBalance,
  createIndiaCreditGuard,
  listIndiaCreditGrants,
  listIndiaCreditUsage,
} from './credits';
import {
  applyReferralCode,
  createIndiaUpiPayment,
  getIndiaPaymentCredits,
  grantIndiaPlanCredits,
  verifyIndiaUpiPayment,
} from './payments';

const USER_ID = '507f1f77bcf86cd799439011';
const OTHER_USER = '507f1f77bcf86cd799439012';
const NOW = new Date('2026-12-26T10:00:00.000Z');
const ENFORCED_ENV = { INDIA_ENFORCEMENT_ENABLED: 'true' } as NodeJS.ProcessEnv;

function makeStore() {
  const rows = new Map<string, Required<IndiaStoreRecord>>();
  let seq = 0;
  const clone = (row: Required<IndiaStoreRecord>) => ({ ...row, data: { ...row.data } });
  const store: IndiaStore = {
    async createIndiaRecord(userId, kind, data) {
      seq += 1;
      const id = `rec${String(seq).padStart(4, '0')}`;
      const row = {
        id,
        user: userId,
        kind,
        data: { ...data },
        createdAt: NOW.toISOString(),
        updatedAt: NOW.toISOString(),
      };
      rows.set(id, row);
      return clone(row);
    },
    async listIndiaRecords(userId, kind, options = {}) {
      let list = [...rows.values()].filter((row) => row.user === userId && row.kind === kind);
      if (options.filter) {
        list = list.filter((row) =>
          Object.entries(options.filter as Record<string, unknown>).every(
            ([key, value]) => row.data[key] === value,
          ),
        );
      }
      if (options.sort === 'asc') {
        list.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
      } else {
        list.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
      }
      return list.slice(0, options.limit ?? 50).map(clone);
    },
    async getIndiaRecord(userId, kind, id) {
      const row = rows.get(id);
      return row && row.user === userId && row.kind === kind ? clone(row) : null;
    },
    async updateIndiaRecord(userId, kind, id, patch) {
      const row = rows.get(id);
      if (!row || row.user !== userId || row.kind !== kind) return null;
      row.data = { ...row.data, ...patch };
      row.updatedAt = NOW.toISOString();
      return clone(row);
    },
    async updateIndiaRecordIf(userId, kind, id, expected, patch) {
      const row = rows.get(id);
      if (!row || row.user !== userId || row.kind !== kind) return null;
      for (const [key, value] of Object.entries(expected)) {
        if (row.data[key] !== value) return null;
      }
      row.data = { ...row.data, ...patch };
      row.updatedAt = NOW.toISOString();
      return clone(row);
    },
    async deleteIndiaRecord(userId, kind, id) {
      const row = rows.get(id);
      if (!row || row.user !== userId || row.kind !== kind) return false;
      rows.delete(id);
      return true;
    },
  };
  return { store, rows };
}

async function seedPaidCredits(store: IndiaStore, credits: number) {
  await store.createIndiaRecord(USER_ID, 'india_payment', {
    planId: 'sme-credit-pack',
    planName: 'SME Micro-Credit Pack',
    amountInr: 149,
    currency: 'INR',
    credits,
    purpose: 'Seed',
    status: 'paid',
    provider: 'mock',
    mode: 'mock',
    tr: `BZ${credits}`,
    upiUri: 'upi://pay?pa=mock@baanzon',
    qrPayload: 'upi://pay?pa=mock@baanzon',
    providerTxnId: 'TXN-SEED',
    paidAt: NOW.toISOString(),
  });
}

describe('atomic India credit debits (G1/G2)', () => {
  it('prevents concurrent overdraw with conditional balance updates', async () => {
    const { store, rows } = makeStore();
    await seedPaidCredits(store, 10);
    const updateIf = jest.spyOn(store, 'updateIndiaRecordIf');
    const guard = createIndiaCreditGuard({ db: store, env: ENFORCED_ENV, now: () => NOW });

    const results = await Promise.allSettled([
      guard.charge({ userId: USER_ID, action: 'invoice.create' }),
      guard.charge({ userId: USER_ID, action: 'invoice.create' }),
      guard.charge({ userId: USER_ID, action: 'invoice.create' }),
    ]);
    const fulfilled = results.filter((result) => result.status === 'fulfilled');
    const rejected = results.filter((result) => result.status === 'rejected');
    expect(fulfilled.length).toBeLessThanOrEqual(2);
    expect(fulfilled.length).toBeGreaterThanOrEqual(1);
    expect(rejected).toHaveLength(3 - fulfilled.length);
    for (const result of rejected) {
      expect((result as PromiseRejectedResult).reason).toMatchObject({
        status: 402,
        details: { code: 'insufficient_credits', action: 'invoice.create' },
      });
    }

    const balance = await computeIndiaCreditBalance({ db: store, userId: USER_ID });
    expect(balance).toBe(10 - fulfilled.length * 5);
    expect(balance).toBeGreaterThanOrEqual(0);
    const usage = await listIndiaCreditUsage({ db: store, userId: USER_ID });
    expect(usage.filter((entry) => entry.status === 'committed')).toHaveLength(fulfilled.length);
    const balanceRecords = [...rows.values()].filter(
      (row) => row.kind === INDIA_CREDIT_BALANCE_KIND,
    );
    expect(balanceRecords).toHaveLength(1);
    expect(balanceRecords[0].data.balance).toBe(balance);
    expect(updateIf).toHaveBeenCalledWith(
      USER_ID,
      INDIA_CREDIT_BALANCE_KIND,
      balanceRecords[0].id,
      expect.objectContaining({ balance: expect.any(Number) }),
      expect.objectContaining({ balance: expect.any(Number) }),
    );
  });

  it('reconciles the balance record with new payments and rejects a third sequential debit', async () => {
    const { store } = makeStore();
    await seedPaidCredits(store, 10);
    const guard = createIndiaCreditGuard({ db: store, env: ENFORCED_ENV, now: () => NOW });

    const first = await guard.charge({ userId: USER_ID, action: 'invoice.create' });
    const second = await guard.charge({ userId: USER_ID, action: 'invoice.create' });
    expect(first).toMatchObject({ credits: 5, balanceAfter: 5 });
    expect(second).toMatchObject({ credits: 5, balanceAfter: 0 });
    await expect(guard.charge({ userId: USER_ID, action: 'invoice.create' })).rejects.toMatchObject(
      {
        status: 402,
        details: { code: 'insufficient_credits', balance: 0 },
      },
    );

    await seedPaidCredits(store, 5);
    const third = await guard.charge({ userId: USER_ID, action: 'invoice.create' });
    expect(third).toMatchObject({ credits: 5, balanceAfter: 0 });
    expect(await computeIndiaCreditBalance({ db: store, userId: USER_ID })).toBe(0);
    const usage = await listIndiaCreditUsage({ db: store, userId: USER_ID });
    expect(usage.filter((entry) => entry.status === 'committed')).toHaveLength(3);
  });
});

describe('recurring renewal, dunning and refund reversal (G1/G2)', () => {
  it('enrolls, lists, dedupes and cancels recurring subscriptions', async () => {
    const { store, rows } = makeStore();
    const enrolled = await enrollIndiaPlanSubscription({
      db: store,
      userId: USER_ID,
      planId: 'student-weekly',
      now: NOW,
    });
    expect(enrolled).toMatchObject({
      ok: true,
      created: true,
      subscription: {
        planId: 'student-weekly',
        planName: 'Student Weekly Pack',
        status: 'active',
        nextRenewalAt: '2027-01-02T10:00:00.000Z',
        renewalCount: 0,
        dunningAttempts: 0,
      },
    });
    expect(rows.get(enrolled.subscription.id)?.kind).toBe(INDIA_PLAN_SUBSCRIPTION_KIND);

    const again = await enrollIndiaPlanSubscription({
      db: store,
      userId: USER_ID,
      planId: 'student-weekly',
      now: NOW,
    });
    expect(again).toMatchObject({ ok: true, created: false });
    expect(again.subscription.id).toBe(enrolled.subscription.id);

    await expect(
      enrollIndiaPlanSubscription({ db: store, userId: USER_ID, planId: 'student-monthly' }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      enrollIndiaPlanSubscription({ db: store, userId: USER_ID, planId: 'student-credit-pack' }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      enrollIndiaPlanSubscription({ db: store, userId: USER_ID, planId: 'missing-plan' }),
    ).rejects.toMatchObject({ status: 404 });

    const listed = await listIndiaPlanSubscriptions({ db: store, userId: USER_ID });
    expect(listed.subscriptions).toHaveLength(1);

    const cancelled = await cancelIndiaPlanSubscription({
      db: store,
      userId: USER_ID,
      subscriptionId: enrolled.subscription.id,
      now: new Date('2026-12-27T10:00:00.000Z'),
    });
    expect(cancelled).toMatchObject({
      ok: true,
      idempotent: false,
      subscription: {
        status: 'cancelled',
        cancelledAt: '2026-12-27T10:00:00.000Z',
      },
    });
    const cancelledAgain = await cancelIndiaPlanSubscription({
      db: store,
      userId: USER_ID,
      subscriptionId: enrolled.subscription.id,
    });
    expect(cancelledAgain).toMatchObject({ ok: true, idempotent: true });
    await expect(
      cancelIndiaPlanSubscription({
        db: store,
        userId: OTHER_USER,
        subscriptionId: enrolled.subscription.id,
      }),
    ).rejects.toMatchObject({ status: 404 });

    const next = await enrollIndiaPlanSubscription({
      db: store,
      userId: USER_ID,
      planId: 'student-monthly',
      now: new Date('2026-12-28T10:00:00.000Z'),
    });
    expect(next).toMatchObject({ created: true, subscription: { planId: 'student-monthly' } });
  });

  it('renews due subscriptions idempotently and advances the cycle', async () => {
    const { store } = makeStore();
    const enrolled = await enrollIndiaPlanSubscription({
      db: store,
      userId: USER_ID,
      planId: 'student-weekly',
      now: NOW,
    });
    const beforeDue = await runIndiaPlanRenewals({
      db: store,
      userId: USER_ID,
      now: new Date('2027-01-01T10:00:00.000Z'),
    });
    expect(beforeDue).toMatchObject({ processed: 0, renewedCount: 0, failedCount: 0 });

    const dueNow = new Date('2027-01-03T10:00:00.000Z');
    const renewed = await runIndiaPlanRenewals({
      db: store,
      userId: USER_ID,
      now: dueNow,
    });
    expect(renewed).toMatchObject({ processed: 1, renewedCount: 1, failedCount: 0 });
    expect(renewed.renewed[0].subscription).toMatchObject({
      id: enrolled.subscription.id,
      status: 'active',
      renewalCount: 1,
      dunningAttempts: 0,
      lastRenewedAt: '2027-01-03T10:00:00.000Z',
      nextRenewalAt: '2027-01-10T10:00:00.000Z',
    });
    expect(renewed.renewed[0].grant).toMatchObject({
      planId: 'student-weekly',
      credits: 200,
      source: 'renewal',
    });
    expect(await computeIndiaCreditBalance({ db: store, userId: USER_ID })).toBe(200);

    const repeat = await runIndiaPlanRenewals({ db: store, userId: USER_ID, now: dueNow });
    expect(repeat).toMatchObject({ processed: 0, renewedCount: 0 });
    expect(await computeIndiaCreditBalance({ db: store, userId: USER_ID })).toBe(200);

    const nextCycle = await runIndiaPlanRenewals({
      db: store,
      userId: USER_ID,
      now: new Date('2027-01-11T10:00:00.000Z'),
    });
    expect(nextCycle).toMatchObject({ processed: 1, renewedCount: 1 });
    expect(nextCycle.renewed[0].subscription.renewalCount).toBe(2);
    expect(await computeIndiaCreditBalance({ db: store, userId: USER_ID })).toBe(400);
  });

  it('moves failed renewals to dunning and suspends after max attempts', async () => {
    const { store } = makeStore();
    const enrolled = await enrollIndiaPlanSubscription({
      db: store,
      userId: USER_ID,
      planId: 'student-weekly',
      now: NOW,
    });
    const failingRenew = jest.fn().mockRejectedValue(new Error('renewal charge declined'));
    const first = await runIndiaPlanRenewals({
      db: store,
      userId: USER_ID,
      now: new Date('2027-01-03T10:00:00.000Z'),
      maxAttempts: 3,
      renew: failingRenew,
    });
    expect(first).toMatchObject({ processed: 1, renewedCount: 0, failedCount: 1 });
    expect(first.failed[0]).toMatchObject({
      attempts: 1,
      suspended: false,
      reason: 'renewal charge declined',
      subscription: {
        status: 'dunning',
        dunningAttempts: 1,
        lastFailureReason: 'renewal charge declined',
        nextRenewalAt: '2027-01-04T10:00:00.000Z',
      },
    });

    const second = await runIndiaPlanRenewals({
      db: store,
      userId: USER_ID,
      now: new Date('2027-01-04T10:00:00.000Z'),
      maxAttempts: 3,
      renew: failingRenew,
    });
    expect(second.failed[0]).toMatchObject({
      attempts: 2,
      suspended: false,
      subscription: { status: 'dunning', dunningAttempts: 2 },
    });

    const third = await runIndiaPlanRenewals({
      db: store,
      userId: USER_ID,
      now: new Date('2027-01-05T10:00:00.000Z'),
      maxAttempts: 3,
      renew: failingRenew,
    });
    expect(third.failed[0]).toMatchObject({
      attempts: 3,
      suspended: true,
      subscription: { status: 'suspended', dunningAttempts: 3 },
    });
    const suspendedRun = await runIndiaPlanRenewals({
      db: store,
      userId: USER_ID,
      now: new Date('2027-01-10T10:00:00.000Z'),
      renew: failingRenew,
    });
    expect(suspendedRun.processed).toBe(0);
    expect(failingRenew).toHaveBeenCalledTimes(3);

    // A dunning subscription that recovers resets attempts and stays active.
    const recovered = makeStore();
    await enrollIndiaPlanSubscription({
      db: recovered.store,
      userId: USER_ID,
      planId: 'student-weekly',
      now: NOW,
    });
    await runIndiaPlanRenewals({
      db: recovered.store,
      userId: USER_ID,
      now: new Date('2027-01-03T10:00:00.000Z'),
      renew: failingRenew,
    });
    const success = await runIndiaPlanRenewals({
      db: recovered.store,
      userId: USER_ID,
      now: new Date('2027-01-04T10:00:00.000Z'),
    });
    expect(success).toMatchObject({ processed: 1, renewedCount: 1, failedCount: 0 });
    expect(success.renewed[0].subscription).toMatchObject({
      status: 'active',
      dunningAttempts: 0,
      lastFailureReason: null,
      renewalCount: 1,
    });
    expect(
      await listIndiaPlanSubscriptions({ db: recovered.store, userId: USER_ID }),
    ).toMatchObject({ subscriptions: [{ id: enrolled.subscription.id, status: 'active' }] });
  });

  it('reverses payment-linked grants and referral rewards on refund idempotently', async () => {
    const { store } = makeStore();
    const env = { NODE_ENV: 'test' } as NodeJS.ProcessEnv;
    await applyReferralCode({
      db: store,
      userId: USER_ID,
      body: { code: 'BZABCDEFGH' },
      env,
      now: NOW,
    });
    const created = await createIndiaUpiPayment({
      db: store,
      userId: USER_ID,
      body: { planId: 'sme-credit-pack' },
      env,
      now: NOW,
    });
    const verified = await verifyIndiaUpiPayment({
      db: store,
      userId: USER_ID,
      body: { paymentId: created.payment.id },
      env,
      now: NOW,
    });
    expect(verified.payment.status).toBe('paid');
    const before = await getIndiaPaymentCredits({ db: store, userId: USER_ID });
    expect(before.balance).toBe(650);
    expect(before.referralRewards.total).toBe(50);
    expect(before.grants).toHaveLength(1);

    const refunded = await reverseIndiaPaymentCredits({
      db: store,
      userId: USER_ID,
      paymentId: created.payment.id,
      reason: 'customer_request',
      now: new Date('2026-12-27T10:00:00.000Z'),
    });
    expect(refunded).toMatchObject({
      ok: true,
      idempotent: false,
      payment: {
        id: created.payment.id,
        status: 'refunded',
        refundReason: 'customer_request',
        refundedAt: '2026-12-27T10:00:00.000Z',
      },
      revokedGrantIds: [before.grants[0].id],
      reversedReferralIds: [expect.any(String)],
      balance: 0,
    });
    const after = await getIndiaPaymentCredits({ db: store, userId: USER_ID });
    expect(after.balance).toBe(0);
    expect(after.referralRewards.total).toBe(0);
    expect(after.grants[0]).toMatchObject({
      status: 'revoked',
      revokedReason: 'payment_refund:customer_request',
    });
    const grants = await listIndiaCreditGrants({ db: store, userId: USER_ID });
    expect(grants[0].status).toBe('revoked');

    const repeat = await reverseIndiaPaymentCredits({
      db: store,
      userId: USER_ID,
      paymentId: created.payment.id,
    });
    expect(repeat).toMatchObject({
      ok: true,
      idempotent: true,
      revokedGrantIds: [],
      reversedReferralIds: [],
      balance: 0,
    });

    await expect(
      reverseIndiaPaymentCredits({ db: store, userId: OTHER_USER, paymentId: created.payment.id }),
    ).rejects.toMatchObject({ status: 404 });

    const pending = await createIndiaUpiPayment({
      db: store,
      userId: USER_ID,
      body: { amountInr: 100 },
      env,
      now: NOW,
    });
    await expect(
      reverseIndiaPaymentCredits({ db: store, userId: USER_ID, paymentId: pending.payment.id }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      verifyIndiaUpiPayment({
        db: store,
        userId: USER_ID,
        body: { paymentId: created.payment.id },
        env,
        now: NOW,
      }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('reverses a single grant once and guards unknown grants', async () => {
    const { store } = makeStore();
    const granted = await grantIndiaPlanCredits({
      db: store,
      userId: USER_ID,
      planId: 'student-credit-pack',
      source: 'manual',
      referenceId: 'manual-1',
      now: NOW,
    });
    expect(await computeIndiaCreditBalance({ db: store, userId: USER_ID })).toBe(100);
    const reversed = await reverseIndiaCreditGrant({
      db: store,
      userId: USER_ID,
      grantId: granted.grant.id,
      reason: 'goodwill_reversal',
      now: NOW,
    });
    expect(reversed).toMatchObject({
      ok: true,
      idempotent: false,
      grant: { id: granted.grant.id, status: 'revoked', revokedReason: 'goodwill_reversal' },
      balance: 0,
    });
    const again = await reverseIndiaCreditGrant({
      db: store,
      userId: USER_ID,
      grantId: granted.grant.id,
    });
    expect(again).toMatchObject({ ok: true, idempotent: true, balance: 0 });
    await expect(
      reverseIndiaCreditGrant({ db: store, userId: USER_ID, grantId: 'missing' }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      reverseIndiaCreditGrant({ db: store, userId: OTHER_USER, grantId: granted.grant.id }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('supports partial refunds and tracks negative credit balance as debt', async () => {
    const { store } = makeStore();
    const env = { NODE_ENV: 'test' } as NodeJS.ProcessEnv;
    const created = await createIndiaUpiPayment({
      db: store,
      userId: USER_ID,
      body: { planId: 'sme-credit-pack' },
      env,
      now: NOW,
    });
    await verifyIndiaUpiPayment({
      db: store,
      userId: USER_ID,
      body: { paymentId: created.payment.id },
      env,
      now: NOW,
    });
    expect(await computeIndiaCreditBalance({ db: store, userId: USER_ID })).toBe(600);
    await store.createIndiaRecord(USER_ID, 'india_credit_usage', {
      action: 'invoice.create',
      credits: 500,
      status: 'committed',
      referenceId: null,
      metadata: {},
      createdAt: NOW.toISOString(),
    });

    const partial = await reverseIndiaPaymentCredits({
      db: store,
      userId: USER_ID,
      paymentId: created.payment.id,
      amountInr: 74.5,
      reason: 'partial_refund',
      now: new Date('2026-12-27T10:00:00.000Z'),
    });
    expect(partial).toMatchObject({
      ok: true,
      partial: true,
      payment: { status: 'partially_refunded', refundedAmountInr: 74.5 },
      reversedCredits: 300,
      balance: -200,
      debt: true,
    });
    await expect(
      reverseIndiaPaymentCredits({
        db: store,
        userId: USER_ID,
        paymentId: created.payment.id,
        amountInr: 999,
      }),
    ).rejects.toMatchObject({ status: 409 });

    const rest = await reverseIndiaPaymentCredits({
      db: store,
      userId: USER_ID,
      paymentId: created.payment.id,
      reason: 'rest',
      now: new Date('2026-12-28T10:00:00.000Z'),
    });
    expect(rest).toMatchObject({
      ok: true,
      partial: false,
      payment: { status: 'refunded' },
      balance: -500,
      debt: true,
    });
  });
});
