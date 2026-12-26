import type { NotificationDataSource } from './types';
import { createDatabaseDigestLock } from './lock';
import { createDigestDelivery } from './delivery';

const NOW = new Date('2026-12-26T12:00:00.000Z');

describe('createDatabaseDigestLock', () => {
  it('returns null when no store is available so the in-process fallback runs', () => {
    expect(createDatabaseDigestLock()).toBeNull();
    expect(createDatabaseDigestLock({ store: null })).toBeNull();
  });

  it('acquires with a generated owner token and injects the clock', async () => {
    const store = {
      acquireDigestLock: jest.fn().mockResolvedValue(true),
      releaseDigestLock: jest.fn().mockResolvedValue(true),
    };
    const lock = createDatabaseDigestLock({
      store,
      now: () => NOW,
      generateToken: () => 'token-1',
    });

    const token = await lock!.acquire('digest:key', 120_000);
    expect(token).toBe('token-1');
    expect(store.acquireDigestLock).toHaveBeenCalledWith({
      key: 'digest:key',
      owner: 'token-1',
      ttlMs: 120_000,
      now: NOW,
    });

    await lock!.release('digest:key', 'token-1');
    expect(store.releaseDigestLock).toHaveBeenCalledWith({
      key: 'digest:key',
      owner: 'token-1',
    });
  });

  it('returns null when the store reports the lock is held', async () => {
    const store = {
      acquireDigestLock: jest.fn().mockResolvedValue(false),
      releaseDigestLock: jest.fn(),
    };
    const lock = createDatabaseDigestLock({ store, now: () => NOW, generateToken: () => 't' });
    expect(await lock!.acquire('digest:key', 1000)).toBeNull();
    expect(store.releaseDigestLock).not.toHaveBeenCalled();
  });

  it('runs a digest pass through the DB lock and skips when it is held', async () => {
    const notifications = {
      createNotification: jest.fn(),
      listNotifications: jest.fn().mockResolvedValue([]),
      countUnreadNotifications: jest.fn().mockResolvedValue(0),
      markNotificationRead: jest.fn(),
      markAllNotificationsRead: jest.fn(),
      deleteNotification: jest.fn(),
    } as unknown as NotificationDataSource;
    const store = {
      acquireDigestLock: jest.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false),
      releaseDigestLock: jest.fn().mockResolvedValue(true),
    };
    const lock = createDatabaseDigestLock({
      store,
      now: () => NOW,
      generateToken: () => 'owner-token',
    });
    const delivery = createDigestDelivery({
      notifications,
      getPreferences: jest.fn(),
      markDigestSent: jest.fn(),
      listCandidates: jest.fn().mockResolvedValue([]),
      lock,
      now: () => NOW,
    });

    const first = await delivery.runDueDigests();
    expect(first.locked).toBe(false);
    expect(store.acquireDigestLock).toHaveBeenCalledWith({
      key: 'notifications:digest:lock',
      owner: 'owner-token',
      ttlMs: 300_000,
      now: NOW,
    });
    expect(store.releaseDigestLock).toHaveBeenCalledWith({
      key: 'notifications:digest:lock',
      owner: 'owner-token',
    });

    const second = await delivery.runDueDigests();
    expect(second.locked).toBe(true);
    expect(store.releaseDigestLock).toHaveBeenCalledTimes(1);
  });
});
