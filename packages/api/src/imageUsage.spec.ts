import type { Response } from 'express';
import type { ServerRequest } from '~/types';
import { createEntitlementEnforcer } from './billing/enforce';
import { createImageUsageHandler } from './imageUsage';

interface MockRes {
  statusCode: number;
  body: unknown;
  status: jest.Mock;
  json: jest.Mock;
}

function mockRes(): Response & MockRes {
  const res: MockRes = {
    statusCode: 200,
    body: undefined,
    status: jest.fn((code: number) => {
      res.statusCode = code;
      return res;
    }),
    json: jest.fn((data: unknown) => {
      res.body = data;
      return res;
    }),
  };
  return res as unknown as Response & MockRes;
}

function createHandler(overrides = {}) {
  const deps = {
    tierCap: jest.fn().mockResolvedValue(15),
    countToday: jest.fn().mockResolvedValue(4),
    ...overrides,
  };
  return { handler: createImageUsageHandler(deps), deps };
}

const now = () => new Date(2026, 11, 3, 12, 0, 0);

describe('createImageUsageHandler', () => {
  it('returns the used count and the cap the route enforces', async () => {
    const { handler } = createHandler();
    const res = mockRes();

    await handler.getImageUsage({ user: { id: 'u1' } } as ServerRequest, res);

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ used: 4, cap: 15 });
  });

  it('reads the resolved entitlement limit and usage_records from the generation check', async () => {
    const sumUsage = jest.fn().mockResolvedValue(7);
    const instance = createEntitlementEnforcer({
      listPlanEntitlements: jest.fn().mockResolvedValue([]),
      sumUsage,
      now,
    });
    const { handler, deps } = createHandler({
      checkUsage: (userId: string) =>
        instance.check({
          userId,
          plan: 'free',
          resource: 'media',
          window: 'day',
          config: { free: { media: 12 } },
          fallbackLimit: 5,
          fallbackUsed: 4,
        }),
    });
    const res = mockRes();

    await handler.getImageUsage({ user: { id: 'u1' } } as ServerRequest, res);

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ used: 7, cap: 12 });
    expect(sumUsage).toHaveBeenCalledWith({
      userId: 'u1',
      key: 'media',
      from: expect.any(Date),
    });
    expect(deps.countToday).not.toHaveBeenCalled();
    expect(deps.tierCap).not.toHaveBeenCalled();
  });

  it('falls back to the legacy counter and cap when no entitlement limit is configured', async () => {
    const sumUsage = jest.fn();
    const instance = createEntitlementEnforcer({
      listPlanEntitlements: jest.fn().mockResolvedValue([]),
      sumUsage,
      now,
    });
    const { handler } = createHandler({
      checkUsage: (userId: string) =>
        instance.check({
          userId,
          plan: 'free',
          resource: 'media',
          window: 'day',
          fallbackLimit: 5,
          fallbackUsed: 4,
        }),
    });
    const res = mockRes();

    await handler.getImageUsage({ user: { id: 'u1' } } as ServerRequest, res);

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ used: 4, cap: 5 });
    expect(sumUsage).not.toHaveBeenCalled();
  });

  it('falls back to the legacy cap and counter when the enforcer check fails', async () => {
    const { handler, deps } = createHandler({
      checkUsage: jest.fn().mockRejectedValue(new Error('enforcer unavailable')),
    });
    const res = mockRes();

    await handler.getImageUsage({ user: { id: 'u1' } } as ServerRequest, res);

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ used: 4, cap: 15 });
    expect(deps.tierCap).toHaveBeenCalledWith('u1', expect.anything());
    expect(deps.countToday).toHaveBeenCalledWith('u1', expect.anything());
  });

  it('returns 401 without an authenticated user', async () => {
    const { handler, deps } = createHandler();
    const res = mockRes();

    await handler.getImageUsage({} as ServerRequest, res);

    expect(res.statusCode).toBe(401);
    expect(deps.tierCap).not.toHaveBeenCalled();
  });

  it('returns 500 instead of a wrong number when the counter cannot be read', async () => {
    const { handler } = createHandler({
      countToday: jest.fn().mockRejectedValue(new Error('mongo down')),
    });
    const res = mockRes();

    await handler.getImageUsage({ user: { id: 'u1' } } as ServerRequest, res);

    expect(res.statusCode).toBe(500);
  });
});
