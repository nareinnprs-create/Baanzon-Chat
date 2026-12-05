import type { Response } from 'express';
import type { ServerRequest } from '~/types';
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

describe('createImageUsageHandler', () => {
  it('returns the used count and the cap the route enforces', async () => {
    const { handler } = createHandler();
    const res = mockRes();

    await handler.getImageUsage({ user: { id: 'u1' } } as ServerRequest, res);

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ used: 4, cap: 15 });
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
