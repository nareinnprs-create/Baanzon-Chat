import type { UsageRecordSummary } from '@librechat/data-schemas';
import type { Response } from 'express';
import type { ServerRequest } from '~/types/http';
import { createAdminUsageHandlers } from './usage';

jest.mock('@librechat/data-schemas', () => ({
  ...jest.requireActual('@librechat/data-schemas'),
  logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn() },
}));

const row: UsageRecordSummary = {
  key: 'tokens',
  scope: 'user',
  unit: 'tokens',
  total: 150,
  count: 2,
  lastRecordedAt: new Date('2025-01-20T00:00:00.000Z'),
};

function createReq(overrides: { query?: Record<string, unknown>; user?: unknown } = {}) {
  return {
    query: overrides.query ?? {},
    params: {},
    body: {},
    headers: {},
    user:
      'user' in overrides
        ? overrides.user
        : {
            id: 'admin-1',
            role: 'ADMIN',
            tenantId: 'tenant-a',
            name: 'Admin',
          },
  } as unknown as ServerRequest;
}

function createRes() {
  const json = jest.fn();
  const status = jest.fn().mockReturnValue({ json });
  const res = { status, json } as unknown as Response;
  return { res, status, json };
}

function createDeps(overrides: Record<string, unknown> = {}) {
  return {
    summarizeUsageRecords: jest.fn().mockResolvedValue([row]),
    ...overrides,
  };
}

describe('createAdminUsageHandlers', () => {
  it('returns 401 without an authenticated caller', async () => {
    const handlers = createAdminUsageHandlers(createDeps());
    const { res, status, json } = createRes();
    await handlers.getUsageRollup(createReq({ user: undefined }), res);
    expect(status).toHaveBeenCalledWith(401);
    expect(json).toHaveBeenCalledWith({ error: 'Authentication required' });
  });

  it('returns the tenant rollup with parsed dates and ISO timestamps', async () => {
    const deps = createDeps();
    const handlers = createAdminUsageHandlers(deps);
    const { res, status, json } = createRes();
    await handlers.getUsageRollup(
      createReq({
        query: {
          from: '2025-01-01',
          to: '2025-01-31',
          key: ' tokens ',
          scope: 'user',
        },
      }),
      res,
    );
    expect(status).toHaveBeenCalledWith(200);
    expect(deps.summarizeUsageRecords).toHaveBeenCalledWith({
      tenantId: 'tenant-a',
      from: new Date('2025-01-01T00:00:00.000Z'),
      to: new Date('2025-01-31T23:59:59.999Z'),
      key: 'tokens',
      scope: 'user',
    });
    expect(json).toHaveBeenCalledWith({
      usage: [
        {
          ...row,
          lastRecordedAt: '2025-01-20T00:00:00.000Z',
        },
      ],
      totalRecords: 2,
      from: '2025-01-01T00:00:00.000Z',
      to: '2025-01-31T23:59:59.999Z',
    });
  });

  it('omits filters and returns empty windows as null', async () => {
    const deps = createDeps({ summarizeUsageRecords: jest.fn().mockResolvedValue([]) });
    const handlers = createAdminUsageHandlers(deps);
    const { res, json } = createRes();
    await handlers.getUsageRollup(createReq(), res);
    expect(deps.summarizeUsageRecords).toHaveBeenCalledWith({
      tenantId: 'tenant-a',
      from: undefined,
      to: undefined,
      scope: undefined,
      key: undefined,
    });
    expect(json).toHaveBeenCalledWith({
      usage: [],
      totalRecords: 0,
      from: null,
      to: null,
    });
  });

  it.each([
    ['bad from', { from: 'garbage' }, /from/],
    ['bad to', { to: '2025-02-31' }, /to/],
    ['reversed range', { from: '2025-02-01', to: '2025-01-01' }, /earlier/],
    ['unknown scope', { scope: 'tenant' }, /scope/],
    ['non-string scope', { scope: ['user'] }, /scope/],
    ['overlong key', { key: 'k'.repeat(201) }, /too long/],
    ['non-string key', { key: ['tokens'] }, /key/],
  ])('rejects %s with 400 before querying', async (_label, query, error) => {
    const deps = createDeps();
    const handlers = createAdminUsageHandlers(deps);
    const { res, status, json } = createRes();
    await handlers.getUsageRollup(createReq({ query }), res);
    expect(status).toHaveBeenCalledWith(400);
    expect(json.mock.calls[0][0].error).toMatch(error as RegExp);
    expect(deps.summarizeUsageRecords).not.toHaveBeenCalled();
  });

  it('returns 500 when the rollup query fails', async () => {
    const deps = createDeps({
      summarizeUsageRecords: jest.fn().mockRejectedValue(new Error('boom')),
    });
    const handlers = createAdminUsageHandlers(deps);
    const { res, status, json } = createRes();
    await handlers.getUsageRollup(createReq(), res);
    expect(status).toHaveBeenCalledWith(500);
    expect(json).toHaveBeenCalledWith({ error: 'Failed to load usage rollup' });
  });
});
