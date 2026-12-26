import { OFFLINE_CACHE_PREFIX } from '~/utils/offlineCache';
import { OFFLINE_DB_NAME } from '~/utils/offline/db';

export interface ClearOfflineDataResult {
  /** Total localStorage keys + CacheStorage caches + IndexedDB databases removed. */
  cleared: number;
  localStorageKeys: string[];
  cacheNames: string[];
  indexedDbNames: string[];
}

const isOfflineStorageKey = (key: string): boolean =>
  key.startsWith('baanzon.offline.') ||
  key.startsWith(OFFLINE_CACHE_PREFIX) ||
  key.toLowerCase().includes('offlinecache');

const clearLocalStorageKeys = (): string[] => {
  const cleared: string[] = [];
  try {
    if (typeof localStorage === 'undefined') {
      return cleared;
    }
    const keys: string[] = [];
    for (let index = 0; index < localStorage.length; index++) {
      const key = localStorage.key(index);
      if (key != null && isOfflineStorageKey(key)) {
        keys.push(key);
      }
    }
    for (const key of keys) {
      localStorage.removeItem(key);
      cleared.push(key);
    }
  } catch {
    // Storage blocked: nothing to clear.
  }
  return cleared;
};

const clearCacheStorage = async (): Promise<string[]> => {
  const cleared: string[] = [];
  const cacheStorage = (globalThis as { caches?: CacheStorage }).caches;
  if (cacheStorage == null || typeof cacheStorage.keys !== 'function') {
    return cleared;
  }
  try {
    const names = await cacheStorage.keys();
    for (const name of names) {
      try {
        if (await cacheStorage.delete(name)) {
          cleared.push(name);
        }
      } catch {
        // Skip a cache the browser refuses to delete.
      }
    }
  } catch {
    // CacheStorage unavailable (insecure context / blocked).
  }
  return cleared;
};

const deleteDatabase = (factory: IDBFactory, name: string): Promise<boolean> =>
  new Promise((resolve) => {
    let settled = false;
    const done = (value: boolean) => {
      if (!settled) {
        settled = true;
        resolve(value);
      }
    };
    try {
      const request = factory.deleteDatabase(name);
      request.onsuccess = () => done(true);
      request.onerror = () => done(false);
      request.onblocked = () => done(false);
    } catch {
      done(false);
    }
  });

const clearIndexedDb = async (): Promise<string[]> => {
  const cleared: string[] = [];
  const factory = (globalThis as { indexedDB?: IDBFactory }).indexedDB;
  if (factory == null || typeof factory.deleteDatabase !== 'function') {
    return cleared;
  }
  const names = new Set<string>([OFFLINE_DB_NAME]);
  const factoryWithDatabases = factory as IDBFactory & {
    databases?: () => Promise<Array<{ name?: string }>>;
  };
  if (typeof factoryWithDatabases.databases === 'function') {
    try {
      const databases = await factoryWithDatabases.databases();
      for (const database of databases ?? []) {
        if (typeof database?.name === 'string' && /offline/i.test(database.name)) {
          names.add(database.name);
        }
      }
    } catch {
      // databases() unsupported (older Firefox/Safari); known DB name still cleared.
    }
  }
  for (const name of names) {
    try {
      if (await deleteDatabase(factory, name)) {
        cleared.push(name);
      }
    } catch {
      // Delete blocked by an open connection or blocked storage.
    }
  }
  return cleared;
};

/**
 * Clears all offline data on this device: offline localStorage keys, every
 * CacheStorage cache (Workbox precache/runtime included), and offline
 * IndexedDB databases. Best-effort; never throws when a storage API is blocked.
 */
export async function clearOfflineData(): Promise<ClearOfflineDataResult> {
  const localStorageKeys = clearLocalStorageKeys();
  const cacheNames = await clearCacheStorage();
  const indexedDbNames = await clearIndexedDb();
  return {
    cleared: localStorageKeys.length + cacheNames.length + indexedDbNames.length,
    localStorageKeys,
    cacheNames,
    indexedDbNames,
  };
}
