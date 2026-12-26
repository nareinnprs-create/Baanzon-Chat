import type { Response } from 'express';
import type { ServerRequest } from '~/types';
import {
  createIndiaResearchHandlers,
  INDIA_RESEARCH_KINDS,
  type IndiaRecordLike,
  type IndiaRecordStore,
} from './handlers';

function createStore() {
  let seq = 0;
  const records: Array<IndiaRecordLike & { kind: string; user: string }> = [];
  const store: IndiaRecordStore = {
    createIndiaRecord: jest.fn(async (userId, kind, data) => {
      seq += 1;
      const record = {
        id: `rec-${seq}`,
        user: userId,
        kind,
        data: { ...data },
        createdAt: '2026-12-26T00:00:00.000Z',
        updatedAt: '2026-12-26T00:00:00.000Z',
      };
      records.push(record);
      return {
        id: record.id,
        data: record.data,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
      };
    }),
    listIndiaRecords: jest.fn(async () => []),
    getIndiaRecord: jest.fn(async () => null),
    updateIndiaRecord: jest.fn(async () => null),
    deleteIndiaRecord: jest.fn(async () => false),
  };
  return { store, records };
}

function createRes() {
  const res: Record<string, jest.Mock> = {};
  res.status = jest.fn(() => res);
  res.json = jest.fn(() => res);
  return res as unknown as Response & { status: jest.Mock; json: jest.Mock };
}

function createReq(overrides: Record<string, unknown> = {}): ServerRequest {
  return {
    user: { id: 'user-1' },
    body: {},
    params: {},
    query: {},
    ...overrides,
  } as unknown as ServerRequest;
}

describe('India research depth handlers (E6/E7)', () => {
  it('wires citation lookup through the adapter and validates input/auth', async () => {
    const { store } = createStore();
    const lookup = jest.fn(async () => ({
      status: 'NOT_CONFIGURED' as const,
      provider: 'none',
      doi: '10.1000/xyz',
      reason: 'not configured',
    }));
    const handlers = createIndiaResearchHandlers({
      db: store,
      citationAdapter: { provider: 'none', configured: false, lookup },
    });

    let res = createRes();
    await handlers.lookupCitation(
      createReq({ user: undefined, body: { doi: '10.1000/xyz' } }),
      res,
    );
    expect(res.status).toHaveBeenCalledWith(401);

    res = createRes();
    await handlers.lookupCitation(createReq({ body: {} }), res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(lookup).not.toHaveBeenCalled();

    res = createRes();
    await handlers.lookupCitation(createReq({ body: { doi: '10.1000/xyz' } }), res);
    expect(lookup).toHaveBeenCalledWith('10.1000/xyz');
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'NOT_CONFIGURED', provider: 'none' }),
    );
  });

  it('returns heuristic plus explicit external originality provider result', async () => {
    const { store } = createStore();
    const check = jest.fn(async () => ({
      status: 'OK' as const,
      provider: 'external-check',
      similarityPercent: 8,
      disclaimer: 'advisory',
    }));
    const handlers = createIndiaResearchHandlers({
      db: store,
      originalityAdapter: { provider: 'external-check', configured: true, check },
    });

    let res = createRes();
    await handlers.checkOriginalityExternal(createReq({ body: {} }), res);
    expect(res.status).toHaveBeenCalledWith(400);

    res = createRes();
    await handlers.checkOriginalityExternal(
      createReq({ body: { text: 'This is a short thesis paragraph with (Rao, 2024) citation.' } }),
      res,
    );
    expect(check).toHaveBeenCalledTimes(1);
    expect(res.status).toHaveBeenCalledWith(200);
    const payload = res.json.mock.calls[0][0];
    expect(payload.heuristic).toMatchObject({ metrics: { words: expect.any(Number) } });
    expect(payload.external).toMatchObject({ status: 'OK', similarityPercent: 8 });
  });

  it('lists bank DPR templates and generates/persists a bank DPR', async () => {
    const { store, records } = createStore();
    const handlers = createIndiaResearchHandlers({ db: store });

    let res = createRes();
    await handlers.listBankDprTemplates(createReq(), res);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json.mock.calls[0][0].count).toBeGreaterThanOrEqual(5);

    res = createRes();
    await handlers.generateBankDpr(createReq({ body: {} }), res);
    expect(res.status).toHaveBeenCalledWith(400);

    res = createRes();
    await handlers.generateBankDpr(
      createReq({ body: { idea: 'A UPI accounting app for kirana shops', bank: 'sbi' } }),
      res,
    );
    expect(res.status).toHaveBeenCalledWith(200);
    const payload = res.json.mock.calls[0][0];
    expect(payload.bank).toBe('State Bank of India');
    expect(payload.recordId).toBeDefined();
    expect(records.some((record) => record.kind === INDIA_RESEARCH_KINDS.bankDpr)).toBe(true);
  });

  it('exports financial models as CSV/JSON from inputs or supplied financials', async () => {
    const { store } = createStore();
    const handlers = createIndiaResearchHandlers({ db: store });

    let res = createRes();
    await handlers.exportFinancialModel(
      createReq({
        body: {
          idea: 'A UPI accounting app',
          priceInr: 499,
          monthlyUnitsYear1: 100,
          format: 'csv',
        },
      }),
      res,
    );
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json.mock.calls[0][0].format).toBe('csv');
    expect(res.json.mock.calls[0][0].content.split('\n')[0]).toContain('revenue_inr');

    res = createRes();
    await handlers.exportFinancialModel(
      createReq({
        body: {
          format: 'json',
          financials: {
            currency: 'INR',
            assumptions: [],
            unitEconomics: {},
            projections: [
              {
                year: 1,
                units: 10,
                revenueInr: 1000,
                variableCostsInr: 400,
                grossProfitInr: 600,
                marketingInr: 150,
                fixedCostsInr: 200,
                ebitdaInr: 250,
                marginPct: 25,
              },
            ],
            breakEven: {},
            fundingAsk: {},
          },
        },
      }),
      res,
    );
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json.mock.calls[0][0]).toMatchObject({ format: 'json', rowCount: 1 });

    res = createRes();
    await handlers.exportFinancialModel(
      createReq({ body: { idea: 'A UPI accounting app', format: 'xml' } }),
      res,
    );
    expect(res.status).toHaveBeenCalledWith(400);
  });
});
