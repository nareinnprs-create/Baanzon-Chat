/**
 * TTL + stale-while-revalidate cache for offline-friendly workspace payloads
 * (notes, study, tasks, today). Backed by localStorage with an in-memory
 * fallback when storage is blocked or full.
 *
 * Read policy: expired entries are still returned (flagged `stale`) so offline
 * screens can fall back to last-known data; `swr` revalidates in the background
 * when online and calls `onUpdate` once fresh data lands.
 */

export const OFFLINE_CACHE_PREFIX = 'baanzon.offlineCache.v1:';
export const DEFAULT_CACHE_TTL_MS = 5 * 60 * 1000;
export const OFFLINE_CACHE_KEYS = ['notes', 'study', 'tasks', 'today'] as const;

export type OfflineCacheKey = (typeof OFFLINE_CACHE_KEYS)[number] | (string & {});

export interface CacheStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  keys(): string[];
}

export type CacheEntry<T> = {
  data: T;
  updatedAt: number;
};

export type CacheRead<T> = CacheEntry<T> & {
  stale: boolean;
  ageMs: number;
};

export type SwrOptions<T> = {
  ttlMs?: number;
  online?: () => boolean;
  onUpdate?: (data: T) => void;
};

export type OfflineCacheOptions = {
  storage?: CacheStorage;
  now?: () => number;
  prefix?: string;
};

export interface OfflineCache {
  read<T>(key: OfflineCacheKey, ttlMs?: number): CacheRead<T> | null;
  write<T>(key: OfflineCacheKey, data: T): CacheEntry<T>;
  remove(key: OfflineCacheKey): void;
  clear(): void;
  keys(): OfflineCacheKey[];
  swr<T>(
    key: OfflineCacheKey,
    fetcher: () => Promise<T>,
    options?: SwrOptions<T>,
  ): Promise<T | null>;
  /** Resolves once background revalidations started by `swr` have settled. */
  whenIdle(): Promise<void>;
}

export const createMemoryCacheStorage = (): CacheStorage => {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
    keys: () => Array.from(map.keys()),
  };
};

const resolveDefaultStorage = (): CacheStorage => {
  try {
    if (typeof localStorage !== 'undefined') {
      const ls = localStorage;
      const probe = `${OFFLINE_CACHE_PREFIX}__probe__`;
      ls.setItem(probe, '1');
      ls.removeItem(probe);
      return {
        getItem: (key) => ls.getItem(key),
        setItem: (key, value) => ls.setItem(key, value),
        removeItem: (key) => ls.removeItem(key),
        keys: () => {
          const out: string[] = [];
          for (let i = 0; i < ls.length; i++) {
            const key = ls.key(i);
            if (key != null) out.push(key);
          }
          return out;
        },
      };
    }
  } catch {
    // Storage blocked (private mode / quota) - fall through to memory.
  }
  return createMemoryCacheStorage();
};

const defaultOnline = (): boolean => typeof navigator === 'undefined' || navigator.onLine !== false;

const isRecord = (value: unknown): value is { data: unknown; updatedAt: number } =>
  value != null &&
  typeof value === 'object' &&
  typeof (value as { updatedAt?: unknown }).updatedAt === 'number' &&
  'data' in (value as object);

export const createOfflineCache = (options: OfflineCacheOptions = {}): OfflineCache => {
  const storage = options.storage ?? resolveDefaultStorage();
  const now = options.now ?? Date.now;
  const prefix = options.prefix ?? OFFLINE_CACHE_PREFIX;
  const storageKey = (key: OfflineCacheKey): string => `${prefix}${key}`;
  let pending: Promise<unknown>[] = [];

  const read = <T>(
    key: OfflineCacheKey,
    ttlMs: number = DEFAULT_CACHE_TTL_MS,
  ): CacheRead<T> | null => {
    let raw: string | null;
    try {
      raw = storage.getItem(storageKey(key));
    } catch {
      return null;
    }
    if (raw == null) return null;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!isRecord(parsed)) return null;
      const ageMs = Math.max(0, now() - parsed.updatedAt);
      return {
        data: parsed.data as T,
        updatedAt: parsed.updatedAt,
        ageMs,
        stale: ageMs > ttlMs,
      };
    } catch {
      return null;
    }
  };

  const write = <T>(key: OfflineCacheKey, data: T): CacheEntry<T> => {
    const entry: CacheEntry<T> = { data, updatedAt: now() };
    try {
      storage.setItem(storageKey(key), JSON.stringify(entry));
    } catch {
      // shortcut: cache is best-effort, a full/blocked store drops the write instead of failing the screen.
    }
    return entry;
  };

  const remove = (key: OfflineCacheKey): void => {
    try {
      storage.removeItem(storageKey(key));
    } catch {
      // ignore blocked storage
    }
  };

  const keys = (): OfflineCacheKey[] => {
    let all: string[];
    try {
      all = storage.keys();
    } catch {
      return [];
    }
    return all
      .filter((key) => key.startsWith(prefix))
      .map((key) => key.slice(prefix.length))
      .filter((key) => key.length > 0);
  };

  const clear = (): void => {
    keys().forEach(remove);
  };

  const revalidate = <T>(
    key: OfflineCacheKey,
    fetcher: () => Promise<T>,
    onUpdate?: (data: T) => void,
  ): Promise<T> => {
    const task = fetcher().then((data) => {
      write(key, data);
      onUpdate?.(data);
      return data;
    });
    pending.push(task.catch(() => undefined));
    return task;
  };

  const swr = async <T>(
    key: OfflineCacheKey,
    fetcher: () => Promise<T>,
    swrOptions: SwrOptions<T> = {},
  ): Promise<T | null> => {
    const ttlMs = swrOptions.ttlMs ?? DEFAULT_CACHE_TTL_MS;
    const online = swrOptions.online ?? defaultOnline;
    const cached = read<T>(key, ttlMs);
    if (cached != null && !cached.stale) {
      return cached.data;
    }
    if (!online()) {
      return cached?.data ?? null;
    }
    if (cached != null) {
      // Stale-while-revalidate: hand back stale data now, refresh in the background.
      void revalidate(key, fetcher, swrOptions.onUpdate).catch(() => undefined);
      return cached.data;
    }
    return revalidate(key, fetcher, swrOptions.onUpdate);
  };

  const whenIdle = async (): Promise<void> => {
    while (pending.length > 0) {
      const current = pending;
      pending = [];
      await Promise.all(current);
    }
  };

  return { read, write, remove, clear, keys, swr, whenIdle };
};

let defaultCache: OfflineCache | null = null;

export const getOfflineCache = (): OfflineCache => {
  if (defaultCache == null) {
    defaultCache = createOfflineCache();
  }
  return defaultCache;
};
