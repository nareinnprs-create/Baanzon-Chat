import jwt from 'jsonwebtoken';
import type { FluxEvent, FluxStt } from './providers/sttFlux';
import type { VoiceSocket } from './session';
import {
  VOICE_KEY,
  createVoiceRuntime,
  createVoiceUsageStore,
  voiceQuotaRemaining,
  scribeQuotaRemaining,
  ttsQuotaRemaining,
  estimateTextTurnSeconds,
  BoundedMap,
  type VoiceRedisLike,
} from './metering';
import {
  ORB_CONTEXT_TTL_SECONDS,
  mintOrbContextToken,
  sessionTokenTtlSeconds,
  signVoiceSessionToken,
  signVoiceContextToken,
  verifyVoiceToken,
  verifyVoiceContextToken,
} from './tokens';
import { createVoiceGateway, createOrderedTtsQueue, type VoiceGatewayDeps } from './session';
import { createVoiceCostLedger, estimateVoiceTurnCost } from './costLedger';
import { DEFAULT_VOICE_CONFIG, buildVoiceConfig } from './config';
import { createVoiceLogger, createVoiceMetrics } from './metrics';

const SECRET = 'test-secret';

/** In-memory Redis fake covering the commands the voice runtime uses. */
function fakeRedis(): VoiceRedisLike & { store: Map<string, string>; publish: jest.Mock } {
  const store = new Map<string, string>();
  const listeners = new Map<string, Array<(ch: string, msg: string) => void>>();
  const publish = jest.fn(async (channel: string, message: string) => {
    for (const listener of listeners.get(channel) ?? []) {
      listener(channel, message);
    }
    return 1;
  });
  const base: VoiceRedisLike & { store: Map<string, string>; publish: jest.Mock } = {
    store,
    publish,
    get: async (key) => store.get(key) ?? null,
    set: async (key, value) => {
      store.set(key, value);
      return 'OK';
    },
    del: async (key) => (store.delete(key) ? 1 : 0),
    incrby: async (key, by) => {
      const next = (Number(store.get(key)) || 0) + by;
      store.set(key, String(next));
      return next;
    },
    expire: async () => 1,
    eval: async (script, _numkeys, ...args) => {
      const key = String(args[0]);
      if (script.includes("redis.call('incrby'")) {
        const delta = Number(args[1]);
        const init = Number(args[2]);
        const current = store.has(key) ? Number(store.get(key)) : init;
        const next = current + delta;
        store.set(key, String(next));
        return next;
      }
      if (script.includes('pexpire')) {
        const value = String(args[1]);
        if (!store.has(key)) {
          store.set(key, value);
          return 1;
        }
        if (store.get(key) === value) {
          return 1;
        }
        return 0;
      }
      if (script.includes("redis.call('del'")) {
        const value = String(args[1]);
        if (store.get(key) === value) {
          store.delete(key);
          return 1;
        }
        return 0;
      }
      return 0;
    },
    subscribe: async () => 1,
    on: (event, listener) => {
      if (event === 'message') {
        const arr = listeners.get('voice:evict') ?? [];
        arr.push(listener as never);
        listeners.set('voice:evict', arr);
      }
      return base;
    },
    duplicate: () => {
      const sub: VoiceRedisLike = {
        get: base.get,
        set: base.set,
        del: base.del,
        incrby: base.incrby,
        expire: base.expire,
        eval: base.eval,
        publish: base.publish,
        subscribe: base.subscribe,
        on: (event, listener) => {
          if (event === 'message') {
            const arr = listeners.get('voice:evict') ?? [];
            arr.push(listener as never);
            listeners.set('voice:evict', arr);
          }
          return sub;
        },
        disconnect: () => {},
      };
      return sub;
    },
    disconnect: () => {},
  };
  return base;
}

/** Mono 16-bit WAV fixture for TTS playback conversion tests. */
function wav(samples: number[], rate: number): Buffer {
  const data = Buffer.alloc(samples.length * 2);
  samples.forEach((sample, i) => data.writeInt16LE(sample, i * 2));
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

function fakeSocket() {
  const handlers: Record<string, Array<(...args: unknown[]) => void>> = {};
  const sends: Array<string | Buffer> = [];
  let closed = 0;
  let terminated = 0;
  let pings = 0;
  const ws: VoiceSocket = {
    on: ((event: string, cb: (...args: unknown[]) => void) => {
      (handlers[event] ??= []).push(cb);
    }) as VoiceSocket['on'],
    send: (data) => sends.push(data),
    ping: () => {
      pings += 1;
    },
    close: () => {
      closed += 1;
    },
    terminate: () => {
      terminated += 1;
    },
  };
  return {
    ws,
    sends,
    json: () => sends.filter((s) => typeof s === 'string').map((s) => JSON.parse(s as string)),
    closeCount: () => closed,
    terminateCount: () => terminated,
    pingCount: () => pings,
    emitPong: () => {
      for (const cb of handlers.pong ?? []) {
        cb();
      }
    },
    emitMessage: (data: string | Buffer, isBinary = false) => {
      for (const cb of handlers.message ?? []) {
        cb(data as never, isBinary);
      }
    },
    emitClose: () => {
      for (const cb of handlers.close ?? []) {
        cb();
      }
    },
  };
}

function fakeStt() {
  let onEvent: ((e: FluxEvent) => void) | null = null;
  const audio: Buffer[] = [];
  const stt: FluxStt = {
    sendAudio: (chunk) => {
      audio.push(Buffer.from(chunk));
    },
    close: () => {},
    get usable() {
      return true;
    },
  };
  return {
    audio,
    open: (opts: { onEvent: (e: FluxEvent) => void }) => {
      onEvent = opts.onEvent;
      return stt;
    },
    fire: (event: FluxEvent) => onEvent?.(event),
  };
}

function makeDeps(overrides: Partial<VoiceGatewayDeps> = {}) {
  const saveTurns: Array<{ role: string; text: string }> = [];
  const deps: VoiceGatewayDeps = {
    config: { ...DEFAULT_VOICE_CONFIG, eotTimeoutMs: 2500 },
    cf: { accountId: 'acc', token: 'cf-token' },
    llm: { baseUrl: 'https://llm.example/v1', apiKey: 'llm-key' },
    verifyToken: async () => ({ userId: 'user-1', exp: Math.floor(Date.now() / 1000) + 3600 }),
    tierOf: async () => 'free',
    usedSeconds: async () => 0,
    addSeconds: () => {},
    whisper: async () => null,
    store: {
      loadContext: async () => ({
        conversationId: '11111111-1111-4111-8111-111111111111',
        turns: [],
        parentMessageId: null,
      }),
      saveTurn: async (input) => {
        saveTurns.push({ role: input.role, text: input.text });
        return `msg-${saveTurns.length}`;
      },
    },
    createStt: fakeStt().open,
    createTts: (opts) => ({
      speak: () => {
        opts.onAudio(Buffer.from('pcm'));
      },
      flush: () => {},
      close: () => {},
      get usable() {
        return true;
      },
    }),
    chat: async (opts) => {
      opts.onDelta('Hello there. ');
      return 'Hello there.';
    },
    now: () => Date.now(),
    ...overrides,
  };
  return { deps, saveTurns };
}

describe('voice tokens (V-19)', () => {
  it('pins HS256 and requires exp', () => {
    const good = jwt.sign({ id: 'u1' }, SECRET, { algorithm: 'HS256', expiresIn: 60 });
    expect(verifyVoiceToken(good, SECRET)).toMatchObject({ userId: 'u1' });
    const noExp = jwt.sign({ id: 'u1' }, SECRET, { algorithm: 'HS256' });
    expect(verifyVoiceToken(noExp, SECRET)).toBeNull();
    const hs512 = jwt.sign({ id: 'u1' }, SECRET, { algorithm: 'HS512', expiresIn: 60 });
    expect(verifyVoiceToken(hs512, SECRET)).toBeNull();
    const expired = jwt.sign({ id: 'u1' }, SECRET, {
      algorithm: 'HS256',
      expiresIn: -10,
    });
    expect(verifyVoiceToken(expired, SECRET)).toBeNull();
  });

  it('mints and verifies short-lived session and context tokens', () => {
    const session = signVoiceSessionToken({ userId: 'u1', secret: SECRET, ttlSeconds: 90 });
    expect(session.expiresIn).toBe(90);
    expect(verifyVoiceToken(session.token, SECRET)).toMatchObject({ userId: 'u1', scope: 'voice' });
    const scribe = signVoiceContextToken({ userId: 'u1', purpose: 'scribe', secret: SECRET });
    expect(verifyVoiceContextToken(scribe.token, SECRET, 'scribe')).toMatchObject({
      userId: 'u1',
      purpose: 'scribe',
    });
    expect(verifyVoiceContextToken(scribe.token, SECRET, 'orb')).toBeNull();
    expect(verifyVoiceToken(scribe.token, SECRET)).toBeNull();
  });

  it('extends session-token TTL to cover maxSessionMs and shares one orb mint helper', () => {
    expect(sessionTokenTtlSeconds()).toBe(120);
    expect(sessionTokenTtlSeconds(60_000)).toBe(120);
    expect(sessionTokenTtlSeconds(30 * 60 * 1000)).toBe(1800);
    expect(sessionTokenTtlSeconds(120_000)).toBe(120);
    const orb = mintOrbContextToken({ userId: 'u1', secret: SECRET });
    expect(orb).toBeTruthy();
    const verified = verifyVoiceContextToken(orb, SECRET, 'orb');
    expect(verified).toMatchObject({ userId: 'u1', purpose: 'orb' });
    const decoded = jwt.decode(orb as string) as { exp: number; iat: number };
    expect(decoded.exp - decoded.iat).toBe(ORB_CONTEXT_TTL_SECONDS);
    expect(mintOrbContextToken({ userId: 'u1' })).toBeUndefined();
  });
});

describe('voice metering runtime (V-20/V-21/V-22)', () => {
  it('writes atomic redis usage and mirrors to mongo/enforcer', async () => {
    const redis = fakeRedis();
    const mongoStore = new Map<string, number>();
    const enforcer = { check: jest.fn(), record: jest.fn() };
    const usage = createVoiceUsageStore({
      redis,
      mongo: {
        getCounter: async (key) => mongoStore.get(key) ?? 0,
        incCounter: async (key, _meta, delta) => {
          mongoStore.set(key, (mongoStore.get(key) ?? 0) + delta);
        },
      },
      enforcer,
    });
    await usage.addUsed('voice', 'u1', 10);
    await usage.addUsed('voice', 'u1', 5);
    expect(await usage.getUsed('voice', 'u1')).toBe(15);
    expect([...redis.store.keys()].some((k) => k.startsWith('voice:used:voice:u1:'))).toBe(true);
    expect([...mongoStore.keys()].some((k) => k.startsWith('voice:u1:'))).toBe(true);
    expect(enforcer.record).toHaveBeenCalledTimes(2);
  });

  it('computes quotas through shared helpers', async () => {
    const usage = createVoiceUsageStore({
      mongo: {
        getCounter: async (key) => {
          if (key.startsWith('voice:u1:')) return 100;
          if (key.startsWith('stt:u1:')) return 50;
          if (key.startsWith('tts:u1:')) return 200;
          return 0;
        },
        incCounter: async () => {},
      },
    });
    const config = buildVoiceConfig(null);
    expect(await voiceQuotaRemaining({ usage, userId: 'u1', tier: 'free', config })).toBe(500);
    expect(await scribeQuotaRemaining({ usage, userId: 'u1', tier: 'free', config })).toBe(
      3 * 600 - 50,
    );
    expect(await ttsQuotaRemaining({ usage, userId: 'u1', tier: 'free' })).toBe(20000 - 200);
    expect(estimateTextTurnSeconds('hello')).toBe(1);
  });

  it('creates/renews/releases a redis lease and notifies on loss', async () => {
    const redis = fakeRedis();
    const runtime = createVoiceRuntime({ redis, now: () => 1000 });
    const onLost = jest.fn();
    const lease = runtime.createLease({
      userId: 'u1',
      sessionId: 's1',
      ttlMs: 5000,
      onLost,
    });
    await lease.renew();
    expect(redis.store.get(VOICE_KEY.lease('s1'))).toBe('u1');
    // Another session takes over the lease value.
    redis.store.set(VOICE_KEY.lease('s1'), 'u2');
    expect(await lease.renew()).toBe(false);
    expect(onLost).toHaveBeenCalledTimes(1);
    await lease.release();
  });

  it('evicts a user session across replicas via pubsub', async () => {
    const redis = fakeRedis();
    const a = createVoiceRuntime({ redis, instanceId: 'a' });
    const b = createVoiceRuntime({ redis, instanceId: 'b' });
    const onEvict = jest.fn();
    await b.sessionRegistry.claim('u1', 's-old', onEvict);
    await a.sessionRegistry.claim('u1', 's-new', () => {});
    expect(onEvict).toHaveBeenCalledTimes(1);
    expect(redis.store.get(VOICE_KEY.userSession('u1'))).toBe('s-new');
    await a.sessionRegistry.release('u1', 's-new');
    expect(redis.store.has(VOICE_KEY.userSession('u1'))).toBe(false);
    a.close();
    b.close();
  });

  it('limits connections per trusted IP in redis and falls back to bounded map', async () => {
    const redis = fakeRedis();
    const runtime = createVoiceRuntime({ redis, now: () => 60_000 });
    expect(await runtime.connectLimiter.hit('1.2.3.4', 2)).toBe(false);
    expect(await runtime.connectLimiter.hit('1.2.3.4', 2)).toBe(false);
    expect(await runtime.connectLimiter.hit('1.2.3.4', 2)).toBe(true);
    const local = createVoiceRuntime({ redis: null, now: () => 60_000, maxFallbackEntries: 2 });
    expect(await local.connectLimiter.hit('ip-a', 1)).toBe(false);
    expect(await local.connectLimiter.hit('ip-a', 1)).toBe(true);
    const map = new BoundedMap<number>(2);
    map.set('a', 1, 1000);
    map.set('b', 2, 1000);
    map.set('c', 3, 1000);
    expect(map.size).toBe(2);
    expect(map.get('a')).toBeUndefined();
  });
});

describe('voice cost ledger (V-30)', () => {
  it('records per-turn cost and fires anomaly hook at ceiling', async () => {
    const persisted: unknown[] = [];
    const onAnomaly = jest.fn();
    const ledger = createVoiceCostLedger({
      persist: (record) => {
        persisted.push(record);
      },
      spendCeilingUsd: 0.01,
      anomalyThresholdUsd: 0,
      onAnomaly,
    });
    const entry = {
      userId: 'u1',
      sessionId: 's1',
      turnId: 't1',
      conversationId: 'c1',
      sttProvider: 'flux',
      sttSeconds: 4,
      llmTokens: 5000,
      llmProvider: 'opraiz',
      ttsProvider: 'aura',
      ttsChars: 1000,
      ttsSeconds: 2,
      startedAt: 1,
      completedAt: 2,
    };
    expect(estimateVoiceTurnCost(entry)).toBeGreaterThan(0);
    const record = await ledger.record(entry);
    expect(record.estimatedUsd).toBeGreaterThan(0);
    expect(persisted).toHaveLength(1);
    expect(onAnomaly).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'daily-ceiling', ceilingUsd: 0.01 }),
    );
  });
});

describe('voice config levers (V-28)', () => {
  it('merges all yaml levers with defaults', () => {
    const config = buildVoiceConfig({
      sttModel: 'nova',
      ttsModel: 'aura-2',
      llmModel: 'primary',
      llmModelChain: ['primary', 'fallback'],
      maxTokens: 120,
      temperature: 0.2,
      voiceStyle: 'Be brief.',
      voices: [{ id: 'v', label: 'Voice' }],
      tierMinutes: { pro: 5 },
      idleTimeoutMs: 9000,
      maxSessionMs: 60000,
      llmTimeoutMs: 1234,
      sttTimeoutMs: 2345,
      ttsTimeoutMs: 3456,
    });
    expect(config).toMatchObject({
      sttModel: 'nova',
      ttsModel: 'aura-2',
      llmModel: 'primary',
      llmModelChain: ['primary', 'fallback'],
      maxTokens: 120,
      temperature: 0.2,
      voiceStyle: 'Be brief.',
      voices: [{ id: 'v', label: 'Voice' }],
      idleTimeoutMs: 9000,
      maxSessionMs: 60000,
      llmTimeoutMs: 1234,
      sttTimeoutMs: 2345,
      ttsTimeoutMs: 3456,
    });
    expect(config.tierMinutes.pro).toBe(5);
    expect(config.tierMinutes.free).toBe(10);
    expect(config.heartbeatMs).toBeGreaterThan(0);
  });
});

describe('voice session hardening (V-19/V-21/V-23/V-27/V-28/V-30)', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('fails over to the next realtime LLM model and records per-turn cost', async () => {
    jest.useFakeTimers();
    const stt = fakeStt();
    const models: string[] = [];
    const costs: unknown[] = [];
    const { deps } = makeDeps({
      config: {
        ...DEFAULT_VOICE_CONFIG,
        llmModelChain: ['bad-model', 'good-model'],
      },
      createStt: stt.open,
      recordTurnCost: (entry) => {
        costs.push(entry);
      },
      chat: async (opts) => {
        models.push(opts.model);
        if (opts.model === 'bad-model') {
          throw new Error('down');
        }
        opts.onDelta('Recovered reply. ');
        return 'Recovered reply.';
      },
    });
    const gateway = createVoiceGateway(deps);
    const client = fakeSocket();
    await gateway.handleConnection(client.ws, { token: 'jwt' });
    stt.fire({ kind: 'end-of-turn', text: 'hello' });
    await jest.advanceTimersByTimeAsync(10);
    expect(models).toEqual(['bad-model', 'good-model']);
    expect(costs).toHaveLength(1);
    expect(costs[0]).toMatchObject({
      userId: 'user-1',
      model: 'good-model',
      sttProvider: 'flux',
      ttsProvider: 'aura',
    });
    expect((costs[0] as { llmTokens: number }).llmTokens).toBeGreaterThan(0);
    expect((costs[0] as { ttsChars: number }).ttsChars).toBeGreaterThan(0);
  });

  it('times out a hung LLM, returns to listening with a typed error', async () => {
    jest.useFakeTimers();
    const stt = fakeStt();
    const { deps } = makeDeps({
      config: { ...DEFAULT_VOICE_CONFIG, llmTimeoutMs: 1000, llmModelChain: ['m1'] },
      createStt: stt.open,
      chat: () => new Promise(() => {}),
    });
    const gateway = createVoiceGateway(deps);
    const client = fakeSocket();
    await gateway.handleConnection(client.ws, { token: 'jwt' });
    stt.fire({ kind: 'end-of-turn', text: 'hello' });
    await jest.advanceTimersByTimeAsync(1100);
    const msgs = client.json();
    expect(msgs.some((m) => m.type === 'error' && m.code === 'timeout')).toBe(true);
    expect(msgs.filter((m) => m.type === 'state').map((m) => m.state)).toContain('listening');
  });

  it('resumes a session by sessionId without double-persisting turns', async () => {
    jest.useFakeTimers();
    const stt = fakeStt();
    const { deps, saveTurns } = makeDeps({ createStt: stt.open });
    const gateway = createVoiceGateway(deps);
    const first = fakeSocket();
    await gateway.handleConnection(first.ws, { token: 'jwt' });
    const ready = first.json()[0];
    expect(ready).toMatchObject({
      type: 'ready',
      protocol: 'baanzon.voice.v1',
      resumed: false,
    });
    expect(typeof ready.sessionId).toBe('string');
    stt.fire({ kind: 'end-of-turn', text: 'hello' });
    await jest.advanceTimersByTimeAsync(10);
    expect(saveTurns.map((t) => t.role)).toEqual(['user', 'assistant']);
    first.emitClose();
    await jest.advanceTimersByTimeAsync(10);

    const second = fakeSocket();
    await gateway.handleConnection(second.ws, {
      token: 'jwt',
      sessionId: ready.sessionId,
    });
    expect(second.json()[0]).toMatchObject({
      type: 'ready',
      sessionId: ready.sessionId,
      resumed: true,
    });
    expect(saveTurns).toHaveLength(2);
  });

  it('supports voice-change, mode, seq and turnId protocol frames', async () => {
    jest.useFakeTimers();
    const stt = fakeStt();
    const { deps } = makeDeps({ createStt: stt.open });
    const gateway = createVoiceGateway(deps);
    const client = fakeSocket();
    await gateway.handleConnection(client.ws, { token: 'jwt' });
    client.emitMessage(JSON.stringify({ type: 'voice-change', voice: 'luna' }));
    client.emitMessage(JSON.stringify({ type: 'mode', mode: 'hold-to-talk' }));
    stt.fire({ kind: 'end-of-turn', text: 'hi' });
    await jest.advanceTimersByTimeAsync(10);
    const msgs = client.json();
    expect(msgs.some((m) => m.type === 'voice-change' && m.voice.id === 'luna')).toBe(true);
    expect(msgs.some((m) => m.type === 'mode' && m.mode === 'hold-to-talk')).toBe(true);
    const seqs = msgs.map((m) => m.seq);
    expect(seqs.every((s) => typeof s === 'number')).toBe(true);
    expect(seqs).toEqual([...seqs].sort((a, b) => a - b));
    expect(
      msgs.some((m) => m.type === 'assistant-transcript' && m.final === true && m.turnId),
    ).toBe(true);
  });

  it('closes zombie sockets when pong stops', async () => {
    jest.useFakeTimers();
    const { deps } = makeDeps({
      config: { ...DEFAULT_VOICE_CONFIG, pongTimeoutMs: 30000 },
    });
    const gateway = createVoiceGateway(deps);
    const client = fakeSocket();
    await gateway.handleConnection(client.ws, { token: 'jwt' });
    await jest.advanceTimersByTimeAsync(26000);
    expect(client.pingCount()).toBe(1);
    expect(client.terminateCount()).toBe(0);
    await jest.advanceTimersByTimeAsync(26000);
    expect(client.terminateCount()).toBeGreaterThan(0);
    expect(client.json().some((m) => m.type === 'error' && m.code === 'timeout')).toBe(true);
  });

  it('closes on idle timeout, max session duration, token expiry and lease loss', async () => {
    jest.useFakeTimers();
    const make = (overrides: Partial<VoiceGatewayDeps> = {}) =>
      makeDeps({
        config: {
          ...DEFAULT_VOICE_CONFIG,
          heartbeatMs: 1000,
          idleTimeoutMs: 5000,
          maxSessionMs: 60000,
        },
        ...overrides,
      });
    {
      const { deps } = make();
      const gateway = createVoiceGateway(deps);
      const client = fakeSocket();
      await gateway.handleConnection(client.ws, { token: 'jwt' });
      await jest.advanceTimersByTimeAsync(6000);
      expect(client.json().some((m) => m.type === 'error' && m.code === 'timeout')).toBe(true);
      expect(client.closeCount()).toBeGreaterThan(0);
    }
    {
      const { deps } = make({
        config: {
          ...DEFAULT_VOICE_CONFIG,
          heartbeatMs: 1000,
          idleTimeoutMs: 600000,
          maxSessionMs: 3000,
        },
      });
      const gateway = createVoiceGateway(deps);
      const client = fakeSocket();
      await gateway.handleConnection(client.ws, { token: 'jwt' });
      await jest.advanceTimersByTimeAsync(4000);
      expect(client.json().some((m) => m.type === 'error' && m.code === 'session')).toBe(true);
    }
    {
      const { deps } = make({
        verifyToken: async () => ({
          userId: 'user-1',
          exp: Math.floor(Date.now() / 1000) + 2,
        }),
      });
      const gateway = createVoiceGateway(deps);
      const client = fakeSocket();
      await gateway.handleConnection(client.ws, { token: 'jwt' });
      await jest.advanceTimersByTimeAsync(3000);
      expect(client.json().some((m) => m.type === 'error' && m.code === 'expired')).toBe(true);
    }
    {
      const onLost: Array<() => void> = [];
      const { deps } = make({
        createLease: ({ onLost: cb }) => {
          onLost.push(cb);
          return { renew: async () => false, release: async () => {} };
        },
      });
      const gateway = createVoiceGateway(deps);
      const client = fakeSocket();
      await gateway.handleConnection(client.ws, { token: 'jwt' });
      await jest.advanceTimersByTimeAsync(1500);
      expect(client.json().some((m) => m.type === 'error' && m.code === 'evicted')).toBe(true);
    }
  });

  it('bills active time only and not idle heartbeats', async () => {
    jest.useFakeTimers();
    const charged: number[] = [];
    const { deps } = makeDeps({
      config: {
        ...DEFAULT_VOICE_CONFIG,
        heartbeatMs: 1000,
        idleTimeoutMs: 600000,
        maxSessionMs: 600000,
      },
      usage: {
        kind: 'voice' as const,
        key: () => '',
        day: () => '',
        getUsed: async () => 0,
        addUsed: async (_kind, _userId, seconds) => {
          charged.push(seconds);
        },
      },
      addSeconds: () => {
        throw new Error('legacy addSeconds should not be used when usage is wired');
      },
    });
    const gateway = createVoiceGateway(deps);
    const client = fakeSocket();
    await gateway.handleConnection(client.ws, { token: 'jwt' });
    await jest.advanceTimersByTimeAsync(5000);
    expect(charged).toEqual([]);
    client.emitMessage(Buffer.from('pcm'), true);
    await jest.advanceTimersByTimeAsync(2000);
    expect(charged.reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
  });

  it('emits interrupted/audio-clear with turnId on barge-in', async () => {
    jest.useFakeTimers();
    const stt = fakeStt();
    const { deps } = makeDeps({
      createStt: stt.open,
      chat: (opts) =>
        new Promise((resolve) => {
          opts.onDelta('Once. ');
          opts.signal?.addEventListener('abort', () => resolve('Once.'));
        }),
    });
    const gateway = createVoiceGateway(deps);
    const client = fakeSocket();
    await gateway.handleConnection(client.ws, { token: 'jwt' });
    stt.fire({ kind: 'end-of-turn', text: 'story' });
    await jest.advanceTimersByTimeAsync(10);
    client.emitMessage(JSON.stringify({ type: 'barge-in' }));
    await jest.advanceTimersByTimeAsync(10);
    const msgs = client.json();
    const interrupted = msgs.find((m) => m.type === 'interrupted');
    expect(interrupted).toMatchObject({ text: 'Once.' });
    expect(interrupted.turnId).toBeTruthy();
    expect(msgs.some((m) => m.type === 'audio-clear' && m.turnId === interrupted.turnId)).toBe(
      true,
    );
  });

  it('wires V5 metrics/logger across stages and redacts transcript text', async () => {
    jest.useFakeTimers();
    const stt = fakeStt();
    const entries: Array<{ event: string; fields: Record<string, unknown> }> = [];
    const logger = createVoiceLogger((entry) => entries.push(entry));
    const metrics = createVoiceMetrics(() => Date.now());
    const { deps } = makeDeps({
      createStt: stt.open,
      metrics,
      voiceLogger: logger,
    });
    const gateway = createVoiceGateway(deps);
    const client = fakeSocket();
    await gateway.handleConnection(client.ws, { token: 'jwt' });
    expect(gateway.metrics.getActiveSessions()).toBe(1);
    stt.fire({ kind: 'end-of-turn', text: 'secret spoken words' });
    await jest.advanceTimersByTimeAsync(10);
    const assistant = client.json().find((m) => m.type === 'assistant-transcript' && m.final);
    client.emitMessage(JSON.stringify({ type: 'playback-drained', turnId: assistant?.turnId }));
    await jest.advanceTimersByTimeAsync(10);

    const snap = metrics.snapshot();
    expect(snap.counters.some((c) => c.name === 'voice_sessions_total')).toBe(true);
    expect(snap.counters.some((c) => c.name === 'voice_turns_total')).toBe(true);
    const stages = snap.histograms
      .filter((h) => h.name === 'voice_turn_stage_ms')
      .map((h) => h.labels.stage);
    expect(stages).toEqual(expect.arrayContaining(['stt', 'llm', 'tts', 'first-audio', 'drain']));
    expect(entries.some((e) => e.event === 'session_start')).toBe(true);
    expect(entries.some((e) => e.event === 'turn_complete')).toBe(true);
    expect(entries.some((e) => e.event === 'playback_drained')).toBe(true);
    expect(JSON.stringify(entries)).not.toContain('secret spoken words');
    client.emitClose();
    await jest.advanceTimersByTimeAsync(10);
    expect(metrics.getActiveSessions()).toBe(0);
  });

  it('records provider errors, cap denials and barge-ins in metrics', async () => {
    jest.useFakeTimers();
    const metrics = createVoiceMetrics(() => Date.now());
    const stt = fakeStt();
    const { deps } = makeDeps({
      createStt: stt.open,
      metrics,
      chat: async () => {
        throw new Error('down');
      },
    });
    const gateway = createVoiceGateway(deps);
    const client = fakeSocket();
    await gateway.handleConnection(client.ws, { token: 'jwt' });
    stt.fire({ kind: 'end-of-turn', text: 'hello' });
    await jest.advanceTimersByTimeAsync(10);
    expect(
      metrics
        .snapshot()
        .counters.some(
          (c) => c.name === 'voice_provider_errors_total' && c.labels.provider === 'opraiz',
        ),
    ).toBe(true);

    const capped = makeDeps({ usedSeconds: async () => 601, metrics });
    const g2 = createVoiceGateway(capped.deps);
    const c2 = fakeSocket();
    await g2.handleConnection(c2.ws, { token: 'jwt' });
    expect(metrics.snapshot().counters.some((c) => c.name === 'voice_cap_denied_total')).toBe(true);
  });

  it('cancels Aura on barge-in, streams Speak without flush, flushes at end, drops stale audio', async () => {
    jest.useFakeTimers();
    const stt = fakeStt();
    const speakOpts: Array<{ text: string; opts?: { flush?: boolean } }> = [];
    const cancel = jest.fn();
    const flush = jest.fn();
    const audioHolder: { fn: ((pcm: Buffer) => void) | null } = { fn: null };
    const closeTts = jest.fn();
    const { deps } = makeDeps({
      createStt: stt.open,
      createTts: (opts) => {
        audioHolder.fn = opts.onAudio;
        return {
          speak: (text, speakOptions) => {
            speakOpts.push({ text, opts: speakOptions });
            opts.onAudio(Buffer.from('pcm'));
          },
          flush,
          cancel,
          close: closeTts,
          get usable() {
            return true;
          },
        };
      },
      chat: (opts) =>
        new Promise((resolve) => {
          opts.onDelta('Hello there. ');
          opts.signal?.addEventListener('abort', () => resolve('Hello there.'));
        }),
    });
    const gateway = createVoiceGateway(deps);
    const client = fakeSocket();
    await gateway.handleConnection(client.ws, { token: 'jwt' });
    stt.fire({ kind: 'end-of-turn', text: 'hi' });
    await jest.advanceTimersByTimeAsync(10);
    expect(speakOpts[0]).toEqual({ text: 'Hello there.', opts: { flush: false } });
    expect(client.sends.some((s) => Buffer.isBuffer(s))).toBe(true);
    client.emitMessage(JSON.stringify({ type: 'barge-in' }));
    await jest.advanceTimersByTimeAsync(10);
    expect(cancel).toHaveBeenCalled();
    expect(closeTts).toHaveBeenCalled();
    const binaryBefore = client.sends.filter((s) => Buffer.isBuffer(s)).length;
    audioHolder.fn?.(Buffer.from('stale'));
    expect(client.sends.filter((s) => Buffer.isBuffer(s)).length).toBe(binaryBefore);

    // A completed turn flushes Aura once at stream completion.
    const stt2 = fakeStt();
    const flush2 = jest.fn();
    const { deps: deps2 } = makeDeps({
      createStt: stt2.open,
      createTts: (opts) => ({
        speak: () => {
          opts.onAudio(Buffer.from('pcm'));
        },
        flush: flush2,
        cancel: jest.fn(),
        close: jest.fn(),
        get usable() {
          return true;
        },
      }),
    });
    const g2 = createVoiceGateway(deps2);
    const c2 = fakeSocket();
    await g2.handleConnection(c2.ws, { token: 'jwt' });
    stt2.fire({ kind: 'end-of-turn', text: 'hi' });
    await jest.advanceTimersByTimeAsync(10);
    expect(flush2).toHaveBeenCalled();
  });

  it('flips to listening immediately on client playback-drained and acks', async () => {
    jest.useFakeTimers();
    const stt = fakeStt();
    const { deps } = makeDeps({ createStt: stt.open });
    const gateway = createVoiceGateway(deps);
    const client = fakeSocket();
    await gateway.handleConnection(client.ws, { token: 'jwt' });
    stt.fire({ kind: 'end-of-turn', text: 'hello' });
    await jest.advanceTimersByTimeAsync(10);
    const assistant = client.json().find((m) => m.type === 'assistant-transcript' && m.final);
    expect(client.json().some((m) => m.type === 'state' && m.state === 'speaking')).toBe(true);
    client.emitMessage(JSON.stringify({ type: 'playback-drained', turnId: assistant.turnId }));
    const states = client
      .json()
      .filter((m) => m.type === 'state')
      .map((m) => m.state);
    expect(states[states.length - 1]).toBe('listening');
    expect(
      client.json().some((m) => m.type === 'playback-drained' && m.turnId === assistant.turnId),
    ).toBe(true);
  });

  it('feeds mic while speaking, server start-of-turn barges in and preserves first words', async () => {
    jest.useFakeTimers();
    const stt = fakeStt();
    let whisperBytes = 0;
    let calls = 0;
    const { deps, saveTurns } = makeDeps({
      createStt: stt.open,
      whisper: async (opts) => {
        whisperBytes = opts.audio.length;
        return null;
      },
      chat: (opts) => {
        calls += 1;
        if (calls === 1) {
          return new Promise((resolve) => {
            opts.onDelta('Long reply. ');
            opts.signal?.addEventListener('abort', () => resolve('Long reply.'));
          });
        }
        opts.onDelta('Second reply. ');
        return Promise.resolve('Second reply.');
      },
    });
    const gateway = createVoiceGateway(deps);
    const client = fakeSocket();
    await gateway.handleConnection(client.ws, { token: 'jwt' });
    stt.fire({ kind: 'end-of-turn', text: 'first' });
    await jest.advanceTimersByTimeAsync(10);
    expect(client.json().some((m) => m.type === 'state' && m.state === 'speaking')).toBe(true);
    client.emitMessage(Buffer.from('first-words-pcm'), true);
    expect(stt.audio.some((b) => b.toString() === 'first-words-pcm')).toBe(true);
    stt.fire({ kind: 'start-of-turn' });
    await jest.advanceTimersByTimeAsync(10);
    expect(
      client
        .json()
        .filter((m) => m.type === 'state')
        .map((m) => m.state),
    ).toContain('listening');
    client.emitMessage(Buffer.from('more-pcm'), true);
    stt.fire({ kind: 'end-of-turn', text: 'second' });
    await jest.advanceTimersByTimeAsync(10);
    expect(whisperBytes).toBeGreaterThan(Buffer.from('first-words-pcm').length);
    expect(saveTurns.map((t) => t.role)).toEqual(['user', 'assistant', 'user', 'assistant']);
  });

  it('discards eager speculative LLM on turn-resumed without persistence', async () => {
    jest.useFakeTimers();
    const stt = fakeStt();
    let chatCalls = 0;
    let chatSignal: AbortSignal | undefined;
    const { deps, saveTurns } = makeDeps({
      createStt: stt.open,
      chat: (opts) =>
        new Promise((resolve) => {
          chatCalls += 1;
          chatSignal = opts.signal;
          opts.signal?.addEventListener('abort', () => resolve(''));
        }),
    });
    const gateway = createVoiceGateway(deps);
    const client = fakeSocket();
    await gateway.handleConnection(client.ws, { token: 'jwt' });
    stt.fire({ kind: 'start-of-turn' });
    stt.fire({ kind: 'eager-end-of-turn', text: 'hello there' });
    await jest.advanceTimersByTimeAsync(1);
    expect(chatCalls).toBe(1);
    stt.fire({ kind: 'turn-resumed' });
    await jest.advanceTimersByTimeAsync(1);
    expect(chatSignal?.aborted).toBe(true);
    expect(saveTurns).toHaveLength(0);
    expect(client.json().some((m) => m.type === 'assistant-transcript')).toBe(false);
  });

  it('promotes a completed speculative reply on final end-of-turn with one LLM call', async () => {
    jest.useFakeTimers();
    const stt = fakeStt();
    let chatCalls = 0;
    const { deps, saveTurns } = makeDeps({
      createStt: stt.open,
      chat: async () => {
        chatCalls += 1;
        return 'Spec reply.';
      },
    });
    const gateway = createVoiceGateway(deps);
    const client = fakeSocket();
    await gateway.handleConnection(client.ws, { token: 'jwt' });
    stt.fire({ kind: 'start-of-turn' });
    client.emitMessage(Buffer.from('pcm'), true);
    stt.fire({ kind: 'eager-end-of-turn', text: 'hello' });
    await jest.advanceTimersByTimeAsync(10);
    stt.fire({ kind: 'end-of-turn', text: 'hello' });
    await jest.advanceTimersByTimeAsync(10);
    expect(chatCalls).toBe(1);
    expect(saveTurns.map((t) => t.role)).toEqual(['user', 'assistant']);
    expect(
      client
        .json()
        .some((m) => m.type === 'assistant-transcript' && m.final && m.text === 'Spec reply.'),
    ).toBe(true);
  });

  it('honors voice.realtime kill switch and per-provider flags', async () => {
    jest.useFakeTimers();
    {
      const { deps } = makeDeps({ flags: { 'voice.realtime': false } });
      const gateway = createVoiceGateway(deps);
      const client = fakeSocket();
      await gateway.handleConnection(client.ws, { token: 'jwt' });
      expect(client.json()[0]).toMatchObject({ type: 'error', code: 'session' });
      expect(client.closeCount()).toBe(1);
    }
    {
      const stt = fakeStt();
      const chat = jest.fn();
      const { deps, saveTurns } = makeDeps({
        createStt: stt.open,
        flags: { 'voice.provider.opraiz': false },
        chat,
      });
      const gateway = createVoiceGateway(deps);
      const client = fakeSocket();
      await gateway.handleConnection(client.ws, { token: 'jwt' });
      stt.fire({ kind: 'end-of-turn', text: 'hello' });
      await jest.advanceTimersByTimeAsync(10);
      expect(chat).not.toHaveBeenCalled();
      expect(saveTurns).toHaveLength(0);
      expect(client.json().some((m) => m.type === 'error' && m.code === 'provider')).toBe(true);
    }
    {
      const stt = fakeStt();
      const whisper = jest.fn(async () => ({ text: 'decoded', language: 'en' }));
      const { deps } = makeDeps({
        createStt: stt.open,
        whisper,
        flags: { 'voice.provider.whisper': false },
      });
      const gateway = createVoiceGateway(deps);
      const client = fakeSocket();
      await gateway.handleConnection(client.ws, { token: 'jwt' });
      stt.fire({ kind: 'end-of-turn', text: 'streamed' });
      await jest.advanceTimersByTimeAsync(10);
      expect(whisper).not.toHaveBeenCalled();
    }
    {
      const stt = fakeStt();
      let capturedModel = '';
      const { deps } = makeDeps({
        createStt: (opts) => {
          capturedModel = opts.model || '';
          return stt.open(opts);
        },
        flags: { 'voice.provider.flux': false },
      });
      const gateway = createVoiceGateway(deps);
      const client = fakeSocket();
      await gateway.handleConnection(client.ws, { token: 'jwt' });
      expect(capturedModel).toBe('@cf/deepgram/nova-3');
    }
    {
      const stt = fakeStt();
      const createTts = jest.fn();
      const synth = jest.fn(async () => ({
        buffer: wav([100, 200], 16000),
        mime: 'audio/wav',
      }));
      const { deps } = makeDeps({
        createStt: stt.open,
        createTts,
        synthesize: synth,
        flags: { 'voice.provider.aura': false },
      });
      const gateway = createVoiceGateway(deps);
      const client = fakeSocket();
      await gateway.handleConnection(client.ws, { token: 'jwt' });
      stt.fire({ kind: 'end-of-turn', text: 'hi' });
      await jest.advanceTimersByTimeAsync(25);
      expect(createTts).not.toHaveBeenCalled();
      expect(synth).toHaveBeenCalled();
      expect(client.sends.some((s) => Buffer.isBuffer(s))).toBe(true);
    }
  });

  it('enforces hold-to-talk server-side and honors serverBargeIn=false', async () => {
    jest.useFakeTimers();
    const stt = fakeStt();
    const { deps } = makeDeps({
      config: { ...DEFAULT_VOICE_CONFIG, serverBargeIn: false },
      createStt: stt.open,
    });
    const gateway = createVoiceGateway(deps);
    const client = fakeSocket();
    await gateway.handleConnection(client.ws, { token: 'jwt' });
    client.emitMessage(JSON.stringify({ type: 'mode', mode: 'hold-to-talk' }));
    client.emitMessage(Buffer.from('pcm-a'), true);
    expect(stt.audio).toHaveLength(0);
    client.emitMessage(JSON.stringify({ type: 'hold', holding: true }));
    client.emitMessage(Buffer.from('pcm-b'), true);
    expect(stt.audio).toHaveLength(1);
    client.emitMessage(JSON.stringify({ type: 'hold', holding: false }));
    client.emitMessage(Buffer.from('pcm-c'), true);
    expect(stt.audio).toHaveLength(1);

    // serverBargeIn=false: start-of-turn while speaking must not interrupt.
    client.emitMessage(JSON.stringify({ type: 'mode', mode: 'hands-free' }));
    stt.fire({ kind: 'end-of-turn', text: 'hello' });
    await jest.advanceTimersByTimeAsync(10);
    stt.fire({ kind: 'start-of-turn' });
    const msgs = client.json();
    expect(msgs.some((m) => m.type === 'interrupted')).toBe(false);
    expect(msgs.some((m) => m.type === 'barge_in')).toBe(false);
  });

  it('orders bounded TTS queue emission and cancels pending work', async () => {
    const resolvers: Array<(value: { buffer: Buffer; mime: string }) => void> = [];
    const started: string[] = [];
    const emitted: number[] = [];
    let inFlight = 0;
    let maxInFlight = 0;
    const queue = createOrderedTtsQueue({
      concurrency: 2,
      synthesize: (text) => {
        started.push(text);
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        return new Promise((resolve) => {
          resolvers.push((value) => {
            inFlight -= 1;
            resolve(value);
          });
        });
      },
      onAudio: (_audio, seq) => emitted.push(seq),
      onError: () => {},
    });
    queue.push('a', 'hi');
    queue.push('b', 'hi');
    queue.push('c', 'hi');
    expect(started).toEqual(['a', 'b']);
    expect(maxInFlight).toBe(2);
    resolvers[1]({ buffer: Buffer.from('b'), mime: 'audio/wav' });
    await Promise.resolve();
    await Promise.resolve();
    expect(emitted).toEqual([]);
    resolvers[0]({ buffer: Buffer.from('a'), mime: 'audio/wav' });
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(emitted).toEqual([0, 1]);
    expect(started).toEqual(['a', 'b', 'c']);
    const flushed = queue.flush();
    resolvers[2]({ buffer: Buffer.from('c'), mime: 'audio/wav' });
    await flushed;
    expect(emitted).toEqual([0, 1, 2]);

    const cancelledAudio = jest.fn();
    const q2 = createOrderedTtsQueue({
      synthesize: () => new Promise(() => {}),
      onAudio: cancelledAudio,
      onError: () => {},
    });
    q2.push('x', 'hi');
    q2.cancel();
    await q2.flush();
    expect(cancelledAudio).not.toHaveBeenCalled();
  });
});
