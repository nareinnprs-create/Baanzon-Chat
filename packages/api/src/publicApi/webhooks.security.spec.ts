import type { Request, Response } from 'express';
import type { WebhookDeliveryRecord, WebhookRecord, WebhookStore } from './webhooks';
import {
  createWebhookDispatcher,
  createWebhookHandlers,
  isPrivateAddress,
  validateWebhookUrl,
} from './webhooks';

const PUBLIC_IP = { address: '93.184.216.34', family: 4 };
const publicResolveHost = jest.fn(async () => [PUBLIC_IP]);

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
    send(body: unknown) {
      res.body = body;
      return res;
    },
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return res as unknown as Response & { statusCode: number; body: any };
}

function makeStore(overrides: Partial<WebhookStore> = {}) {
  const deliveries = new Map<string, WebhookDeliveryRecord>();
  const store: WebhookStore = {
    createWebhook: jest.fn(),
    listWebhooks: jest.fn(async () => []),
    getWebhook: jest.fn(async () => null),
    updateWebhook: jest.fn(async () => null),
    deleteWebhook: jest.fn(async () => false),
    createWebhookDelivery: jest.fn(async (input) => {
      const key = `${input.webhookId}:${input.idempotencyKey ?? input.eventId}`;
      const existing = deliveries.get(key);
      if (existing) {
        return existing;
      }
      const row: WebhookDeliveryRecord = {
        id: `delivery-${deliveries.size + 1}`,
        webhookId: input.webhookId,
        userId: input.userId,
        event: input.event,
        eventId: input.eventId,
        idempotencyKey: input.idempotencyKey,
        status: 'pending',
        attempts: 0,
      };
      deliveries.set(key, row);
      return row;
    }),
    updateWebhookDelivery: jest.fn(async (id, patch) => {
      for (const row of deliveries.values()) {
        if (row.id === id) {
          Object.assign(row, patch);
          return row;
        }
      }
      return null;
    }),
    listWebhookDeliveries: jest.fn(async () => []),
    ...overrides,
  };
  return { store, deliveries };
}

function fetchResponse(status: number, body = 'ok', headers: Record<string, string> = {}) {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: { get: (name: string) => headers[name.toLowerCase()] ?? null },
    text: async () => body,
    json: async () => JSON.parse(body),
  } as unknown as Response;
}

const webhook: WebhookRecord = {
  id: 'wh1',
  userId: 'user-1',
  url: 'https://hooks.example.test/events',
  events: ['*'],
  secret: 'whsec_test_secret',
  active: true,
};

describe('webhook SSRF validation', () => {
  it.each([
    'http://127.0.0.1/hook',
    'http://localhost/hook',
    'http://10.0.0.5/hook',
    'http://172.16.0.1/hook',
    'http://192.168.1.10/hook',
    'http://169.254.169.254/latest/meta-data',
    'http://[::1]/hook',
    'http://[::ffff:127.0.0.1]/hook',
    'http://[fd00::1]/hook',
    'http://[fe80::1]/hook',
    'http://metadata.google.internal/computeMetadata/v1',
    'http://user:pass@hooks.example.test/hook',
    'file:///etc/passwd',
  ])('blocks %s', async (url) => {
    const result = await validateWebhookUrl(url, { resolveHost: publicResolveHost });
    expect(result.ok).toBe(false);
  });

  it('classifies private and public addresses', () => {
    expect(isPrivateAddress('127.0.0.1')).toBe(true);
    expect(isPrivateAddress('0.0.0.0')).toBe(true);
    expect(isPrivateAddress('169.254.169.254')).toBe(true);
    expect(isPrivateAddress('::1')).toBe(true);
    expect(isPrivateAddress('::ffff:10.0.0.1')).toBe(true);
    expect(isPrivateAddress('93.184.216.34')).toBe(false);
    expect(isPrivateAddress('2606:2800:220:1:248:1893:25c8:1946')).toBe(false);
  });

  it('resolves a webhook hostname once per hop so the connect cannot rebind', async () => {
    const { store } = makeStore();
    const resolveHost = jest.fn(async () => [PUBLIC_IP]);
    const fetchImpl = jest.fn(async () => fetchResponse(200, 'ok'));
    const dispatcher = createWebhookDispatcher({
      store,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      resolveHost,
      retryDelaysMs: [0],
    });
    const result = await dispatcher.deliver({
      webhook,
      event: 'webhook.test',
      eventId: 'evt_single_resolve',
      data: {},
    });
    expect(result?.status).toBe('delivered');
    expect(resolveHost).toHaveBeenCalledTimes(1);
    expect(resolveHost).toHaveBeenCalledWith('hooks.example.test');
    expect(fetchImpl).toHaveBeenCalledWith(
      'https://hooks.example.test/events',
      expect.objectContaining({ redirect: 'manual' }),
    );
  });

  it('blocks hostnames whose DNS resolves to a private address and DNS failures', async () => {
    const privateDns = jest.fn(async () => [{ address: '10.0.0.8', family: 4 }]);
    await expect(
      validateWebhookUrl('https://rebind.example.test/hook', { resolveHost: privateDns }),
    ).resolves.toMatchObject({ ok: false, reason: 'private_address' });

    const mixedDns = jest.fn(async () => [PUBLIC_IP, { address: '192.168.0.2', family: 4 }]);
    await expect(
      validateWebhookUrl('https://mixed.example.test/hook', { resolveHost: mixedDns }),
    ).resolves.toMatchObject({ ok: false, reason: 'private_address' });

    const failingDns = jest.fn(async () => {
      throw new Error('ENOTFOUND');
    });
    await expect(
      validateWebhookUrl('https://missing.example.test/hook', { resolveHost: failingDns }),
    ).resolves.toMatchObject({ ok: false, reason: 'dns_resolution_failed' });

    await expect(
      validateWebhookUrl('https://hooks.example.test/hook', { resolveHost: publicResolveHost }),
    ).resolves.toMatchObject({ ok: true });
  });

  it('rejects private webhook URLs when creating or updating a webhook', async () => {
    const { store } = makeStore();
    const dispatcher = createWebhookDispatcher({ store, resolveHost: publicResolveHost });
    const handlers = createWebhookHandlers({ store, dispatcher, resolveHost: publicResolveHost });
    const req = {
      user: { id: 'user-1' },
      body: { url: 'http://169.254.169.254/latest/meta-data', events: ['*'] },
    } as unknown as Request;
    const res = mockRes();
    await handlers.create(req, res);
    expect(res.statusCode).toBe(400);
    expect(res.body.error.code).toBe('invalid_webhook_url');
    expect(store.createWebhook).not.toHaveBeenCalled();

    const updateRes = mockRes();
    await handlers.update(
      {
        user: { id: 'user-1' },
        params: { id: 'wh1' },
        body: { url: 'http://127.0.0.1/internal' },
      } as unknown as Request,
      updateRes,
    );
    expect(updateRes.statusCode).toBe(400);
    expect(store.updateWebhook).not.toHaveBeenCalled();
  });
});

describe('webhook delivery SSRF and idempotency', () => {
  it('blocks a redirect to a private address without following it', async () => {
    const { store } = makeStore();
    const fetchImpl = jest.fn(async () =>
      fetchResponse(302, '', { location: 'http://127.0.0.1/admin' }),
    );
    const dispatcher = createWebhookDispatcher({
      store,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      resolveHost: publicResolveHost,
      retryDelaysMs: [0],
    });
    const result = await dispatcher.deliver({
      webhook,
      event: 'webhook.test',
      eventId: 'evt_redirect_blocked',
      data: {},
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(result?.status).toBe('failed');
    expect(result?.error).toContain('Blocked webhook redirect');
  });

  it('follows a redirect only after validating the public target and enforces the redirect cap', async () => {
    const { store } = makeStore();
    const fetchImpl = jest
      .fn()
      .mockResolvedValueOnce(
        fetchResponse(307, '', { location: 'https://hooks2.example.test/events' }),
      )
      .mockResolvedValueOnce(fetchResponse(200, 'ok'));
    const dispatcher = createWebhookDispatcher({
      store,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      resolveHost: publicResolveHost,
      retryDelaysMs: [0],
    });
    const result = await dispatcher.deliver({
      webhook,
      event: 'webhook.test',
      eventId: 'evt_redirect_ok',
      data: {},
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect((fetchImpl.mock.calls[0][1] as RequestInit).redirect).toBe('manual');
    expect(result?.status).toBe('delivered');

    const loopFetch = jest.fn(async () =>
      fetchResponse(307, '', { location: 'https://hooks.example.test/again' }),
    );
    const { store: loopStore } = makeStore();
    const loopDispatcher = createWebhookDispatcher({
      store: loopStore,
      fetchImpl: loopFetch as unknown as typeof fetch,
      resolveHost: publicResolveHost,
      retryDelaysMs: [0],
      maxRedirects: 2,
    });
    const loopResult = await loopDispatcher.deliver({
      webhook,
      event: 'webhook.test',
      eventId: 'evt_redirect_loop',
      data: {},
    });
    expect(loopFetch).toHaveBeenCalledTimes(3);
    expect(loopResult?.error).toContain('Too many webhook redirects');
  });

  it('dedupes repeated emits with the same eventId (idempotency key)', async () => {
    const { store, deliveries } = makeStore();
    (store.listWebhooks as jest.Mock).mockResolvedValue([webhook]);
    const fetchImpl = jest.fn(async () => fetchResponse(200, 'ok'));
    const dispatcher = createWebhookDispatcher({
      store,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      resolveHost: publicResolveHost,
      retryDelaysMs: [0],
    });

    const first = await dispatcher.emit({
      userId: 'user-1',
      event: 'chat.completion.completed',
      eventId: 'evt_same',
      data: { ok: true },
    });
    const second = await dispatcher.emit({
      userId: 'user-1',
      event: 'chat.completion.completed',
      eventId: 'evt_same',
      data: { ok: true },
    });

    expect(first.eventId).toBe('evt_same');
    expect(second.eventId).toBe('evt_same');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(deliveries.size).toBe(1);
    expect(second.deliveries[0]?.status).toBe('delivered');
    expect(store.createWebhookDelivery).toHaveBeenCalledTimes(2);
  });

  it('shares one in-flight delivery for concurrent duplicate emits', async () => {
    const { store } = makeStore();
    (store.listWebhooks as jest.Mock).mockResolvedValue([webhook]);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const fetchImpl = jest.fn(async () => {
      await gate;
      return fetchResponse(200, 'ok');
    });
    const dispatcher = createWebhookDispatcher({
      store,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      resolveHost: publicResolveHost,
      retryDelaysMs: [0],
    });

    const first = dispatcher.emit({
      userId: 'user-1',
      event: 'chat.completion.completed',
      eventId: 'evt_concurrent',
      data: {},
    });
    const second = dispatcher.emit({
      userId: 'user-1',
      event: 'chat.completion.completed',
      eventId: 'evt_concurrent',
      data: {},
    });
    await new Promise((resolve) => setImmediate(resolve));
    release();
    await Promise.all([first, second]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
