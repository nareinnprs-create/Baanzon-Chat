import { clearOfflineData } from '~/components/Offline/offlineCache';
import { OFFLINE_DB_NAME } from '~/utils/offline/db';

type FakeIndexedDb = {
  databases: jest.Mock;
  deleteDatabase: jest.Mock;
};

const installFakeCaches = (names: string[]) => {
  const store = new Set(names);
  const cacheStorage = {
    keys: jest.fn(async () => Array.from(store)),
    delete: jest.fn(async (name: string) => store.delete(name)),
  };
  Object.defineProperty(globalThis, 'caches', {
    configurable: true,
    value: cacheStorage,
  });
  return cacheStorage;
};

const installFakeIndexedDb = (names: string[]): FakeIndexedDb => {
  const existing = new Set(names);
  const factory = {
    databases: jest.fn(async () => Array.from(existing, (name) => ({ name }))),
    deleteDatabase: jest.fn((name: string) => {
      const request: {
        onsuccess?: () => void;
        onerror?: () => void;
        onblocked?: () => void;
      } = {};
      queueMicrotask(() => {
        if (existing.delete(name)) {
          request.onsuccess?.();
        } else {
          request.onerror?.();
        }
      });
      return request;
    }),
  };
  Object.defineProperty(globalThis, 'indexedDB', {
    configurable: true,
    value: factory,
  });
  return factory;
};

describe('clearOfflineData', () => {
  const originalCaches = Object.getOwnPropertyDescriptor(globalThis, 'caches');
  const originalIndexedDb = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');

  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
    if (originalCaches) {
      Object.defineProperty(globalThis, 'caches', originalCaches);
    } else {
      delete (globalThis as { caches?: unknown }).caches;
    }
    if (originalIndexedDb) {
      Object.defineProperty(globalThis, 'indexedDB', originalIndexedDb);
    } else {
      delete (globalThis as { indexedDB?: unknown }).indexedDB;
    }
  });

  it('clears offline localStorage keys and leaves unrelated keys alone', async () => {
    localStorage.setItem('baanzon.offlineCache.v1:notes', '{}');
    localStorage.setItem('baanzon.offline.notes', '{}');
    localStorage.setItem('baanzon.offlineActions.v1', '[]');
    localStorage.setItem('some.offlineCache.legacy', '1');
    localStorage.setItem('baanzon.lowDataMode', '1');
    localStorage.setItem('unrelated.key', 'keep');

    const result = await clearOfflineData();

    expect(result.localStorageKeys.sort()).toEqual([
      'baanzon.offline.notes',
      'baanzon.offlineCache.v1:notes',
      'some.offlineCache.legacy',
    ]);
    expect(result.cleared).toBe(3);
    expect(localStorage.getItem('unrelated.key')).toBe('keep');
    expect(localStorage.getItem('baanzon.lowDataMode')).toBe('1');
    // Feature action queue key does not use the offline./offlineCache prefixes; preserved.
    expect(localStorage.getItem('baanzon.offlineActions.v1')).toBe('[]');
  });

  it('deletes CacheStorage caches and offline IndexedDB databases when present', async () => {
    localStorage.setItem('baanzon.offlineCache.v1:tasks', '{}');
    const cacheStorage = installFakeCaches(['workbox-precache-v2', 'locale-chunks']);
    const factory = installFakeIndexedDb([OFFLINE_DB_NAME, 'baanzon-offline-queue', 'other-db']);

    const result = await clearOfflineData();

    expect(cacheStorage.keys).toHaveBeenCalledTimes(1);
    expect(result.cacheNames.sort()).toEqual(['locale-chunks', 'workbox-precache-v2']);
    expect(result.indexedDbNames.sort()).toEqual(['baanzon-offline', 'baanzon-offline-queue']);
    expect(factory.deleteDatabase).not.toHaveBeenCalledWith('other-db');
    expect(result.cleared).toBe(5);
  });

  it('falls back to deleting the known offline database when databases() is unsupported', async () => {
    const factory = {
      deleteDatabase: jest.fn((_name: string) => {
        const request: { onsuccess?: () => void } = {};
        queueMicrotask(() => request.onsuccess?.());
        return request;
      }),
    };
    Object.defineProperty(globalThis, 'indexedDB', {
      configurable: true,
      value: factory,
    });

    const result = await clearOfflineData();

    expect(factory.deleteDatabase).toHaveBeenCalledWith(OFFLINE_DB_NAME);
    expect(result.indexedDbNames).toEqual([OFFLINE_DB_NAME]);
  });

  it('never throws when storage APIs are missing or reject', async () => {
    Object.defineProperty(globalThis, 'caches', {
      configurable: true,
      value: {
        keys: jest.fn(async () => {
          throw new Error('blocked');
        }),
        delete: jest.fn(),
      },
    });
    Object.defineProperty(globalThis, 'indexedDB', {
      configurable: true,
      value: {
        databases: jest.fn(async () => {
          throw new Error('blocked');
        }),
        deleteDatabase: jest.fn(() => {
          throw new Error('blocked');
        }),
      },
    });

    await expect(clearOfflineData()).resolves.toMatchObject({
      cleared: 0,
      localStorageKeys: [],
      cacheNames: [],
      indexedDbNames: [],
    });
  });
});
