const mockSubscribePush = jest.fn();
const mockUnsubscribePush = jest.fn();

jest.mock('librechat-data-provider', () => ({
  dataService: {
    subscribePush: (payload: unknown) => mockSubscribePush(payload),
    unsubscribePush: (payload: unknown) => mockUnsubscribePush(payload),
  },
}));

import { getPushSubscription, subscribeToPush, unsubscribeFromPush } from '~/lib/webPush';

const setPushEnvironment = (registration: unknown) => {
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: {
      register: jest.fn(async () => registration),
      getRegistration: jest.fn(async () => registration),
      ready: Promise.resolve(registration),
    },
  });
  Object.defineProperty(window, 'PushManager', {
    configurable: true,
    value: function PushManager() {},
  });
  Object.defineProperty(window, 'Notification', {
    configurable: true,
    value: { requestPermission: jest.fn(async () => 'granted') },
  });
};

describe('webPush', () => {
  beforeEach(() => {
    mockSubscribePush.mockReset().mockResolvedValue(undefined);
    mockUnsubscribePush.mockReset().mockResolvedValue(undefined);
  });

  afterEach(() => {
    delete (navigator as unknown as { serviceWorker?: unknown }).serviceWorker;
    delete (window as Window & { PushManager?: unknown }).PushManager;
    delete (window as Window & { Notification?: unknown }).Notification;
  });

  it('returns null when push is unsupported', async () => {
    await expect(getPushSubscription()).resolves.toBeNull();
  });

  it('returns the existing browser subscription when present', async () => {
    const subscription = { endpoint: 'https://push.example/abc' };
    setPushEnvironment({ pushManager: { getSubscription: jest.fn(async () => subscription) } });

    await expect(getPushSubscription()).resolves.toBe(subscription);
  });

  it('returns null when reading the subscription fails', async () => {
    setPushEnvironment({
      pushManager: {
        getSubscription: jest.fn(async () => {
          throw new Error('blocked');
        }),
      },
    });

    await expect(getPushSubscription()).resolves.toBeNull();
  });

  it('subscribes an existing browser subscription without creating a duplicate', async () => {
    const existing = {
      endpoint: 'https://push.example/existing',
      toJSON: () => ({
        endpoint: 'https://push.example/existing',
        keys: { p256dh: 'p256dh-key', auth: 'auth-key' },
      }),
    };
    const subscribe = jest.fn();
    setPushEnvironment({
      pushManager: {
        getSubscription: jest.fn(async () => existing),
        subscribe,
      },
    });

    await subscribeToPush('test-public-key');

    expect(subscribe).not.toHaveBeenCalled();
    expect(mockSubscribePush).toHaveBeenCalledWith(
      expect.objectContaining({
        endpoint: 'https://push.example/existing',
        keys: { p256dh: 'p256dh-key', auth: 'auth-key' },
      }),
    );
  });

  it('unsubscribes on the server before dropping the browser subscription', async () => {
    const subscription = {
      endpoint: 'https://push.example/existing',
      unsubscribe: jest.fn(async () => true),
    };
    setPushEnvironment({ pushManager: { getSubscription: jest.fn(async () => subscription) } });

    await unsubscribeFromPush();

    expect(mockUnsubscribePush).toHaveBeenCalledWith({
      endpoint: 'https://push.example/existing',
    });
    expect(subscription.unsubscribe).toHaveBeenCalled();
  });
});
