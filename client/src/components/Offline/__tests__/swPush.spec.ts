import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

type Listener = (event: any) => void;
type FakeClient = {
  url: string;
  focus: jest.Mock;
  navigate?: jest.Mock;
};

const OFFLINE_URL = 'https://app.test/offline.html';

const loadWorker = () => {
  const source = readFileSync(resolve(__dirname, '../../../../public/sw-push.js'), 'utf8');
  const listeners: Record<string, Listener[]> = {};
  const cacheAdd = jest.fn(async () => undefined);
  const cacheMatch = jest.fn(async () => ({ body: 'offline' }));
  const caches = {
    open: jest.fn(async () => ({ add: cacheAdd })),
    match: cacheMatch,
  };
  const showNotification = jest.fn(async () => undefined);
  const openWindow = jest.fn(async () => undefined);
  const matchAll = jest.fn(async (): Promise<FakeClient[]> => []);
  const self = {
    registration: { scope: 'https://app.test/', showNotification },
    clients: { matchAll, openWindow },
    skipWaiting: jest.fn(async () => undefined),
    addEventListener: (type: string, listener: Listener) => {
      (listeners[type] ??= []).push(listener);
    },
  };
  class FakeResponse {
    status: number;
    body: string;
    constructor(body: string, init?: { status?: number }) {
      this.body = body;
      this.status = init?.status ?? 200;
    }
  }
  runInNewContext(source, {
    self,
    caches,
    URL,
    Response: FakeResponse,
    fetch: jest.fn(async () => {
      throw new Error('offline');
    }),
    console,
  });
  return { listeners, self, caches, cacheAdd, cacheMatch, showNotification, openWindow, matchAll };
};

const dispatch = (listeners: Record<string, Listener[]>, type: string, event: any) => {
  const handler = listeners[type]?.[0];
  if (!handler) {
    throw new Error(`No ${type} listener registered`);
  }
  handler(event);
};

describe('sw-push service worker helper', () => {
  it('caches offline.html on install and skips waiting', async () => {
    const worker = loadWorker();
    const waits: Promise<unknown>[] = [];
    dispatch(worker.listeners, 'install', { waitUntil: (p: Promise<unknown>) => waits.push(p) });
    await Promise.all(waits);

    expect(worker.caches.open).toHaveBeenCalledWith('baanzon-offline-v1');
    expect(worker.cacheAdd).toHaveBeenCalledWith(OFFLINE_URL);
    expect(worker.self.skipWaiting).toHaveBeenCalled();
  });

  it('falls back to the cached offline page for failed navigations only', async () => {
    const worker = loadWorker();
    let responded: Promise<unknown> | undefined;
    dispatch(worker.listeners, 'fetch', {
      request: { method: 'GET', mode: 'navigate' },
      respondWith: (p: Promise<unknown>) => {
        responded = p;
      },
    });
    await expect(responded).resolves.toEqual({ body: 'offline' });
    expect(worker.cacheMatch).toHaveBeenCalledWith(OFFLINE_URL, { ignoreSearch: true });

    let passthrough: Promise<unknown> | undefined;
    dispatch(worker.listeners, 'fetch', {
      request: { method: 'GET', mode: 'cors' },
      respondWith: (p: Promise<unknown>) => {
        passthrough = p;
      },
    });
    expect(passthrough).toBeUndefined();
  });

  it('localizes the uncached offline fallback from the embedded locale table', async () => {
    const worker = loadWorker();
    (worker.cacheMatch as jest.Mock).mockResolvedValueOnce(undefined);
    const workerSelf = worker.self as unknown as Record<string, unknown>;
    workerSelf.navigator = { language: 'hi' };
    workerSelf.__BAANZON_OFFLINE_I18N__ = {
      hi: { offline: 'आप ऑफ़लाइन हैं', body: 'कनेक्शन जांचें।', retry: 'फिर कोशिश करें' },
    };
    let responded: Promise<{ status: number; body: string }> | undefined;
    dispatch(worker.listeners, 'fetch', {
      request: { method: 'GET', mode: 'navigate' },
      respondWith: (p: Promise<{ status: number; body: string }>) => {
        responded = p;
      },
    });
    const response = await responded;
    expect(response?.status).toBe(503);
    expect(response?.body).toContain('आप ऑफ़लाइन हैं');
    expect(response?.body).toContain('फिर कोशिश करें');
    expect(response?.body).toContain('lang="hi"');
  });

  it('shows push notifications with title, body and link data', async () => {
    const worker = loadWorker();
    const waits: Promise<unknown>[] = [];
    dispatch(worker.listeners, 'push', {
      data: { json: () => ({ title: 'Research ready', body: 'Open to read', link: '/c/abc' }) },
      waitUntil: (p: Promise<unknown>) => waits.push(p),
    });
    await Promise.all(waits);

    expect(worker.showNotification).toHaveBeenCalledWith(
      'Research ready',
      expect.objectContaining({
        body: 'Open to read',
        data: { link: '/c/abc' },
      }),
    );
  });

  it('opens the linked URL in a new window when no app window is open', async () => {
    const worker = loadWorker();
    const waits: Promise<unknown>[] = [];
    dispatch(worker.listeners, 'notificationclick', {
      notification: { close: jest.fn(), data: { link: '/c/abc' } },
      waitUntil: (p: Promise<unknown>) => waits.push(p),
    });
    await Promise.all(waits);

    expect(worker.openWindow).toHaveBeenCalledWith('https://app.test/c/abc');
  });

  it('focuses a matching window and navigates an existing window to the linked URL', async () => {
    const matching = loadWorker();
    const matchingClient: FakeClient = {
      url: 'https://app.test/c/abc',
      focus: jest.fn(async () => undefined),
      navigate: jest.fn(async () => undefined),
    };
    matching.matchAll.mockResolvedValue([matchingClient]);
    const matchingWaits: Promise<unknown>[] = [];
    dispatch(matching.listeners, 'notificationclick', {
      notification: { close: jest.fn(), data: { link: '/c/abc' } },
      waitUntil: (p: Promise<unknown>) => matchingWaits.push(p),
    });
    await Promise.all(matchingWaits);
    expect(matchingClient.focus).toHaveBeenCalled();
    expect(matchingClient.navigate).not.toHaveBeenCalled();

    const other = loadWorker();
    const otherClient: FakeClient = {
      url: 'https://app.test/c/old',
      focus: jest.fn(async () => undefined),
      navigate: jest.fn(async () => undefined),
    };
    other.matchAll.mockResolvedValue([otherClient]);
    const otherWaits: Promise<unknown>[] = [];
    dispatch(other.listeners, 'notificationclick', {
      notification: { close: jest.fn(), data: { link: '/c/new' } },
      waitUntil: (p: Promise<unknown>) => otherWaits.push(p),
    });
    await Promise.all(otherWaits);
    expect(otherClient.focus).toHaveBeenCalled();
    expect(otherClient.navigate).toHaveBeenCalledWith('https://app.test/c/new');
    expect(other.openWindow).not.toHaveBeenCalled();
  });
});
