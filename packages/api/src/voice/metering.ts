import type { VoiceConfig, VoiceTier } from './types';
import {
  normalizeTier,
  remainingSeconds,
  scribeCapSeconds,
  ttsCapChars,
  voiceDayKey,
} from './caps';

/**
 * Shared voice metering / session runtime.
 *
 * All voice surfaces (realtime gateway, /stt, /tts, /diya/turn,
 * /voice/live/turn) read and write through this module so there is one
 * counter key space, one quota calculation and one enforcer call path.
 * Redis (when configured) is the atomic hot path: `voice:used:*` counters,
 * `voice:lease:*` session leases, `voice:session:user:*` one-session-per-user
 * registry and `voice:conn:*` per-IP connect limiter. Without Redis every
 * primitive falls back to bounded in-process state so tests and single-pod
 * deployments keep working.
 */

export type VoiceUsageKind = 'voice' | 'stt' | 'tts';

export interface VoiceRedisLike {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ...args: Array<string | number>): Promise<unknown>;
  del(key: string): Promise<unknown>;
  incrby(key: string, by: number): Promise<number>;
  expire(key: string, seconds: number): Promise<unknown>;
  pexpire?(key: string, ms: number): Promise<unknown>;
  eval?(script: string, numkeys: number, ...args: Array<string | number>): Promise<unknown>;
  publish?(channel: string, message: string): Promise<unknown>;
  subscribe?(channel: string): Promise<unknown>;
  unsubscribe?(channel: string): Promise<unknown>;
  duplicate?(): VoiceRedisLike;
  on?(event: string, listener: (...args: never[]) => void): unknown;
  off?(event: string, listener: (...args: never[]) => void): unknown;
  removeListener?(event: string, listener: (...args: never[]) => void): unknown;
  disconnect?(): void;
  status?: string;
}

export interface VoiceMongoCounters {
  getCounter(key: string): Promise<number>;
  incCounter(
    key: string,
    meta: { userId: string; date: string; kind: VoiceUsageKind },
    delta: number,
  ): Promise<unknown>;
}

export interface VoiceEnforcerLike {
  check(params: {
    userId: string;
    plan: string;
    resource: string;
    window: string;
    config?: unknown;
    fallbackLimit: number;
    fallbackUsed: number;
  }): Promise<{ allowed: boolean; remaining: number }>;
  record(params: {
    userId: string;
    resource: string;
    value: number;
    unit: string;
    metadata?: Record<string, unknown>;
  }): Promise<void> | void;
}

export interface VoiceUsageStore {
  kind: VoiceUsageKind;
  key(kind: VoiceUsageKind, userId: string): string;
  day(): string;
  getUsed(kind: VoiceUsageKind, userId: string): Promise<number>;
  addUsed(kind: VoiceUsageKind, userId: string, seconds: number): Promise<void>;
}

export interface VoiceLease {
  renew(): Promise<boolean>;
  release(): Promise<void>;
}

export interface VoiceSessionRegistry {
  claim(userId: string, sessionId: string, onEvict: () => void): Promise<void>;
  release(userId: string, sessionId: string): Promise<void>;
}

export interface VoiceConnectLimiter {
  hit(ip: string, limit: number, windowMs?: number): Promise<boolean>;
}

export interface VoiceRuntime {
  usage: VoiceUsageStore;
  redis: VoiceRedisLike | null;
  createLease(opts: {
    userId: string;
    sessionId: string;
    ttlMs: number;
    onLost: () => void;
  }): VoiceLease;
  sessionRegistry: VoiceSessionRegistry;
  connectLimiter: VoiceConnectLimiter;
  close(): void;
}

const USED_TTL_SECONDS = 2 * 24 * 60 * 60;
const EVICT_CHANNEL = 'voice:evict';
const MAX_FALLBACK_MAP = 10_000;

export const VOICE_KEY = {
  /** Redis atomic usage key. */
  used: (kind: VoiceUsageKind, userId: string, day: string) =>
    `voice:used:${kind}:${userId}:${day}`,
  /** Durable Mongo usage_counters key (legacy shape read by /usage). */
  mongoUsed: (kind: VoiceUsageKind, userId: string, day: string) => `${kind}:${userId}:${day}`,
  lease: (sessionId: string) => `voice:lease:${sessionId}`,
  userSession: (userId: string) => `voice:session:user:${userId}`,
  conn: (ip: string, bucket: number) => `voice:conn:${ip}:${bucket}`,
};

/** Small bounded map: prunes expired entries and evicts the oldest when full. */
export class BoundedMap<V> {
  private readonly map = new Map<string, { value: V; expiresAt: number }>();

  constructor(private readonly max = MAX_FALLBACK_MAP) {}

  get(key: string): V | undefined {
    const entry = this.map.get(key);
    if (!entry) {
      return undefined;
    }
    if (entry.expiresAt <= Date.now()) {
      this.map.delete(key);
      return undefined;
    }
    return entry.value;
  }

  set(key: string, value: V, ttlMs: number): void {
    if (this.map.size >= this.max && !this.map.has(key)) {
      const oldest = this.map.keys().next().value;
      if (oldest != null) {
        this.map.delete(oldest);
      }
    }
    this.map.set(key, { value, expiresAt: Date.now() + ttlMs });
  }

  delete(key: string): void {
    this.map.delete(key);
  }

  get size(): number {
    return this.map.size;
  }
}

const INIT_INCR_SCRIPT = `
local cur = redis.call('get', KEYS[1])
if not cur then
  redis.call('set', KEYS[1], ARGV[2])
end
local v = redis.call('incrby', KEYS[1], ARGV[1])
redis.call('expire', KEYS[1], ARGV[3])
return v
`;

const RENEW_SCRIPT = `
local cur = redis.call('get', KEYS[1])
if not cur then
  redis.call('set', KEYS[1], ARGV[1], 'PX', ARGV[2])
  return 1
end
if cur == ARGV[1] then
  redis.call('pexpire', KEYS[1], ARGV[2])
  return 1
end
return 0
`;

const RELEASE_SCRIPT = `
if redis.call('get', KEYS[1]) == ARGV[1] then
  return redis.call('del', KEYS[1])
end
return 0
`;

export function createVoiceUsageStore(opts: {
  redis?: VoiceRedisLike | null;
  mongo?: VoiceMongoCounters | null;
  enforcer?: VoiceEnforcerLike | null;
  now?: () => number;
}): VoiceUsageStore {
  const redis = opts.redis ?? null;
  const mongo = opts.mongo ?? null;
  const enforcer = opts.enforcer ?? null;
  const now = opts.now ?? Date.now;

  const day = () => voiceDayKey(new Date(now()));
  const key = (kind: VoiceUsageKind, userId: string) => VOICE_KEY.used(kind, userId, day());
  const mongoKey = (kind: VoiceUsageKind, userId: string) =>
    VOICE_KEY.mongoUsed(kind, userId, day());

  async function readRedis(k: string): Promise<number | null> {
    if (!redis) {
      return null;
    }
    try {
      const raw = await redis.get(k);
      if (raw == null) {
        return null;
      }
      const value = Number(raw);
      return Number.isFinite(value) ? value : null;
    } catch {
      return null;
    }
  }

  async function readMongo(k: string): Promise<number> {
    if (!mongo) {
      return 0;
    }
    try {
      return (await mongo.getCounter(k)) || 0;
    } catch {
      return 0;
    }
  }

  async function getUsed(kind: VoiceUsageKind, userId: string): Promise<number> {
    const [cached, stored] = await Promise.all([
      readRedis(key(kind, userId)),
      readMongo(mongoKey(kind, userId)),
    ]);
    return Math.max(cached ?? 0, stored);
  }

  async function addUsed(kind: VoiceUsageKind, userId: string, seconds: number): Promise<void> {
    const rounded = Math.round(seconds);
    if (!Number.isFinite(rounded) || rounded <= 0) {
      return;
    }
    const k = key(kind, userId);
    const mk = mongoKey(kind, userId);
    const today = day();
    if (mongo) {
      try {
        await mongo.incCounter(mk, { userId, date: today, kind }, rounded);
      } catch {
        /* mirror failure must not lose the Redis charge */
      }
    }
    if (enforcer && kind === 'voice') {
      try {
        await enforcer.record({
          userId,
          resource: 'voice',
          value: rounded,
          unit: 'seconds',
          metadata: { kind },
        });
      } catch {
        /* enforcer failures never block voice */
      }
    }
    if (!redis) {
      return;
    }
    try {
      const base = await readMongo(mk);
      const prior = await readRedis(k);
      if (redis.eval) {
        const initBase = Math.max(0, base - rounded);
        await redis.eval(
          INIT_INCR_SCRIPT,
          1,
          k,
          String(rounded),
          String(prior == null ? initBase : Math.max(prior, initBase)),
          String(USED_TTL_SECONDS),
        );
      } else {
        const current = prior ?? Math.max(0, base - rounded);
        await redis.set(k, String(current + rounded), 'EX', USED_TTL_SECONDS);
      }
    } catch {
      /* Redis outage falls back to the Mongo mirror */
    }
  }

  return { kind: 'voice', key, day, getUsed, addUsed };
}

export async function voiceQuotaRemaining(opts: {
  usage: VoiceUsageStore;
  userId: string;
  tier: VoiceTier;
  config: Pick<VoiceConfig, 'tierMinutes'>;
  enforcer?: VoiceEnforcerLike | null;
  billingConfig?: unknown;
}): Promise<number> {
  const { usage, userId, tier, config, enforcer } = opts;
  const used = await usage.getUsed('voice', userId);
  const fallbackLimit = Math.round(
    (config.tierMinutes?.[tier] ?? remainingSeconds(tier, 0, config.tierMinutes) / 60) * 60,
  );
  if (enforcer) {
    try {
      const usageResult = await enforcer.check({
        userId,
        plan: tier,
        resource: 'voice',
        window: 'day',
        config: opts.billingConfig,
        fallbackLimit,
        fallbackUsed: used,
      });
      return usageResult.allowed ? usageResult.remaining : 0;
    } catch {
      /* fall through to the plain counter check */
    }
  }
  return remainingSeconds(tier, used, config.tierMinutes);
}

export async function scribeQuotaRemaining(opts: {
  usage: VoiceUsageStore;
  userId: string;
  tier: VoiceTier;
  config: Pick<VoiceConfig, 'tierMinutes' | 'scribeTierMultiple'>;
}): Promise<number> {
  const used = await opts.usage.getUsed('stt', opts.userId);
  return Math.max(
    0,
    scribeCapSeconds(opts.tier, opts.config.tierMinutes, opts.config.scribeTierMultiple) - used,
  );
}

export async function ttsQuotaRemaining(opts: {
  usage: VoiceUsageStore;
  userId: string;
  tier: VoiceTier;
}): Promise<number> {
  const used = await opts.usage.getUsed('tts', opts.userId);
  return Math.max(0, ttsCapChars(opts.tier) - used);
}

export function createVoiceRuntime(opts: {
  redis?: VoiceRedisLike | null;
  mongo?: VoiceMongoCounters | null;
  enforcer?: VoiceEnforcerLike | null;
  now?: () => number;
  maxFallbackEntries?: number;
  instanceId?: string;
}): VoiceRuntime {
  const redis = opts.redis ?? null;
  const now = opts.now ?? Date.now;
  const instanceId = opts.instanceId ?? `voice-${Math.random().toString(36).slice(2)}`;
  const maxEntries = opts.maxFallbackEntries ?? MAX_FALLBACK_MAP;
  const usage = createVoiceUsageStore({
    redis,
    mongo: opts.mongo,
    enforcer: opts.enforcer,
    now,
  });

  // Fallback session/lease state (also mirrors local ownership when Redis is on).
  const localLeases = new BoundedMap<{ userId: string; expiresAt: number }>(maxEntries);
  const localSessions = new BoundedMap<{ sessionId: string; onEvict: () => void }>(maxEntries);
  const localConn = new BoundedMap<number[]>(maxEntries);

  let subscriber: VoiceRedisLike | null = null;
  let closed = false;

  const onPubSubMessage = (channel: string, message: string) => {
    if (closed || channel !== EVICT_CHANNEL) {
      return;
    }
    let parsed: { userId?: string; sessionId?: string; origin?: string };
    try {
      parsed = JSON.parse(message);
    } catch {
      return;
    }
    if (!parsed?.userId || !parsed.sessionId || parsed.origin === instanceId) {
      return;
    }
    const local = localSessions.get(parsed.userId);
    if (local && local.sessionId !== parsed.sessionId) {
      local.onEvict();
    }
  };

  if (redis?.subscribe && redis.on) {
    try {
      const sub = redis.duplicate ? redis.duplicate() : redis;
      subscriber = sub;
      const listener = (...args: unknown[]) => {
        if (args.length >= 2) {
          onPubSubMessage(String(args[0]), String(args[1]));
        }
      };
      sub.on?.('message', listener as never);
      void Promise.resolve(sub.subscribe?.(EVICT_CHANNEL)).catch(() => undefined);
    } catch {
      subscriber = null;
    }
  }

  function createLease(leaseOpts: {
    userId: string;
    sessionId: string;
    ttlMs: number;
    onLost: () => void;
  }): VoiceLease {
    const key = VOICE_KEY.lease(leaseOpts.sessionId);
    const ttlMs = Math.max(1000, leaseOpts.ttlMs);
    let held = true;
    let lostNotified = false;

    const notifyLost = () => {
      if (!lostNotified && held) {
        lostNotified = true;
        held = false;
        leaseOpts.onLost();
      }
    };

    return {
      async renew() {
        if (!held) {
          return false;
        }
        if (redis) {
          try {
            let result: unknown;
            if (redis.eval) {
              result = await redis.eval(RENEW_SCRIPT, 1, key, leaseOpts.userId, String(ttlMs));
            } else {
              const current = await redis.get(key);
              if (current === null || current === leaseOpts.userId) {
                await redis.set(key, leaseOpts.userId, 'PX', ttlMs);
                result = 1;
              } else {
                result = 0;
              }
            }
            if (Number(result) !== 1) {
              notifyLost();
              return false;
            }
            localLeases.set(key, { userId: leaseOpts.userId, expiresAt: now() + ttlMs }, ttlMs);
            return true;
          } catch {
            // Redis unavailable: keep the in-process lease alive.
          }
        }
        const local = localLeases.get(key);
        if (local && local.userId !== leaseOpts.userId) {
          notifyLost();
          return false;
        }
        localLeases.set(key, { userId: leaseOpts.userId, expiresAt: now() + ttlMs }, ttlMs);
        return true;
      },
      async release() {
        held = false;
        localLeases.delete(key);
        if (!redis) {
          return;
        }
        try {
          if (redis.eval) {
            await redis.eval(RELEASE_SCRIPT, 1, key, leaseOpts.userId);
          } else if ((await redis.get(key)) === leaseOpts.userId) {
            await redis.del(key);
          }
        } catch {
          /* lease expires on its own */
        }
      },
    };
  }

  const sessionRegistry: VoiceSessionRegistry = {
    async claim(userId, sessionId, onEvict) {
      localSessions.set(userId, { sessionId, onEvict }, Math.max(60_000, 24 * 60 * 60 * 1000));
      if (!redis) {
        return;
      }
      try {
        await redis.set(
          VOICE_KEY.userSession(userId),
          sessionId,
          'PX',
          Math.max(60_000, 24 * 60 * 60 * 1000),
        );
        await redis.publish?.(
          EVICT_CHANNEL,
          JSON.stringify({ userId, sessionId, origin: instanceId }),
        );
      } catch {
        /* local replacement still applies */
      }
    },
    async release(userId, sessionId) {
      const local = localSessions.get(userId);
      if (local?.sessionId === sessionId) {
        localSessions.delete(userId);
      }
      if (!redis) {
        return;
      }
      try {
        if (redis.eval) {
          await redis.eval(RELEASE_SCRIPT, 1, VOICE_KEY.userSession(userId), sessionId);
        } else if ((await redis.get(VOICE_KEY.userSession(userId))) === sessionId) {
          await redis.del(VOICE_KEY.userSession(userId));
        }
      } catch {
        /* key expires on its own */
      }
    },
  };

  const connectLimiter: VoiceConnectLimiter = {
    async hit(ip, limit, windowMs = 60_000) {
      const bucket = Math.floor(now() / windowMs);
      const key = VOICE_KEY.conn(ip, bucket);
      if (redis) {
        try {
          const count = Number(await redis.incrby(key, 1));
          if (count === 1) {
            await redis.expire(key, Math.ceil(windowMs / 1000) + 60);
          }
          return count > limit;
        } catch {
          /* fall through to bounded local limiter */
        }
      }
      const windowStart = bucket * windowMs;
      const hits = (localConn.get(ip) ?? []).filter((t) => t >= windowStart);
      hits.push(now());
      localConn.set(ip, hits, windowMs * 2);
      return hits.length > limit;
    },
  };

  return {
    usage,
    redis,
    createLease,
    sessionRegistry,
    connectLimiter,
    close() {
      closed = true;
      if (subscriber && subscriber !== redis) {
        try {
          subscriber.unsubscribe?.(EVICT_CHANNEL);
          subscriber.disconnect?.();
        } catch {
          /* already closed */
        }
      }
    },
  };
}

export function normalizeVoiceTier(tier?: string | null): VoiceTier {
  return normalizeTier(tier);
}

/** Rough spoken duration (seconds) of a text-only turn: ~15 chars/second. */
export function estimateTextTurnSeconds(...parts: string[]): number {
  const chars = parts.reduce((sum, part) => sum + String(part || '').length, 0);
  return Math.min(120, Math.max(1, Math.ceil(chars / 15)));
}

/** Charge a text-only voice turn (/diya/turn, /voice/live/turn) to voice seconds. */
export async function chargeTextTurn(opts: {
  usage: VoiceUsageStore;
  userId: string;
  parts: string[];
}): Promise<number> {
  const seconds = estimateTextTurnSeconds(...opts.parts);
  await opts.usage.addUsed('voice', opts.userId, seconds);
  return seconds;
}
