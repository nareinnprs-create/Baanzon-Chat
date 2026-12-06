import type { Response } from 'express';
import type { UsageMeterRow } from './usageMeters';
import type { ServerRequest } from '~/types';
import { createUsageMetersHandler } from './usageMeters';

interface MetersBody {
  plan: string;
  day: string;
  meters: UsageMeterRow[];
}

interface MockRes {
  statusCode: number;
  body: MetersBody | undefined;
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
    json: jest.fn((data: MetersBody) => {
      res.body = data;
      return res;
    }),
  };
  return res as unknown as Response & MockRes;
}

function createHandler(overrides = {}) {
  const deps = {
    planFor: jest.fn().mockResolvedValue('pro'),
    countFor: jest.fn(async (key: string) => {
      if (key.startsWith('img:')) return 12;
      if (key.startsWith('voice:')) return 300;
      return 40;
    }),
    imageCap: jest.fn(() => 75),
    voiceMinutes: jest.fn(() => 120),
    day: jest.fn(() => '2026-12-06'),
    ...overrides,
  };
  return { handler: createUsageMetersHandler(deps), deps };
}

describe('createUsageMetersHandler', () => {
  it('rejects an unauthenticated caller', async () => {
    const { handler } = createHandler();
    const res = mockRes();
    await handler.getUsageMeters({} as ServerRequest, res);
    expect(res.statusCode).toBe(401);
  });

  it('reads every meter from the counter keys the routes meter into', async () => {
    const { handler, deps } = createHandler();
    const res = mockRes();

    await handler.getUsageMeters({ user: { id: 'u1' } } as unknown as ServerRequest, res);

    expect(res.statusCode).toBe(200);
    expect(deps.countFor).toHaveBeenCalledWith('u1:2026-12-06');
    expect(deps.countFor).toHaveBeenCalledWith('img:u1:2026-12-06');
    expect(deps.countFor).toHaveBeenCalledWith('voice:u1:2026-12-06');
    expect(res.body?.plan).toBe('pro');
    expect(res.body?.meters).toEqual([
      { resource: 'messages', used: 40, limit: null, unit: 'messages' },
      { resource: 'images', used: 12, limit: 75, unit: 'images' },
      { resource: 'voice', used: 5, limit: 120, unit: 'min' },
    ]);
  });

  it('reports messages as uncapped rather than inventing a limit', async () => {
    const { handler } = createHandler();
    const res = mockRes();
    await handler.getUsageMeters({ user: { id: 'u1' } } as unknown as ServerRequest, res);
    const messages = res.body?.meters.find((meter) => meter.resource === 'messages');
    expect(messages?.limit).toBeNull();
  });

  it('rounds voice seconds to whole minutes', async () => {
    const { handler } = createHandler({ countFor: jest.fn().mockResolvedValue(89) });
    const res = mockRes();
    await handler.getUsageMeters({ user: { id: 'u1' } } as unknown as ServerRequest, res);
    const voice = res.body?.meters.find((meter) => meter.resource === 'voice');
    expect(voice?.used).toBe(1);
  });

  it('fails closed with a 500 when a counter read throws', async () => {
    const { handler } = createHandler({
      countFor: jest.fn().mockRejectedValue(new Error('db down')),
    });
    const res = mockRes();
    await handler.getUsageMeters({ user: { id: 'u1' } } as unknown as ServerRequest, res);
    expect(res.statusCode).toBe(500);
  });
});
