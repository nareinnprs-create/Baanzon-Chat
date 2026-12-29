import {
  INDIA_PAYMENT_PLANS,
  REFERRAL_REWARD_CREDITS,
  allocateIndiaPlanSeats,
  applyReferralCode,
  buildUpiUri,
  calculateIndiaPlanProration,
  createIndiaUpiPayment,
  generateIndiaPlanInvoice,
  getIndiaPaymentCredits,
  getOrCreateReferral,
  listIndiaPaymentPlans,
  listIndiaPaymentTransactions,
  listIndiaPlanInvoices,
  listIndiaPlanSeats,
  listReferrals,
  releaseIndiaPlanSeat,
  resolveReferralConfig,
  resolveUpiConfig,
  verifyIndiaUpiPayment,
} from './payments';
import {
  enrollIndiaPlanSubscription,
  reverseIndiaPaymentCredits,
  runIndiaPlanRenewals,
} from './lifecycle';
import { CommerceError, type IndiaStore, type IndiaStoreRecord } from './errors';

function makeStore() {
  const rows = new Map<string, Required<IndiaStoreRecord>>();
  let seq = 0;
  const clone = (row: Required<IndiaStoreRecord>) => ({ ...row, data: { ...row.data } });
  const store: IndiaStore & {
    findIndiaRecordsByFilter(
      kind: string,
      filter: Record<string, unknown>,
    ): Promise<IndiaStoreRecord[]>;
  } = {
    async createIndiaRecord(userId, kind, data) {
      seq += 1;
      const id = `rec${seq}`;
      const row = {
        id,
        user: userId,
        kind,
        data: { ...data },
        createdAt: `2026-01-01T00:00:${String(seq).padStart(2, '0')}.000Z`,
        updatedAt: `2026-01-01T00:00:${String(seq).padStart(2, '0')}.000Z`,
      };
      rows.set(id, row);
      return clone(row);
    },
    async listIndiaRecords(userId, kind, options = {}) {
      let list = [...rows.values()].filter((r) => r.user === userId && r.kind === kind);
      if (options.filter) {
        list = list.filter((r) =>
          Object.entries(options.filter as Record<string, unknown>).every(
            ([key, value]) => r.data[key] === value,
          ),
        );
      }
      list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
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
      row.updatedAt = '2026-01-02T00:00:00.000Z';
      return clone(row);
    },
    async deleteIndiaRecord(userId, kind, id) {
      const row = rows.get(id);
      if (!row || row.user !== userId || row.kind !== kind) return false;
      rows.delete(id);
      return true;
    },
    async findIndiaRecordsByFilter(kind, filter) {
      const list = [...rows.values()].filter(
        (row) =>
          row.kind === kind &&
          Object.entries(filter).every(([key, value]) => row.data[key] === value),
      );
      return list.map(clone);
    },
  };
  return { store, rows };
}

const mockEnv = { NODE_ENV: 'test' } as NodeJS.ProcessEnv;
const prodEnv = { NODE_ENV: 'production' } as NodeJS.ProcessEnv;
const liveEnv = {
  NODE_ENV: 'production',
  UPI_VPA: 'baanzon@okaxis',
  UPI_PROVIDER: 'razorpay',
  UPI_PAYEE_NAME: 'Baanzon Education',
} as NodeJS.ProcessEnv;

describe('India payments plans', () => {
  it('offers student, family, SME, group and college plans across periods', () => {
    const { plans } = listIndiaPaymentPlans();
    expect(plans.length).toBeGreaterThanOrEqual(13);
    expect(plans).toBe(INDIA_PAYMENT_PLANS);
    expect(new Set(plans.map((plan) => plan.audience))).toEqual(
      new Set(['student', 'family', 'sme', 'group', 'college']),
    );
    for (const period of ['daily', 'weekly', 'monthly', 'annual', 'pack']) {
      expect(plans.some((plan) => plan.period === period)).toBe(true);
    }
    expect(plans.find((plan) => plan.id === 'college-cohort-monthly')).toMatchObject({
      audience: 'college',
      period: 'monthly',
    });
    expect(plans.find((plan) => plan.id === 'group-family-annual')).toMatchObject({
      audience: 'group',
      period: 'annual',
    });
    for (const plan of plans) {
      expect(plan.priceInr).toBeGreaterThan(0);
      expect(plan.credits).toBeGreaterThan(0);
      expect(plan.id).toMatch(/^[a-z0-9-]+$/);
      expect(new Set(plans.map((p) => p.id)).size).toBe(plans.length);
    }
  });
});

describe('buildUpiUri', () => {
  it('builds a valid encoded upi:// URI with pa/pn/am/cu/tr/tn', () => {
    const uri = buildUpiUri({
      pa: 'baanzon@okaxis',
      pn: 'Baanzon Chat',
      am: 149,
      tr: 'BZ123ABC',
      tn: 'Student Monthly Pro',
    });
    expect(uri).toBe(
      'upi://pay?pa=baanzon%40okaxis&pn=Baanzon%20Chat&am=149.00&cu=INR&tr=BZ123ABC&tn=Student%20Monthly%20Pro',
    );
  });

  it('omits tn when absent and accepts decimal amounts', () => {
    const uri = buildUpiUri({
      pa: 'shop@ybl',
      pn: 'Shop',
      am: 49.5,
      tr: 'T1',
    });
    expect(uri).toBe('upi://pay?pa=shop%40ybl&pn=Shop&am=49.50&cu=INR&tr=T1');
  });

  it.each([
    [{ pa: 'not-a-vpa', pn: 'X', am: 10, tr: 'T1' }, 'pa'],
    [{ pa: 'ab@bank', pn: '', am: 10, tr: 'T1' }, 'pn'],
    [{ pa: 'ab@bank', pn: 'X', am: 0, tr: 'T1' }, 'amount'],
    [{ pa: 'ab@bank', pn: 'X', am: -5, tr: 'T1' }, 'amount'],
    [{ pa: 'ab@bank', pn: 'X', am: 500001, tr: 'T1' }, 'amount'],
    [{ pa: 'ab@bank', pn: 'X', am: 10.123, tr: 'T1' }, 'amount'],
    [{ pa: 'ab@bank', pn: 'X', am: 10, tr: 'bad tr!' }, 'tr'],
    [{ pa: 'ab@bank', pn: 'X', am: 10, tr: 'T1', cu: 'USD' }, 'cu'],
  ])('rejects invalid input %j', (input, label) => {
    expect(() => buildUpiUri(input as never)).toThrow(CommerceError);
    try {
      buildUpiUri(input as never);
    } catch (err) {
      expect((err as CommerceError).status).toBe(400);
      expect((err as Error).message.toLowerCase()).toContain(label);
    }
  });
});

describe('resolveUpiConfig', () => {
  it('uses deterministic mock mode outside production', () => {
    expect(resolveUpiConfig(mockEnv)).toEqual({
      configured: false,
      mode: 'mock',
      provider: 'mock',
      vpa: 'mock@baanzon',
      payeeName: 'Baanzon Chat',
    });
  });

  it('uses live mode when UPI_VPA and UPI_PROVIDER are set', () => {
    const config = resolveUpiConfig(liveEnv);
    expect(config.configured).toBe(true);
    expect(config.mode).toBe('live');
    expect(config.provider).toBe('razorpay');
    expect(config.vpa).toBe('baanzon@okaxis');
    expect(config.payeeName).toBe('Baanzon Education');
  });

  it('reports unconfigured in production without env', () => {
    const config = resolveUpiConfig(prodEnv);
    expect(config.configured).toBe(false);
    expect(config.mode).toBe('unconfigured');
    expect(config.vpa).toBeNull();
  });
});

describe('UPI payment lifecycle', () => {
  it('creates a plan payment with mock URI and persists it', async () => {
    const { store, rows } = makeStore();
    const result = await createIndiaUpiPayment({
      db: store,
      userId: 'u1',
      body: { planId: 'student-weekly', purpose: 'Exam prep' },
      env: mockEnv,
      now: new Date('2026-12-22T10:00:00.000Z'),
    });
    expect(result.ok).toBe(true);
    expect(result.mode).toBe('mock');
    expect(result.upiUri).toBe(result.qrPayload);
    expect(result.upiUri).toMatch(
      /^upi:\/\/pay\?pa=mock%40baanzon&pn=Baanzon%20Chat&am=49\.00&cu=INR&tr=[A-Z0-9]+&tn=Exam%20prep$/,
    );
    expect(result.payment).toMatchObject({
      planId: 'student-weekly',
      planName: 'Student Weekly Pack',
      amountInr: 49,
      currency: 'INR',
      credits: 200,
      purpose: 'Exam prep',
      status: 'pending',
      provider: 'mock',
      mode: 'mock',
      providerTxnId: null,
      paidAt: null,
    });
    expect(rows.size).toBe(1);
    expect(rows.get(result.payment.id)?.kind).toBe('india_payment');
  });

  it('creates a custom amount payment and rejects bad amounts/plans', async () => {
    const { store } = makeStore();
    const result = await createIndiaUpiPayment({
      db: store,
      userId: 'u1',
      body: { amountInr: 25 },
      env: mockEnv,
    });
    expect(result.payment.amountInr).toBe(25);
    expect(result.payment.credits).toBe(25);
    expect(result.payment.planId).toBeNull();

    await expect(
      createIndiaUpiPayment({ db: store, userId: 'u1', body: {}, env: mockEnv }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      createIndiaUpiPayment({
        db: store,
        userId: 'u1',
        body: { amountInr: 0 },
        env: mockEnv,
      }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      createIndiaUpiPayment({
        db: store,
        userId: 'u1',
        body: { planId: 'missing-plan' },
        env: mockEnv,
      }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('refuses creation in production when unconfigured', async () => {
    const { store } = makeStore();
    await expect(
      createIndiaUpiPayment({
        db: store,
        userId: 'u1',
        body: { planId: 'student-daily' },
        env: prodEnv,
      }),
    ).rejects.toMatchObject({ status: 503 });
  });

  it('verifies payment in mock mode, updates credits and is idempotent', async () => {
    const { store } = makeStore();
    const created = await createIndiaUpiPayment({
      db: store,
      userId: 'u1',
      body: { planId: 'sme-credit-pack' },
      env: mockEnv,
    });
    const verified = await verifyIndiaUpiPayment({
      db: store,
      userId: 'u1',
      body: { paymentId: created.payment.id },
      env: mockEnv,
      now: new Date('2026-12-22T11:00:00.000Z'),
    });
    expect(verified.ok).toBe(true);
    expect(verified.payment.status).toBe('paid');
    expect(verified.payment.providerTxnId).toBe(`MOCK-${created.payment.tr}`);
    expect(verified.payment.paidAt).toBe('2026-12-22T11:00:00.000Z');

    const again = await verifyIndiaUpiPayment({
      db: store,
      userId: 'u1',
      body: { paymentId: created.payment.id },
      env: mockEnv,
      now: new Date('2026-12-22T12:00:00.000Z'),
    });
    expect(again.payment.paidAt).toBe('2026-12-22T11:00:00.000Z');

    const credits = await getIndiaPaymentCredits({ db: store, userId: 'u1' });
    expect(credits.balance).toBe(600);
    expect(credits.totalSpentInr).toBe(149);
    expect(credits.credits).toHaveLength(1);
    expect(credits.credits[0]).toMatchObject({
      paymentId: created.payment.id,
      credits: 600,
      amountInr: 149,
    });

    const { transactions } = await listIndiaPaymentTransactions({ db: store, userId: 'u1' });
    expect(transactions).toHaveLength(1);
    expect(transactions[0].status).toBe('paid');

    const otherUser = await getIndiaPaymentCredits({ db: store, userId: 'u2' });
    expect(otherUser.balance).toBe(0);
  });

  it('returns 404 for unknown payment and 503 in unconfigured production', async () => {
    const { store } = makeStore();
    await expect(
      verifyIndiaUpiPayment({
        db: store,
        userId: 'u1',
        body: { paymentId: 'nope' },
        env: mockEnv,
      }),
    ).rejects.toMatchObject({ status: 404 });

    const created = await createIndiaUpiPayment({
      db: store,
      userId: 'u1',
      body: { amountInr: 10 },
      env: mockEnv,
    });
    await expect(
      verifyIndiaUpiPayment({
        db: store,
        userId: 'u1',
        body: { paymentId: created.payment.id },
        env: prodEnv,
      }),
    ).rejects.toMatchObject({ status: 503 });
  });

  it('verifies live payments with providerTxnId or configured verify URL', async () => {
    const { store } = makeStore();
    const created = await createIndiaUpiPayment({
      db: store,
      userId: 'u1',
      body: { planId: 'family-weekly' },
      env: liveEnv,
    });
    expect(created.mode).toBe('live');
    expect(created.payment.provider).toBe('razorpay');
    expect(created.upiUri).toContain('pa=baanzon%40okaxis');

    await expect(
      verifyIndiaUpiPayment({
        db: store,
        userId: 'u1',
        body: { paymentId: created.payment.id },
        env: liveEnv,
      }),
    ).rejects.toMatchObject({ status: 503 });

    const verifyUrl = 'https://payments.example/verify';
    const fetchImpl = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ paid: true, providerTxnId: 'pay_live_123' }),
    } as Response);
    const verified = await verifyIndiaUpiPayment({
      db: store,
      userId: 'u1',
      body: { paymentId: created.payment.id },
      env: { ...liveEnv, UPI_VERIFY_URL: verifyUrl },
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(fetchImpl).toHaveBeenCalledWith(verifyUrl, expect.objectContaining({ method: 'POST' }));
    expect(verified.payment.status).toBe('paid');
    expect(verified.payment.providerTxnId).toBe('pay_live_123');

    const failedFetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ paid: false }),
    } as Response);
    const created2 = await createIndiaUpiPayment({
      db: store,
      userId: 'u1',
      body: { planId: 'family-weekly' },
      env: liveEnv,
    });
    await expect(
      verifyIndiaUpiPayment({
        db: store,
        userId: 'u1',
        body: { paymentId: created2.payment.id },
        env: { ...liveEnv, UPI_VERIFY_URL: verifyUrl },
        fetchImpl: failedFetch as unknown as typeof fetch,
      }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('fails closed when live verification is unconfigured instead of trusting a client UTR', async () => {
    const { store } = makeStore();
    const created = await createIndiaUpiPayment({
      db: store,
      userId: 'u1',
      body: { planId: 'group-family-annual' },
      env: liveEnv,
    });
    await expect(
      verifyIndiaUpiPayment({
        db: store,
        userId: 'u1',
        body: { paymentId: created.payment.id, providerTxnId: 'UTR-123456789' },
        env: liveEnv,
      }),
    ).rejects.toMatchObject({ status: 503 });
    const { transactions } = await listIndiaPaymentTransactions({ db: store, userId: 'u1' });
    expect(transactions[0].status).toBe('pending');
    const credits = await getIndiaPaymentCredits({ db: store, userId: 'u1' });
    expect(credits.balance).toBe(0);
  });

  it('accepts a live payment verified by the provider with matching amount and reference', async () => {
    const { store } = makeStore();
    const created = await createIndiaUpiPayment({
      db: store,
      userId: 'u1',
      body: { planId: 'family-weekly' },
      env: liveEnv,
    });
    const verifyUrl = 'https://payments.example/verify';
    const fetchImpl = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        paid: true,
        providerTxnId: 'UTR-998877665544',
        amountInr: 79,
        tr: created.payment.tr,
      }),
    } as Response);
    const verified = await verifyIndiaUpiPayment({
      db: store,
      userId: 'u1',
      body: { paymentId: created.payment.id, providerTxnId: 'UTR-998877665544' },
      env: { ...liveEnv, UPI_VERIFY_URL: verifyUrl },
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(verified.payment.status).toBe('paid');
    expect(verified.payment.providerTxnId).toBe('UTR-998877665544');
    const credits = await getIndiaPaymentCredits({ db: store, userId: 'u1' });
    expect(credits.balance).toBe(300);
  });

  it('rejects a verification response with a mismatched amount or transaction reference', async () => {
    const { store } = makeStore();
    const verifyUrl = 'https://payments.example/verify';
    const created = await createIndiaUpiPayment({
      db: store,
      userId: 'u1',
      body: { planId: 'family-weekly' },
      env: liveEnv,
    });
    const amountMismatch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ paid: true, providerTxnId: 'UTR-AMOUNT-123', amountInr: 10 }),
    } as Response);
    await expect(
      verifyIndiaUpiPayment({
        db: store,
        userId: 'u1',
        body: { paymentId: created.payment.id, providerTxnId: 'UTR-AMOUNT-123' },
        env: { ...liveEnv, UPI_VERIFY_URL: verifyUrl },
        fetchImpl: amountMismatch as unknown as typeof fetch,
      }),
    ).rejects.toMatchObject({ status: 400 });

    const txnMismatch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ paid: true, providerTxnId: 'UTR-PROVIDER-1', amountInr: 79 }),
    } as Response);
    await expect(
      verifyIndiaUpiPayment({
        db: store,
        userId: 'u1',
        body: { paymentId: created.payment.id, providerTxnId: 'UTR-CLIENT-1' },
        env: { ...liveEnv, UPI_VERIFY_URL: verifyUrl },
        fetchImpl: txnMismatch as unknown as typeof fetch,
      }),
    ).rejects.toMatchObject({ status: 400 });

    const trMismatch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        paid: true,
        providerTxnId: 'UTR-REF-123',
        amountInr: 79,
        tr: 'BZOTHERREF',
      }),
    } as Response);
    await expect(
      verifyIndiaUpiPayment({
        db: store,
        userId: 'u1',
        body: { paymentId: created.payment.id },
        env: { ...liveEnv, UPI_VERIFY_URL: verifyUrl },
        fetchImpl: trMismatch as unknown as typeof fetch,
      }),
    ).rejects.toMatchObject({ status: 400 });

    const { transactions } = await listIndiaPaymentTransactions({ db: store, userId: 'u1' });
    expect(transactions[0].status).toBe('pending');
  });

  it('rejects a UPI transaction reference already used by another payment or account', async () => {
    const { store } = makeStore();
    const verifyUrl = 'https://payments.example/verify';
    const env = { ...liveEnv, UPI_VERIFY_URL: verifyUrl };
    const fetchFor = (amountInr: number) =>
      jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          paid: true,
          providerTxnId: 'UTR-DUPLICATE-1',
          amountInr,
        }),
      } as Response);

    const first = await createIndiaUpiPayment({
      db: store,
      userId: 'u1',
      body: { planId: 'family-weekly' },
      env: liveEnv,
    });
    await verifyIndiaUpiPayment({
      db: store,
      userId: 'u1',
      body: { paymentId: first.payment.id },
      env,
      fetchImpl: fetchFor(79) as unknown as typeof fetch,
    });

    const second = await createIndiaUpiPayment({
      db: store,
      userId: 'u1',
      body: { planId: 'family-weekly' },
      env: liveEnv,
    });
    await expect(
      verifyIndiaUpiPayment({
        db: store,
        userId: 'u1',
        body: { paymentId: second.payment.id },
        env,
        fetchImpl: fetchFor(79) as unknown as typeof fetch,
      }),
    ).rejects.toMatchObject({ status: 409 });

    const otherUser = await createIndiaUpiPayment({
      db: store,
      userId: 'u2',
      body: { planId: 'family-weekly' },
      env: liveEnv,
    });
    await expect(
      verifyIndiaUpiPayment({
        db: store,
        userId: 'u2',
        body: { paymentId: otherUser.payment.id },
        env,
        fetchImpl: fetchFor(79) as unknown as typeof fetch,
      }),
    ).rejects.toMatchObject({ status: 409 });

    const credits = await getIndiaPaymentCredits({ db: store, userId: 'u1' });
    expect(credits.balance).toBe(300);
    const otherCredits = await getIndiaPaymentCredits({ db: store, userId: 'u2' });
    expect(otherCredits.balance).toBe(0);
  });

  it('rejects duplicate references in mock mode too', async () => {
    const { store } = makeStore();
    const first = await createIndiaUpiPayment({
      db: store,
      userId: 'u1',
      body: { planId: 'student-daily' },
      env: mockEnv,
    });
    await verifyIndiaUpiPayment({
      db: store,
      userId: 'u1',
      body: { paymentId: first.payment.id, providerTxnId: 'MOCK-UTR-12345' },
      env: mockEnv,
    });
    const second = await createIndiaUpiPayment({
      db: store,
      userId: 'u1',
      body: { planId: 'student-daily' },
      env: mockEnv,
    });
    await expect(
      verifyIndiaUpiPayment({
        db: store,
        userId: 'u1',
        body: { paymentId: second.payment.id, providerTxnId: 'MOCK-UTR-12345' },
        env: mockEnv,
      }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('maps a Mongo duplicate-key race on the unique UPI reference index to a clean 409', async () => {
    const { store } = makeStore();
    const racingStore: IndiaStore = {
      ...store,
      // Simulate both requests passing the pre-check before either commits.
      findIndiaRecordsByFilter: async () => [],
      updateIndiaRecordIf: async (userId, kind, id, expected, patch) => {
        if (patch.providerTxnId) {
          throw Object.assign(new Error('E11000 duplicate key error'), { code: 11000 });
        }
        return store.updateIndiaRecordIf
          ? store.updateIndiaRecordIf(userId, kind, id, expected, patch)
          : store.updateIndiaRecord(userId, kind, id, patch);
      },
    } as IndiaStore & { findIndiaRecordsByFilter: () => Promise<IndiaStoreRecord[]> };
    const created = await createIndiaUpiPayment({
      db: store,
      userId: 'u1',
      body: { planId: 'student-daily' },
      env: mockEnv,
    });
    await expect(
      verifyIndiaUpiPayment({
        db: racingStore,
        userId: 'u1',
        body: { paymentId: created.payment.id, providerTxnId: 'MOCK-RACE-UTR-1' },
        env: mockEnv,
      }),
    ).rejects.toMatchObject({
      status: 409,
      message: 'This UPI transaction reference has already been used',
    });
    const { transactions } = await listIndiaPaymentTransactions({ db: store, userId: 'u1' });
    expect(transactions[0].status).toBe('pending');
    const credits = await getIndiaPaymentCredits({ db: store, userId: 'u1' });
    expect(credits.balance).toBe(0);
  });

  it('fails closed when live UPI verification errors or omits a reference', async () => {
    const { store } = makeStore();
    const env = { ...liveEnv, UPI_VERIFY_URL: 'https://payments.example/verify' };
    const created = await createIndiaUpiPayment({
      db: store,
      userId: 'u1',
      body: { planId: 'family-weekly' },
      env: liveEnv,
    });
    const networkError = jest.fn().mockRejectedValue(new Error('socket hang up'));
    await expect(
      verifyIndiaUpiPayment({
        db: store,
        userId: 'u1',
        body: { paymentId: created.payment.id },
        env,
        fetchImpl: networkError as unknown as typeof fetch,
      }),
    ).rejects.toMatchObject({ status: 502 });

    const httpError = jest.fn().mockResolvedValue({ ok: false, status: 500 } as Response);
    await expect(
      verifyIndiaUpiPayment({
        db: store,
        userId: 'u1',
        body: { paymentId: created.payment.id },
        env,
        fetchImpl: httpError as unknown as typeof fetch,
      }),
    ).rejects.toMatchObject({ status: 502 });

    const missingReference = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ paid: true, amountInr: 79 }),
    } as Response);
    await expect(
      verifyIndiaUpiPayment({
        db: store,
        userId: 'u1',
        body: { paymentId: created.payment.id },
        env,
        fetchImpl: missingReference as unknown as typeof fetch,
      }),
    ).rejects.toMatchObject({ status: 400 });

    const { transactions } = await listIndiaPaymentTransactions({ db: store, userId: 'u1' });
    expect(transactions[0].status).toBe('pending');
    const credits = await getIndiaPaymentCredits({ db: store, userId: 'u1' });
    expect(credits.balance).toBe(0);
  });
});

describe('India referrals', () => {
  it('creates one deterministic referral code per user and lists referrals', async () => {
    const { store } = makeStore();
    const first = await getOrCreateReferral({
      db: store,
      userId: 'u1',
      env: { APP_PUBLIC_URL: 'https://app.example/' } as NodeJS.ProcessEnv,
      now: new Date('2026-12-22T10:00:00.000Z'),
    });
    expect(first.code).toMatch(/^BZ[A-Z0-9]{8}$/);
    expect(first.shareUrl).toBe(`https://app.example/register?ref=${first.code}`);
    expect(first.rewardCredits).toBe(REFERRAL_REWARD_CREDITS);
    expect(first.referrals).toEqual([]);

    const again = await getOrCreateReferral({ db: store, userId: 'u1' });
    expect(again.code).toBe(first.code);
    expect(again.shareUrl).toBe(`/register?ref=${first.code}`);

    const listed = await listReferrals({ db: store, userId: 'u1' });
    expect(listed.code).toBe(first.code);

    const other = await getOrCreateReferral({ db: store, userId: 'u2' });
    expect(other.code).not.toBe(first.code);
  });

  it('applies a referral code once, rejects invalid/self/duplicate codes and rewards on first paid payment', async () => {
    const { store } = makeStore();
    const own = await getOrCreateReferral({ db: store, userId: 'u2' });
    const referrer = await getOrCreateReferral({ db: store, userId: 'u1' });

    await expect(applyReferralCode({ db: store, userId: 'u2', body: {} })).rejects.toMatchObject({
      status: 400,
    });
    await expect(
      applyReferralCode({ db: store, userId: 'u2', body: { code: 'BADCODE' } }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      applyReferralCode({ db: store, userId: 'u2', body: { code: own.code } }),
    ).rejects.toMatchObject({ status: 400 });

    const applied = await applyReferralCode({
      db: store,
      userId: 'u2',
      body: { code: referrer.code.toLowerCase() },
      now: new Date('2026-12-22T10:00:00.000Z'),
    });
    expect(applied.ok).toBe(true);
    expect(applied.referral).toMatchObject({
      role: 'applied',
      code: referrer.code,
      status: 'pending',
      rewardCredits: REFERRAL_REWARD_CREDITS,
    });
    expect(applied.summary.pendingCount).toBe(1);
    expect(applied.summary.totalRewardCredits).toBe(0);

    await expect(
      applyReferralCode({ db: store, userId: 'u2', body: { code: referrer.code } }),
    ).rejects.toMatchObject({ status: 409 });

    const created = await createIndiaUpiPayment({
      db: store,
      userId: 'u2',
      body: { planId: 'college-seat-pack' },
      env: mockEnv,
    });
    const verified = await verifyIndiaUpiPayment({
      db: store,
      userId: 'u2',
      body: { paymentId: created.payment.id },
      env: mockEnv,
      now: new Date('2026-12-22T11:00:00.000Z'),
    });
    expect(verified.referralRewardCredits).toBe(REFERRAL_REWARD_CREDITS);

    const credits = await getIndiaPaymentCredits({ db: store, userId: 'u2' });
    expect(credits.balance).toBe(2000 + REFERRAL_REWARD_CREDITS);
    expect(credits.referralRewards).toEqual({ total: REFERRAL_REWARD_CREDITS, count: 1 });

    const summary = await listReferrals({ db: store, userId: 'u2' });
    expect(summary.rewardedCount).toBe(1);
    expect(summary.pendingCount).toBe(0);
    expect(summary.totalRewardCredits).toBe(REFERRAL_REWARD_CREDITS);
    expect(summary.referrals[0]).toMatchObject({
      status: 'rewarded',
      paymentId: created.payment.id,
    });

    const second = await createIndiaUpiPayment({
      db: store,
      userId: 'u2',
      body: { amountInr: 10 },
      env: mockEnv,
    });
    const secondVerified = await verifyIndiaUpiPayment({
      db: store,
      userId: 'u2',
      body: { paymentId: second.payment.id },
      env: mockEnv,
    });
    expect(secondVerified.referralRewardCredits).toBeUndefined();
    const afterSecond = await getIndiaPaymentCredits({ db: store, userId: 'u2' });
    expect(afterSecond.balance).toBe(2010 + REFERRAL_REWARD_CREDITS);
    expect(afterSecond.referralRewards).toEqual({ total: REFERRAL_REWARD_CREDITS, count: 1 });
  });

  it('credits the referrer, reverses both sides on refund and enforces expiry, cap, velocity and unknown codes', async () => {
    expect(resolveReferralConfig({} as NodeJS.ProcessEnv)).toEqual({
      rewardCredits: 50,
      referrerRewardCredits: 50,
      expiryDays: 30,
      maxPerDay: 10,
      campaignCap: 100,
    });
    expect(
      resolveReferralConfig({
        REFERRAL_REWARD_CREDITS: '30',
        REFERRAL_REFERRER_REWARD_CREDITS: '20',
        REFERRAL_EXPIRY_DAYS: '7',
        REFERRAL_MAX_PER_DAY: '2',
        REFERRAL_CAMPAIGN_CAP: '5',
      } as NodeJS.ProcessEnv),
    ).toEqual({
      rewardCredits: 30,
      referrerRewardCredits: 20,
      expiryDays: 7,
      maxPerDay: 2,
      campaignCap: 5,
    });

    const { store } = makeStore();
    const referrer = await getOrCreateReferral({ db: store, userId: 'u1' });
    const env = {
      NODE_ENV: 'test',
      REFERRAL_REWARD_CREDITS: '30',
      REFERRAL_REFERRER_REWARD_CREDITS: '20',
    } as NodeJS.ProcessEnv;
    const applied = await applyReferralCode({
      db: store,
      userId: 'u2',
      body: { code: referrer.code },
      env,
      now: new Date('2026-12-22T10:00:00.000Z'),
    });
    expect(applied.referral).toMatchObject({
      referrerUserId: 'u1',
      expiresAt: '2027-01-21T10:00:00.000Z',
      rewardCredits: 30,
    });
    const referrerBefore = await getIndiaPaymentCredits({ db: store, userId: 'u1' });
    expect(referrerBefore.referralRewards).toEqual({ total: 0, count: 0 });

    const created = await createIndiaUpiPayment({
      db: store,
      userId: 'u2',
      body: { amountInr: 10 },
      env: mockEnv,
    });
    const verified = await verifyIndiaUpiPayment({
      db: store,
      userId: 'u2',
      body: { paymentId: created.payment.id },
      env,
      now: new Date('2026-12-22T11:00:00.000Z'),
    });
    expect(verified.referralRewardCredits).toBe(30);
    const referrerAfter = await getIndiaPaymentCredits({ db: store, userId: 'u1' });
    expect(referrerAfter.referralRewards).toEqual({ total: 20, count: 1 });
    expect(referrerAfter.balance).toBe(20);

    const reversed = await reverseIndiaPaymentCredits({
      db: store,
      userId: 'u2',
      paymentId: created.payment.id,
      reason: 'chargeback',
      now: new Date('2026-12-23T10:00:00.000Z'),
    });
    expect(reversed.reversedReferralIds).toHaveLength(2);
    const referrerReversed = await getIndiaPaymentCredits({ db: store, userId: 'u1' });
    expect(referrerReversed.referralRewards).toEqual({ total: 0, count: 0 });
    const u2Summary = await listReferrals({ db: store, userId: 'u2' });
    expect(u2Summary.referrals.find((item) => item.role === 'applied')?.status).toBe('reversed');

    // expiry: pending referral expires before first paid payment
    const u4 = await getOrCreateReferral({ db: store, userId: 'u4' });
    await applyReferralCode({
      db: store,
      userId: 'u5',
      body: { code: u4.code },
      env,
      now: new Date('2026-12-01T10:00:00.000Z'),
    });
    const late = await createIndiaUpiPayment({
      db: store,
      userId: 'u5',
      body: { amountInr: 10 },
      env: mockEnv,
    });
    const lateVerified = await verifyIndiaUpiPayment({
      db: store,
      userId: 'u5',
      body: { paymentId: late.payment.id },
      env,
      now: new Date('2027-02-01T10:00:00.000Z'),
    });
    expect(lateVerified.referralRewardCredits).toBeUndefined();
    const lateSummary = await listReferrals({ db: store, userId: 'u5' });
    expect(lateSummary.referrals[0].status).toBe('expired');

    // campaign cap applies at apply and at reward time
    const capEnv = { ...env, REFERRAL_CAMPAIGN_CAP: '1' } as NodeJS.ProcessEnv;
    const capReferrer = await getOrCreateReferral({ db: store, userId: 'u6' });
    await applyReferralCode({
      db: store,
      userId: 'u7',
      body: { code: capReferrer.code },
      env: capEnv,
    });
    const capPay = await createIndiaUpiPayment({
      db: store,
      userId: 'u7',
      body: { amountInr: 10 },
      env: mockEnv,
    });
    await verifyIndiaUpiPayment({
      db: store,
      userId: 'u7',
      body: { paymentId: capPay.payment.id },
      env: capEnv,
    });
    await expect(
      applyReferralCode({ db: store, userId: 'u8', body: { code: capReferrer.code }, env: capEnv }),
    ).rejects.toMatchObject({ status: 409, details: { code: 'referral_campaign_cap' } });

    // velocity limit: max 1 apply per rolling day
    const velEnv = { ...env, REFERRAL_MAX_PER_DAY: '1' } as NodeJS.ProcessEnv;
    const velA = await getOrCreateReferral({ db: store, userId: 'v1' });
    const velB = await getOrCreateReferral({ db: store, userId: 'v2' });
    await applyReferralCode({ db: store, userId: 'v3', body: { code: velA.code }, env: velEnv });
    await expect(
      applyReferralCode({ db: store, userId: 'v3', body: { code: velB.code }, env: velEnv }),
    ).rejects.toMatchObject({ status: 429, details: { code: 'referral_velocity_limit' } });

    // unknown valid-format code is rejected when global lookup is available
    await expect(
      applyReferralCode({ db: store, userId: 'v9', body: { code: 'BZUNKNOWN1' }, env }),
    ).rejects.toMatchObject({ status: 404 });
  });
});

describe('India group/college/SME plan seats, proration and GST invoices', () => {
  it('allocates seats up to plan limit, dedupes, is idempotent and releases seats', async () => {
    const { store } = makeStore();
    const allocated = await allocateIndiaPlanSeats({
      db: store,
      userId: 'org1',
      planId: 'group-seat-pack',
      seats: [
        { name: 'A', email: 'a@example.com' },
        { name: 'B', email: 'b@example.com' },
      ],
      referenceId: 'order-1',
      now: new Date('2026-12-22T10:00:00.000Z'),
    });
    expect(allocated).toMatchObject({ ok: true, idempotent: false, seatLimit: 3 });
    expect(allocated.allocated.map((seat) => seat.seatIndex)).toEqual([1, 2]);
    const repeat = await allocateIndiaPlanSeats({
      db: store,
      userId: 'org1',
      planId: 'group-seat-pack',
      seats: [{ name: 'A', email: 'a@example.com' }],
      referenceId: 'order-1',
    });
    expect(repeat.idempotent).toBe(true);
    expect(repeat.allocated).toHaveLength(2);

    await expect(
      allocateIndiaPlanSeats({
        db: store,
        userId: 'org1',
        planId: 'group-seat-pack',
        seats: [{ email: 'a@example.com' }],
      }),
    ).rejects.toMatchObject({ status: 409, details: { code: 'duplicate_seat' } });
    await expect(
      allocateIndiaPlanSeats({
        db: store,
        userId: 'org1',
        planId: 'group-seat-pack',
        seats: [{ email: 'c@example.com' }, { email: 'd@example.com' }],
      }),
    ).rejects.toMatchObject({ status: 409, details: { code: 'seat_limit_exceeded' } });

    const third = await allocateIndiaPlanSeats({
      db: store,
      userId: 'org1',
      planId: 'group-seat-pack',
      seats: [{ email: 'c@example.com' }],
    });
    expect(third.allocated[0].seatIndex).toBe(3);
    const released = await releaseIndiaPlanSeat({
      db: store,
      userId: 'org1',
      seatId: allocated.allocated[0].id,
    });
    expect(released).toMatchObject({ ok: true, idempotent: false });
    const listed = await listIndiaPlanSeats({
      db: store,
      userId: 'org1',
      planId: 'group-seat-pack',
    });
    expect(listed.seats).toHaveLength(2);
    expect(listed.seatLimit).toBe(3);
  });

  it('calculates mid-cycle proration', () => {
    const proration = calculateIndiaPlanProration({
      planId: 'college-cohort-monthly',
      periodStart: '2026-12-01T00:00:00.000Z',
      periodEnd: '2026-12-31T00:00:00.000Z',
      changeAt: '2026-12-16T00:00:00.000Z',
      seats: 1,
    });
    expect(proration).toMatchObject({
      planId: 'college-cohort-monthly',
      priceInr: 1999,
      totalDays: 30,
      remainingDays: 15,
      unusedRatio: 0.5,
      proratedCreditInr: 999.5,
    });
    const twoSeats = calculateIndiaPlanProration({
      planId: 'college-cohort-monthly',
      periodStart: '2026-12-01T00:00:00.000Z',
      periodEnd: '2026-12-31T00:00:00.000Z',
      changeAt: '2026-12-16T00:00:00.000Z',
      seats: 2,
    });
    expect(twoSeats.proratedChargeInr).toBe(1999);
    expect(() =>
      calculateIndiaPlanProration({
        planId: 'college-cohort-monthly',
        periodStart: '2026-12-31T00:00:00.000Z',
        periodEnd: '2026-12-01T00:00:00.000Z',
      }),
    ).toThrow(CommerceError);
  });

  it('generates idempotent plan-level GST invoices for payments and renewals', async () => {
    const { store } = makeStore();
    const invoice = await generateIndiaPlanInvoice({
      db: store,
      userId: 'u1',
      planId: 'college-cohort-monthly',
      amountInr: 1999,
      referenceId: 'pay-1',
      now: new Date('2026-12-22T10:00:00.000Z'),
    });
    expect(invoice.created).toBe(true);
    expect(invoice.invoice).toMatchObject({
      invoiceNumber: 'BZP-202612-0001',
      planId: 'college-cohort-monthly',
      amountInr: 1999,
      gstRate: 18,
      taxableValueInr: 1694.07,
      cgst: 152.47,
      sgst: 152.46,
      igst: 0,
      totalGstInr: 304.93,
      grandTotalInr: 1999,
      date: '2026-12-22',
      interState: false,
    });
    const repeat = await generateIndiaPlanInvoice({
      db: store,
      userId: 'u1',
      planId: 'college-cohort-monthly',
      amountInr: 1999,
      referenceId: 'pay-1',
    });
    expect(repeat.created).toBe(false);
    const inter = await generateIndiaPlanInvoice({
      db: store,
      userId: 'u1',
      planId: 'sme-monthly',
      referenceId: 'pay-2',
      sellerState: 'Maharashtra',
      buyerState: 'Karnataka',
      now: new Date('2026-12-22T10:00:00.000Z'),
    });
    expect(inter.invoice).toMatchObject({
      invoiceNumber: 'BZP-202612-0002',
      interState: true,
      cgst: 0,
      sgst: 0,
    });
    expect(inter.invoice.igst).toBe(inter.invoice.totalGstInr);
    const listed = await listIndiaPlanInvoices({ db: store, userId: 'u1' });
    expect(listed.invoices).toHaveLength(2);

    // payment verification emits a plan invoice for plan purchases
    const payment = await createIndiaUpiPayment({
      db: store,
      userId: 'u2',
      body: { planId: 'student-weekly' },
      env: mockEnv,
    });
    const verified = await verifyIndiaUpiPayment({
      db: store,
      userId: 'u2',
      body: { paymentId: payment.payment.id },
      env: mockEnv,
      now: new Date('2026-12-22T10:00:00.000Z'),
    });
    expect(verified.planInvoice).toMatchObject({
      planId: 'student-weekly',
      amountInr: 49,
      referenceId: payment.payment.id,
    });

    // renewal emits a plan invoice idempotently per cycle
    const enrolled = await enrollIndiaPlanSubscription({
      db: store,
      userId: 'u3',
      planId: 'sme-monthly',
      now: new Date('2026-12-01T00:00:00.000Z'),
    });
    const renewal = await runIndiaPlanRenewals({
      db: store,
      userId: 'u3',
      now: new Date('2027-01-02T00:00:00.000Z'),
    });
    expect(renewal.renewedCount).toBe(1);
    expect(renewal.renewed[0].invoice).toMatchObject({
      planId: 'sme-monthly',
      subscriptionId: enrolled.subscription.id,
      amountInr: 599,
    });
    const rerun = await runIndiaPlanRenewals({
      db: store,
      userId: 'u3',
      now: new Date('2027-01-02T00:00:00.000Z'),
    });
    expect(rerun.processed).toBe(0);
  });
});
