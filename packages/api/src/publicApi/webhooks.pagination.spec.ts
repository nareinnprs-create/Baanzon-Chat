import type { Request, Response } from 'express';
import type { WebhookDeliveryRecord, WebhookRecord, WebhookStore } from './webhooks';
import { createWebhookHandlers, createWebhookDispatcher } from './webhooks';

function mockRes() {
  const res = {
    statusCode: 200,
    body: undefined as unknown,
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(body: unknown) {
      res.body = body;
      return res;
    },
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return res as unknown as Response & { statusCode: number; body: any };
}

function makeStore(overrides: Partial<WebhookStore> = {}): WebhookStore {
  return {
    createWebhook: jest.fn(),
    listWebhooks: jest.fn(async () => []),
    getWebhook: jest.fn(async () => null),
    updateWebhook: jest.fn(async () => null),
    deleteWebhook: jest.fn(async () => false),
    createWebhookDelivery: jest.fn(),
    updateWebhookDelivery: jest.fn(async () => null),
    listWebhookDeliveries: jest.fn(async () => []),
    ...overrides,
  } as WebhookStore;
}

const rows = [
  {
    id: 'wh-1',
    _id: '507f1f77bcf86cd799439011',
    userId: 'user-1',
    url: 'https://hooks.example.test/1',
    events: ['*'],
    active: true,
    createdAt: new Date('2026-12-27T10:00:00.000Z'),
  },
  {
    id: 'wh-2',
    _id: '507f1f77bcf86cd799439012',
    userId: 'user-1',
    url: 'https://hooks.example.test/2',
    events: ['*'],
    active: true,
    createdAt: new Date('2026-12-26T10:00:00.000Z'),
  },
] as unknown as WebhookRecord[];

describe('public API webhook pagination', () => {
  it('returns items/data with nextCursor and passes limit+1 + cursor to the store', async () => {
    const listWebhooks = jest.fn(async () => rows);
    const store = makeStore({
      listWebhooks: listWebhooks as unknown as WebhookStore['listWebhooks'],
    });
    const dispatcher = createWebhookDispatcher({ store });
    const handlers = createWebhookHandlers({ store, dispatcher });

    const res = mockRes();
    await handlers.list(
      { user: { id: 'user-1' }, query: { limit: '1' } } as unknown as Request,
      res,
    );

    expect(listWebhooks).toHaveBeenCalledWith({
      userId: 'user-1',
      tenantId: undefined,
      limit: 2,
    });
    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({
      object: 'list',
      has_more: true,
    });
    expect(res.body.data).toHaveLength(1);
    expect(res.body.items).toEqual(res.body.data);
    expect(typeof res.body.nextCursor).toBe('string');

    const nextRes = mockRes();
    await handlers.list(
      {
        user: { id: 'user-1' },
        query: { limit: '1', cursor: res.body.nextCursor },
      } as unknown as Request,
      nextRes,
    );
    expect(listWebhooks).toHaveBeenLastCalledWith({
      userId: 'user-1',
      tenantId: undefined,
      limit: 2,
      cursor: res.body.nextCursor,
    });
  });

  it('paginates webhook deliveries with nextCursor', async () => {
    const deliveries = [
      {
        id: 'd-1',
        _id: '507f1f77bcf86cd799439021',
        webhookId: 'wh-1',
        userId: 'user-1',
        event: 'webhook.test',
        eventId: 'evt-1',
        status: 'delivered',
        attempts: 1,
        createdAt: new Date('2026-12-27T10:00:00.000Z'),
      },
      {
        id: 'd-2',
        _id: '507f1f77bcf86cd799439022',
        webhookId: 'wh-1',
        userId: 'user-1',
        event: 'webhook.test',
        eventId: 'evt-2',
        status: 'delivered',
        attempts: 1,
        createdAt: new Date('2026-12-26T10:00:00.000Z'),
      },
    ] as unknown as WebhookDeliveryRecord[];
    const listWebhookDeliveries = jest.fn(async () => deliveries);
    const store = makeStore({
      getWebhook: jest.fn(async () => rows[0]),
      listWebhookDeliveries:
        listWebhookDeliveries as unknown as WebhookStore['listWebhookDeliveries'],
    });
    const dispatcher = createWebhookDispatcher({ store });
    const handlers = createWebhookHandlers({ store, dispatcher });

    const res = mockRes();
    await handlers.deliveries(
      {
        user: { id: 'user-1' },
        params: { id: 'wh-1' },
        query: { limit: '1' },
      } as unknown as Request,
      res,
    );

    expect(listWebhookDeliveries).toHaveBeenCalledWith('wh-1', 'user-1', { limit: 2 });
    expect(res.body.data).toHaveLength(1);
    expect(res.body.items).toHaveLength(1);
    expect(typeof res.body.nextCursor).toBe('string');
  });
});
