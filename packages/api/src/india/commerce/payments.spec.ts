import {
  INDIA_PAYMENT_PLANS,
  buildUpiUri,
  createIndiaUpiPayment,
  getIndiaPaymentCredits,
  listIndiaPaymentPlans,
  listIndiaPaymentTransactions,
  resolveUpiConfig,
  verifyIndiaUpiPayment,
} from './payments';
import { CommerceError, type IndiaStore, type IndiaStoreRecord } from './errors';

function makeStore() {
  const rows = new Map<string, Required<IndiaStoreRecord>>();
  let seq = 0;
  const clone = (row: Required<IndiaStoreRecord>) => ({ ...row, data: { ...row.data } });
  const store: IndiaStore = {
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
  it('offers student, family and SME plans across daily, weekly, monthly and packs', () => {
    const { plans } = listIndiaPaymentPlans();
    expect(plans.length).toBeGreaterThanOrEqual(9);
    expect(plans).toBe(INDIA_PAYMENT_PLANS);
    expect(new Set(plans.map((plan) => plan.audience))).toEqual(
      new Set(['student', 'family', 'sme']),
    );
    for (const period of ['daily', 'weekly', 'monthly', 'pack']) {
      expect(plans.some((plan) => plan.period === period)).toBe(true);
    }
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
    ).rejects.toMatchObject({ status: 400 });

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
});
