import type { CacheStorage } from '~/utils/offlineCache';
import {
  DEFAULT_CACHE_TTL_MS,
  OFFLINE_CACHE_PREFIX,
  createMemoryCacheStorage,
  createOfflineCache,
} from '~/utils/offlineCache';

const setup = () => {
  const storage = createMemoryCacheStorage();
  let clock = 1_000;
  const now = () => clock;
  const cache = createOfflineCache({ storage, now });
  return {
    storage,
    cache,
    advance: (ms: number) => {
      clock += ms;
    },
    setClock: (value: number) => {
      clock = value;
    },
  };
};

describe('offlineCache', () => {
  it('writes and reads a fresh entry with TTL metadata', () => {
    const { cache, advance } = setup();
    const written = cache.write('notes', { items: ['a'] });

    expect(written.updatedAt).toBe(1_000);
    advance(30_000);
    const read = cache.read<{ items: string[] }>('notes');

    expect(read?.data).toEqual({ items: ['a'] });
    expect(read?.stale).toBe(false);
    expect(read?.ageMs).toBe(30_000);
  });

  it('flags entries older than the TTL as stale but still returns them', () => {
    const { cache, advance } = setup();
    cache.write('tasks', [{ id: 1 }]);
    advance(DEFAULT_CACHE_TTL_MS + 1);

    const read = cache.read('tasks');
    expect(read?.stale).toBe(true);
    expect(read?.data).toEqual([{ id: 1 }]);
  });

  it('supports a per-key TTL', () => {
    const { cache, advance } = setup();
    cache.write('today', { greeting: 'hi' });
    advance(2_000);

    expect(cache.read('today', 1_000)?.stale).toBe(true);
    expect(cache.read('today', 5_000)?.stale).toBe(false);
  });

  it('returns null for missing, corrupt or non-entry records', () => {
    const { storage, cache } = setup();
    expect(cache.read('missing')).toBeNull();

    storage.setItem(`${OFFLINE_CACHE_PREFIX}broken`, '{not json');
    storage.setItem(`${OFFLINE_CACHE_PREFIX}wrong`, JSON.stringify({ data: 1 }));
    storage.setItem(`${OFFLINE_CACHE_PREFIX}array`, JSON.stringify([1, 2]));

    expect(cache.read('broken')).toBeNull();
    expect(cache.read('wrong')).toBeNull();
    expect(cache.read('array')).toBeNull();
  });

  it('lists and removes only its own prefixed keys and clears everything', () => {
    const { storage, cache } = setup();
    storage.setItem('unrelated', 'keep');
    cache.write('notes', 1);
    cache.write('study', 2);

    expect(cache.keys().sort()).toEqual(['notes', 'study']);
    cache.remove('notes');
    expect(cache.keys()).toEqual(['study']);

    cache.clear();
    expect(cache.keys()).toEqual([]);
    expect(storage.getItem('unrelated')).toBe('keep');
  });

  it('swallows storage write failures and keeps reading what is there', () => {
    const failing: CacheStorage = {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: () => undefined,
      keys: () => [],
    };
    const cache = createOfflineCache({ storage: failing });

    expect(cache.write('notes', { a: 1 })).toEqual({
      data: { a: 1 },
      updatedAt: expect.any(Number),
    });
    expect(cache.read('notes')).toBeNull();
  });

  it('swr returns fresh cached data without calling the fetcher', async () => {
    const { cache } = setup();
    cache.write('notes', { cached: true });
    const fetcher = jest.fn(async () => ({ cached: false }));

    const result = await cache.swr('notes', fetcher);

    expect(result).toEqual({ cached: true });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('swr returns stale data immediately and revalidates in the background', async () => {
    const { cache, advance } = setup();
    cache.write('notes', { version: 1 });
    advance(DEFAULT_CACHE_TTL_MS + 10);
    const onUpdate = jest.fn();
    const fetcher = jest.fn(async () => ({ version: 2 }));

    const result = await cache.swr('notes', fetcher, { onUpdate });

    expect(result).toEqual({ version: 1 });
    expect(fetcher).toHaveBeenCalledTimes(1);

    await cache.whenIdle();

    expect(onUpdate).toHaveBeenCalledWith({ version: 2 });
    expect(cache.read('notes')?.data).toEqual({ version: 2 });
  });

  it('swr keeps stale data and stays quiet when background revalidation fails', async () => {
    const { cache, advance } = setup();
    cache.write('study', { version: 1 });
    advance(DEFAULT_CACHE_TTL_MS + 10);
    const fetcher = jest.fn(async () => {
      throw new Error('offline');
    });

    const result = await cache.swr('study', fetcher);
    expect(result).toEqual({ version: 1 });

    await expect(cache.whenIdle()).resolves.toBeUndefined();
    expect(cache.read('study')?.data).toEqual({ version: 1 });
  });

  it('swr fetches and caches when nothing is stored and online', async () => {
    const { cache } = setup();
    const fetcher = jest.fn(async () => ({ fresh: true }));

    const result = await cache.swr('tasks', fetcher, { online: () => true });

    expect(result).toEqual({ fresh: true });
    expect(cache.read('tasks')?.data).toEqual({ fresh: true });
  });

  it('swr returns stale data without fetching when offline', async () => {
    const { cache, advance } = setup();
    cache.write('today', { cached: true });
    advance(DEFAULT_CACHE_TTL_MS + 10);
    const fetcher = jest.fn(async () => ({ cached: false }));

    const result = await cache.swr('today', fetcher, { online: () => false });

    expect(result).toEqual({ cached: true });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('swr returns null without fetching when offline and nothing is cached', async () => {
    const { cache } = setup();
    const fetcher = jest.fn(async () => ({ fresh: true }));

    const result = await cache.swr('today', fetcher, { online: () => false });

    expect(result).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
  });
});
