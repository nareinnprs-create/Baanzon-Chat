import type { DigestLock } from './delivery';

/** Plain store contract the DB lock implementation needs from data-schemas. */
export interface DigestLockStore {
  acquireDigestLock(params: {
    key: string;
    owner: string;
    ttlMs: number;
    now?: Date;
  }): Promise<boolean>;
  releaseDigestLock(params: { key: string; owner: string }): Promise<boolean>;
}

export interface CreateDatabaseDigestLockOptions {
  store?: DigestLockStore | null;
  now?: () => Date;
  generateToken?: () => string;
}

function defaultToken(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random()
    .toString(36)
    .slice(2)}`;
}

/**
 * Digest lock backed by a shared database record. Returns null when no store
 * is injected (DB unavailable), which leaves the delivery helper's in-process
 * guard as the fallback. `acquire` returns the ownership token or null when
 * another replica holds an unexpired lock.
 */
export function createDatabaseDigestLock(
  options: CreateDatabaseDigestLockOptions = {},
): DigestLock | null {
  const store = options.store;
  if (store == null) {
    return null;
  }
  const now = options.now ?? (() => new Date());
  const generateToken = options.generateToken ?? defaultToken;
  return {
    async acquire(key, ttlMs) {
      const token = generateToken();
      const acquired = await store.acquireDigestLock({ key, owner: token, ttlMs, now: now() });
      return acquired ? token : null;
    },
    async release(key, token) {
      await store.releaseDigestLock({ key, owner: token });
    },
  };
}
