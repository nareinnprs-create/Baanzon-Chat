import type { Response } from 'express';
import type { BusinessStore, IndiaRecordLike, OcrAdapter } from '../business/types';
import type { ServerRequest } from '~/types/http';
import {
  DEFAULT_INDIA_ACTION_COSTS,
  INDIA_CREDIT_USAGE_KIND,
  computeIndiaCreditBalance,
  createIndiaCreditEnforcement,
  createIndiaCreditGuard,
  listIndiaCreditGrants,
  listIndiaCreditUsage,
  resolveIndiaEnforcementConfig,
  runIndiaCreditedAction,
} from './credits';
import {
  createIndiaUpiPayment,
  getIndiaPaymentCredits,
  grantIndiaPlanCredits,
  renewIndiaPlan,
  verifyIndiaUpiPayment,
} from './payments';
import { CommerceError, type IndiaStore, type IndiaStoreRecord } from './errors';
import { createBusinessHandlers } from '../business/handlers';

const USER_ID = '507f1f77bcf86cd799439011';
const NOW = new Date('2026-12-26T10:00:00.000Z');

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
        createdAt: NOW.toISOString(),
        updatedAt: NOW.toISOString(),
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

describe('resolveIndiaEnforcementConfig', () => {
  it('defaults to disabled with default costs', () => {
    const config = resolveIndiaEnforcementConfig({ env: {} });
    expect(config.enabled).toBe(false);
    expect(config.costs['invoice.create']).toBe(5);
    expect(config.allowedPlans).toBeUndefined();
    for (const action of [
      'connector.execute',
      'template.apply',
      'student.exam.generate',
      'student.exam.attempt',
      'research.paper.create',
      'research.business_plan',
      'marketplace.booking',
    ] as const) {
      expect(DEFAULT_INDIA_ACTION_COSTS[action]).toBeGreaterThan(0);
      expect(config.costs[action]).toBe(DEFAULT_INDIA_ACTION_COSTS[action]);
    }
  });

  it('reads config levers and env overrides', () => {
    const fromConfig = resolveIndiaEnforcementConfig({
      config: {
        enforcement: {
          enabled: true,
          costs: { 'invoice.create': 3 },
          allowedPlans: ['Pro', 'enterprise'],
        },
      },
      env: {},
    });
    expect(fromConfig).toEqual({
      enabled: true,
      costs: expect.objectContaining({ 'invoice.create': 3, 'whatsapp.copilot': 2 }),
      allowedPlans: ['pro', 'enterprise'],
    });

    const envOverride = resolveIndiaEnforcementConfig({
      config: { enforcement: { enabled: false } },
      env: {
        INDIA_ENFORCEMENT_ENABLED: 'true',
        INDIA_ENFORCEMENT_ALLOWED_PLANS: 'sme, pro',
      } as NodeJS.ProcessEnv,
    });
    expect(envOverride.enabled).toBe(true);
    expect(envOverride.allowedPlans).toEqual(['sme', 'pro']);

    expect(
      resolveIndiaEnforcementConfig({
        env: { INDIA_ENFORCEMENT_ENABLED: 'off' } as NodeJS.ProcessEnv,
      }).enabled,
    ).toBe(false);
  });
});

describe('India credit guard', () => {
  it('does nothing when enforcement is disabled', async () => {
    const { store, rows } = makeStore();
    const guard = createIndiaCreditGuard({ db: store, env: {} as NodeJS.ProcessEnv });
    const charge = await guard.charge({ userId: USER_ID, action: 'invoice.create' });
    expect(charge).toBeNull();
    expect([...rows.values()].some((row) => row.kind === INDIA_CREDIT_USAGE_KIND)).toBe(false);
  });

  it('deducts credits atomically enough, records usage and updates the ledger balance', async () => {
    const { store } = makeStore();
    await seedPaidCredits(store, 10);
    const recordUsage = jest.fn();
    const guard = createIndiaCreditGuard({
      db: store,
      env: { INDIA_ENFORCEMENT_ENABLED: 'true' } as NodeJS.ProcessEnv,
      recordUsage,
      now: () => NOW,
    });

    const charge = await guard.charge({
      userId: USER_ID,
      action: 'invoice.create',
      metadata: { docType: 'invoice' },
    });
    expect(charge).toMatchObject({ action: 'invoice.create', credits: 5, balanceAfter: 5 });
    await guard.recordUsage({
      userId: USER_ID,
      action: 'invoice.create',
      credits: charge!.credits,
      chargeId: charge!.id,
    });
    expect(recordUsage).toHaveBeenCalledWith({
      userId: USER_ID,
      action: 'invoice.create',
      credits: 5,
      chargeId: charge!.id,
    });

    const credits = await getIndiaPaymentCredits({ db: store, userId: USER_ID });
    expect(credits.balance).toBe(5);
    expect(credits.usedCredits).toBe(5);
    expect(credits.usage).toHaveLength(1);
    expect(credits.usage[0]).toMatchObject({ action: 'invoice.create', status: 'committed' });
  });

  it('rejects with 402 insufficient_credits when the balance is too low', async () => {
    const { store } = makeStore();
    await seedPaidCredits(store, 3);
    const guard = createIndiaCreditGuard({
      db: store,
      env: { INDIA_ENFORCEMENT_ENABLED: 'true' } as NodeJS.ProcessEnv,
    });
    await expect(guard.charge({ userId: USER_ID, action: 'invoice.create' })).rejects.toMatchObject(
      {
        status: 402,
        details: {
          code: 'insufficient_credits',
          action: 'invoice.create',
          requiredCredits: 5,
          balance: 3,
        },
      },
    );
    expect(await computeIndiaCreditBalance({ db: store, userId: USER_ID })).toBe(3);
  });

  it('rejects with 403 plan_not_eligible when the plan is not allowed', async () => {
    const { store } = makeStore();
    await seedPaidCredits(store, 100);
    const guard = createIndiaCreditGuard({
      db: store,
      env: {
        INDIA_ENFORCEMENT_ENABLED: 'true',
        INDIA_ENFORCEMENT_ALLOWED_PLANS: 'pro,enterprise',
      } as NodeJS.ProcessEnv,
      resolvePlan: async () => 'free',
    });
    await expect(guard.charge({ userId: USER_ID, action: 'invoice.create' })).rejects.toMatchObject(
      {
        status: 403,
        details: { code: 'plan_not_eligible', action: 'invoice.create', plan: 'free' },
      },
    );

    const allowed = createIndiaCreditGuard({
      db: store,
      env: {
        INDIA_ENFORCEMENT_ENABLED: 'true',
        INDIA_ENFORCEMENT_ALLOWED_PLANS: 'pro,enterprise',
      } as NodeJS.ProcessEnv,
      resolvePlan: async () => 'pro',
    });
    await expect(
      allowed.charge({ userId: USER_ID, action: 'invoice.create' }),
    ).resolves.toMatchObject({ credits: 5 });
  });

  it('refunds a charge once on failure and restores the balance', async () => {
    const { store } = makeStore();
    await seedPaidCredits(store, 10);
    const guard = createIndiaCreditGuard({
      db: store,
      env: { INDIA_ENFORCEMENT_ENABLED: 'true' } as NodeJS.ProcessEnv,
      now: () => NOW,
    });
    const charge = await guard.charge({ userId: USER_ID, action: 'whatsapp.copilot' });
    expect(await computeIndiaCreditBalance({ db: store, userId: USER_ID })).toBe(8);

    await guard.refund({ userId: USER_ID, charge, reason: 'provider_down' });
    await guard.refund({ userId: USER_ID, charge, reason: 'provider_down_again' });
    expect(await computeIndiaCreditBalance({ db: store, userId: USER_ID })).toBe(10);
    const usage = await listIndiaCreditUsage({ db: store, userId: USER_ID });
    expect(usage).toHaveLength(1);
    expect(usage[0]).toMatchObject({
      status: 'refunded',
      refundReason: 'provider_down',
    });
  });

  it('uses conditional updates for idempotent refunds when the store supports it', async () => {
    const { store } = makeStore();
    await seedPaidCredits(store, 10);
    const updateIf = jest.fn(store.updateIndiaRecordIf!.bind(store));
    const conditionalStore: IndiaStore = { ...store, updateIndiaRecordIf: updateIf };
    const guard = createIndiaCreditGuard({
      db: conditionalStore,
      env: { INDIA_ENFORCEMENT_ENABLED: 'true' } as NodeJS.ProcessEnv,
      now: () => NOW,
    });
    const charge = await guard.charge({ userId: USER_ID, action: 'template.apply' });
    expect(charge).toMatchObject({ action: 'template.apply', credits: 1, balanceAfter: 9 });

    await guard.refund({ userId: USER_ID, charge, reason: 'first' });
    await guard.refund({ userId: USER_ID, charge, reason: 'second' });
    const usageRefundCalls = updateIf.mock.calls.filter(
      (call) => call[1] === INDIA_CREDIT_USAGE_KIND && call[2] === charge!.id,
    );
    expect(usageRefundCalls).toHaveLength(2);
    expect(usageRefundCalls[0]).toEqual([
      USER_ID,
      INDIA_CREDIT_USAGE_KIND,
      charge!.id,
      { status: 'committed' },
      expect.objectContaining({ status: 'refunded', refundReason: 'first' }),
    ]);
    expect(usageRefundCalls[1]).toEqual([
      USER_ID,
      INDIA_CREDIT_USAGE_KIND,
      charge!.id,
      { status: 'committed' },
      expect.objectContaining({ status: 'refunded', refundReason: 'second' }),
    ]);
    expect(await computeIndiaCreditBalance({ db: store, userId: USER_ID })).toBe(10);
  });

  it('runs guarded route actions with opt-in enforcement, 402/403 errors and refunds', async () => {
    const { store } = makeStore();
    const enforcement = {
      env: { INDIA_ENFORCEMENT_ENABLED: 'true' } as NodeJS.ProcessEnv,
      recordUsage: jest.fn(),
    };
    const execute = jest.fn().mockResolvedValue({ ok: true });

    const freeResult = await runIndiaCreditedAction({
      db: store,
      userId: USER_ID,
      action: 'connector.execute',
      enforcement: { env: {} as NodeJS.ProcessEnv },
      execute,
    });
    expect(freeResult).toEqual({ ok: true });
    expect(await computeIndiaCreditBalance({ db: store, userId: USER_ID })).toBe(0);

    await expect(
      runIndiaCreditedAction({
        db: store,
        userId: USER_ID,
        action: 'connector.execute',
        enforcement,
        execute,
      }),
    ).rejects.toMatchObject({
      status: 402,
      details: { code: 'insufficient_credits', action: 'connector.execute' },
    });
    expect(execute).toHaveBeenCalledTimes(1);

    await seedPaidCredits(store, 20);
    const ok = await runIndiaCreditedAction({
      db: store,
      userId: USER_ID,
      action: 'marketplace.booking',
      enforcement,
      metadata: { expertId: 'ca-gst-advisor' },
      execute: async () => ({ booking: { id: 'b1' } }),
    });
    expect(ok).toEqual({ booking: { id: 'b1' } });
    expect(enforcement.recordUsage).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'marketplace.booking', credits: 5 }),
    );
    expect(await computeIndiaCreditBalance({ db: store, userId: USER_ID })).toBe(15);

    await expect(
      runIndiaCreditedAction({
        db: store,
        userId: USER_ID,
        action: 'template.apply',
        enforcement,
        execute: async () => {
          throw new Error('template failed');
        },
      }),
    ).rejects.toThrow('template failed');
    expect(await computeIndiaCreditBalance({ db: store, userId: USER_ID })).toBe(15);

    await expect(
      runIndiaCreditedAction({
        db: store,
        userId: USER_ID,
        action: 'student.exam.generate',
        enforcement: {
          ...enforcement,
          resolvePlan: async () => 'free',
          env: {
            INDIA_ENFORCEMENT_ENABLED: 'true',
            INDIA_ENFORCEMENT_ALLOWED_PLANS: 'pro',
          } as NodeJS.ProcessEnv,
        },
        execute,
      }),
    ).rejects.toMatchObject({
      status: 403,
      details: { code: 'plan_not_eligible', action: 'student.exam.generate', plan: 'free' },
    });
  });

  it('builds route enforcement deps from user and usage store methods', async () => {
    const { store } = makeStore();
    const createUsageRecord = jest.fn().mockResolvedValue({});
    const getUserById = jest.fn().mockResolvedValue({
      subscriptionTier: 'Pro',
      subscriptionStatus: 'active',
    });
    const enforcement = createIndiaCreditEnforcement({
      db: { ...store, createUsageRecord, getUserById },
      env: { INDIA_ENFORCEMENT_ENABLED: 'true' } as NodeJS.ProcessEnv,
    });
    expect(await enforcement.resolvePlan?.(USER_ID)).toBe('pro');
    await enforcement.recordUsage?.({
      userId: USER_ID,
      action: 'template.apply',
      credits: 1,
      chargeId: 'c1',
      metadata: { templateId: 'sme-gst-invoice' },
    });
    expect(createUsageRecord).toHaveBeenCalledWith({
      scope: 'user',
      userId: USER_ID,
      key: 'india.template.apply',
      value: 1,
      unit: 'credit',
      metadata: { templateId: 'sme-gst-invoice' },
    });
    getUserById.mockResolvedValueOnce({ subscriptionTier: 'pro', subscriptionStatus: 'canceled' });
    expect(await enforcement.resolvePlan?.(USER_ID)).toBe('free');
  });
});

interface MockResponse {
  res: Response;
  statusCode: number;
  body: Record<string, unknown> | undefined;
}

function mockResponse(): MockResponse {
  const state: MockResponse = {
    res: undefined as unknown as Response,
    statusCode: 200,
    body: undefined,
  };
  const res = {
    status(code: number) {
      state.statusCode = code;
      return res;
    },
    json(value: Record<string, unknown>) {
      state.body = value;
      return res;
    },
    on() {
      return res;
    },
  };
  state.res = res as unknown as Response;
  return state;
}

function serverRequest(overrides: Record<string, unknown> = {}): ServerRequest {
  return {
    user: { id: USER_ID },
    params: {},
    body: {},
    query: {},
    ...overrides,
  } as unknown as ServerRequest;
}

function createFakeBusinessStore(): {
  store: BusinessStore;
  records: Map<string, IndiaRecordLike[]>;
} {
  let counter = 0;
  const records = new Map<string, IndiaRecordLike[]>();
  const nextId = () => (++counter).toString(16).padStart(24, '0');
  const store: BusinessStore = {
    async createIndiaRecord(_userId, kind, data) {
      const record: IndiaRecordLike = {
        id: nextId(),
        data: { ...data },
        createdAt: NOW.toISOString(),
        updatedAt: NOW.toISOString(),
      };
      const list = records.get(kind) ?? [];
      list.unshift(record);
      records.set(kind, list);
      return record;
    },
    async listIndiaRecords(_userId, kind, options = {}) {
      let list = [...(records.get(kind) ?? [])];
      for (const [key, value] of Object.entries(options.filter ?? {})) {
        if (value !== undefined) {
          list = list.filter((record) => record.data[key] === value);
        }
      }
      return list.slice(0, options.limit ?? 50);
    },
    async getIndiaRecord(_userId, kind, id) {
      return (records.get(kind) ?? []).find((record) => record.id === id) ?? null;
    },
    async updateIndiaRecord(_userId, kind, id, patch) {
      const record = (records.get(kind) ?? []).find((entry) => entry.id === id);
      if (!record) return null;
      record.data = { ...record.data, ...patch };
      record.updatedAt = NOW.toISOString();
      return record;
    },
    async deleteIndiaRecord(_userId, kind, id) {
      const list = records.get(kind) ?? [];
      const index = list.findIndex((record) => record.id === id);
      if (index < 0) return false;
      list.splice(index, 1);
      return true;
    },
  };
  return { store, records };
}

async function seedBusinessCredits(store: BusinessStore, credits: number) {
  await store.createIndiaRecord(USER_ID, 'india_payment', {
    status: 'paid',
    credits,
    amountInr: 149,
    planId: 'sme-credit-pack',
    planName: 'SME Micro-Credit Pack',
    tr: 'BZSEED',
    paidAt: NOW.toISOString(),
  });
}

describe('business handlers credit enforcement', () => {
  it('preserves free behaviour when enforcement is disabled', async () => {
    const { store, records } = createFakeBusinessStore();
    const handlers = createBusinessHandlers({
      store,
      now: () => NOW,
      enforcement: { env: {} as NodeJS.ProcessEnv },
    });
    const res = mockResponse();
    await handlers.createInvoice(
      serverRequest({
        body: {
          customerName: 'Ravi',
          lineItems: [{ description: 'Service', qty: 1, rate: 100 }],
        },
      }),
      res.res,
    );
    expect(res.statusCode).toBe(201);
    expect(records.get(INDIA_CREDIT_USAGE_KIND)).toBeUndefined();
  });

  it('returns 402/403 codes, deducts on success and refunds failed OCR', async () => {
    const { store, records } = createFakeBusinessStore();
    const recordUsage = jest.fn();
    const failingOcr: OcrAdapter = {
      configured: true,
      mode: 'live',
      extractText: jest.fn().mockRejectedValue(new Error('ocr down')),
    };
    const handlers = createBusinessHandlers({
      store,
      ocr: failingOcr,
      now: () => NOW,
      enforcement: {
        env: { INDIA_ENFORCEMENT_ENABLED: 'true' } as NodeJS.ProcessEnv,
        recordUsage,
      },
    });

    const noCredits = mockResponse();
    await handlers.createInvoice(
      serverRequest({
        body: {
          customerName: 'Ravi',
          lineItems: [{ description: 'Service', qty: 1, rate: 100 }],
        },
      }),
      noCredits.res,
    );
    expect(noCredits.statusCode).toBe(402);
    expect(noCredits.body).toMatchObject({
      code: 'insufficient_credits',
      action: 'invoice.create',
      requiredCredits: 5,
      balance: 0,
    });

    await seedBusinessCredits(store, 20);

    const invoiceRes = mockResponse();
    await handlers.createInvoice(
      serverRequest({
        body: {
          customerName: 'Ravi',
          lineItems: [{ description: 'Service', qty: 1, rate: 100 }],
        },
      }),
      invoiceRes.res,
    );
    expect(invoiceRes.statusCode).toBe(201);
    expect(recordUsage).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'invoice.create', credits: 5 }),
    );

    const copilotRes = mockResponse();
    await handlers.whatsappCopilot(
      serverRequest({ body: { intent: 'reply', message: 'Hi' } }),
      copilotRes.res,
    );
    expect(copilotRes.statusCode).toBe(200);
    // 20 - 5 (invoice) - 2 (copilot) = 13 credits left
    expect(
      await computeIndiaCreditBalance({ db: store as unknown as IndiaStore, userId: USER_ID }),
    ).toBe(13);

    const ocrRes = mockResponse();
    await handlers.createExpenseFromBill(
      serverRequest({ body: { imageBase64: 'abc', fileName: 'bill.png' } }),
      ocrRes.res,
    );
    expect(ocrRes.statusCode).toBe(502);
    // OCR charge was refunded, balance stays 13
    expect(
      await computeIndiaCreditBalance({ db: store as unknown as IndiaStore, userId: USER_ID }),
    ).toBe(13);
    const usage = records.get(INDIA_CREDIT_USAGE_KIND) ?? [];
    expect(
      usage.some(
        (record) => record.data.action === 'expense.from_bill' && record.data.status === 'refunded',
      ),
    ).toBe(true);
  });

  it('returns 403 plan_not_eligible through the handler', async () => {
    const { store } = createFakeBusinessStore();
    await seedBusinessCredits(store, 10);
    const handlers = createBusinessHandlers({
      store,
      now: () => NOW,
      enforcement: {
        env: {
          INDIA_ENFORCEMENT_ENABLED: 'true',
          INDIA_ENFORCEMENT_ALLOWED_PLANS: 'sme',
        } as NodeJS.ProcessEnv,
        resolvePlan: async () => 'free',
      },
    });
    const res = mockResponse();
    await handlers.whatsappCopilot(
      serverRequest({ body: { intent: 'reply', message: 'Hi' } }),
      res.res,
    );
    expect(res.statusCode).toBe(403);
    expect(res.body).toMatchObject({ code: 'plan_not_eligible', plan: 'free' });
  });
});

describe('India credit ledger via payments', () => {
  it('keeps existing balance formula when no usage exists', async () => {
    const { store } = makeStore();
    await seedPaidCredits(store, 7);
    const credits = await getIndiaPaymentCredits({ db: store, userId: USER_ID });
    expect(credits.balance).toBe(7);
    expect(credits.usedCredits).toBe(0);
    expect(credits.usage).toEqual([]);
    expect(credits.grants).toEqual([]);
    expect(new CommerceError(402, 'x').status).toBe(402);
  });

  it('grants plan credits idempotently and computes renewal expiry windows', async () => {
    const { store } = makeStore();
    const first = await grantIndiaPlanCredits({
      db: store,
      userId: USER_ID,
      planId: 'student-weekly',
      source: 'plan',
      referenceId: 'order-1',
      now: NOW,
    });
    expect(first).toMatchObject({
      ok: true,
      created: true,
      balance: 200,
      grant: {
        planId: 'student-weekly',
        credits: 200,
        amountInr: 49,
        source: 'plan',
        status: 'granted',
        referenceId: 'order-1',
      },
    });
    expect(first.grant.expiresAt).toBe('2027-01-02T10:00:00.000Z');

    const duplicate = await grantIndiaPlanCredits({
      db: store,
      userId: USER_ID,
      planId: 'student-weekly',
      source: 'plan',
      referenceId: 'order-1',
    });
    expect(duplicate.created).toBe(false);
    expect(duplicate.grant.id).toBe(first.grant.id);
    expect(await computeIndiaCreditBalance({ db: store, userId: USER_ID })).toBe(200);

    const renewal = await renewIndiaPlan({
      db: store,
      userId: USER_ID,
      planId: 'student-weekly',
      referenceId: 'renew-1',
      now: NOW,
    });
    expect(renewal).toMatchObject({ created: true, balance: 400 });
    expect(renewal.grant).toMatchObject({ source: 'renewal', credits: 200 });
    expect(renewal.grant.expiresAt).toBe('2027-01-02T10:00:00.000Z');

    const pack = await renewIndiaPlan({
      db: store,
      userId: USER_ID,
      planId: 'student-credit-pack',
      now: NOW,
    });
    expect(pack.grant.expiresAt).toBeNull();
    expect(pack.balance).toBe(500);

    const grants = await listIndiaCreditGrants({ db: store, userId: USER_ID });
    expect(grants).toHaveLength(3);
    await expect(
      grantIndiaPlanCredits({ db: store, userId: USER_ID, planId: 'missing-plan' }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      grantIndiaPlanCredits({ db: store, userId: USER_ID, credits: 0 }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('records a plan grant on verified payment without double counting credits', async () => {
    const { store } = makeStore();
    const created = await createIndiaUpiPayment({
      db: store,
      userId: USER_ID,
      body: { planId: 'sme-credit-pack' },
      env: { NODE_ENV: 'test' } as NodeJS.ProcessEnv,
      now: NOW,
    });
    const verified = await verifyIndiaUpiPayment({
      db: store,
      userId: USER_ID,
      body: { paymentId: created.payment.id },
      env: { NODE_ENV: 'test' } as NodeJS.ProcessEnv,
      now: NOW,
    });
    expect(verified.payment.status).toBe('paid');
    const credits = await getIndiaPaymentCredits({ db: store, userId: USER_ID });
    expect(credits.balance).toBe(600);
    expect(credits.grants).toHaveLength(1);
    expect(credits.grants[0]).toMatchObject({
      planId: 'sme-credit-pack',
      credits: 600,
      source: 'payment',
      referenceId: created.payment.id,
    });

    await verifyIndiaUpiPayment({
      db: store,
      userId: USER_ID,
      body: { paymentId: created.payment.id },
      env: { NODE_ENV: 'test' } as NodeJS.ProcessEnv,
      now: NOW,
    });
    expect(await listIndiaCreditGrants({ db: store, userId: USER_ID })).toHaveLength(1);
    expect(await computeIndiaCreditBalance({ db: store, userId: USER_ID })).toBe(600);
  });

  it('defines costs for the newly metered OCR/messaging/core/student/research actions', () => {
    const actions = [
      'document.ocr',
      'messaging.send',
      'trust.citations.verify',
      'language.transform',
      'student.medical.attempt',
      'student.engineering.lab_report',
      'student.engineering.viva',
      'student.engineering.solve',
      'student.placement.resume',
      'student.placement.mock_interview',
      'student.coding.practice',
      'student.coding.judge',
      'research.thesis.originality',
      'research.thesis.format',
      'research.dpr.generate',
      'research.citation.lookup',
    ] as const;
    for (const action of actions) {
      expect(DEFAULT_INDIA_ACTION_COSTS[action]).toBeGreaterThan(0);
    }
    const config = resolveIndiaEnforcementConfig({ env: {} as NodeJS.ProcessEnv });
    expect(config.enabled).toBe(false);
    expect(config.costs['document.ocr']).toBe(DEFAULT_INDIA_ACTION_COSTS['document.ocr']);
    const overridden = resolveIndiaEnforcementConfig({
      env: {} as NodeJS.ProcessEnv,
      config: { enforcement: { enabled: true, costs: { 'document.ocr': 7 } } },
    });
    expect(overridden).toMatchObject({ enabled: true });
    expect(overridden.costs['document.ocr']).toBe(7);
  });
});
