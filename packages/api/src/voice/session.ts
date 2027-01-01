import { randomUUID } from 'crypto';
import { getChatFirstToolIdForToolName, type TFeatureFlagMap } from 'librechat-data-provider';
import type WebSocketType from 'ws';
import type { VoiceLease, VoiceRedisLike, VoiceSessionRegistry, VoiceUsageStore } from './metering';
import type { BhashiniSttResult, BhashiniTtsResult } from './providers/bhashini';
import {
  CLIENT_SAMPLE_RATE,
  PLAYBACK_SAMPLE_RATE,
  VOICE_PROTOCOL,
  type ServerVoiceMessage,
  type VoiceCatalogEntry,
  type VoiceConfig,
  type VoiceMode,
  type VoiceTurn,
  type VoiceTurnCost,
  type VoiceTier,
} from './types';
import {
  createVoiceLogger,
  createVoiceMetrics,
  type VoiceLogger,
  type VoiceMetrics,
  type VoiceTurnTrace,
} from './metrics';
import {
  streamChat,
  type VoiceChatMessage,
  type VoiceChatTool,
  type VoiceChatToolCall,
} from './providers/llmOpraiz';
import { capToolResult, createApprovalToken, verifyApprovalToken } from '../chatFirst/safety';
import { detectLanguage, encodeWav, sttWhisper } from './providers/sttWhisper';
import { openNovaStt, type NovaSttOptions } from './providers/sttNova';
import { voiceToolApproval, type VoiceToolBridge } from './toolBridge';
import { normalizeVoiceLang, resolveVoiceLang } from './transcript';
import { openFluxStt, type FluxStt } from './providers/sttFlux';
import { openAuraTts, type AuraTts } from './providers/ttsAura';
import { createSentenceSplitter } from './providers/sentences';
import { normalizeTier, remainingSeconds } from './caps';

/**
 * Voice turn orchestrator: one pod-side state machine per connected client.
 * Mic audio in → flux STT → Opraiz LLM (streaming) → sentence splitter →
 * aura TTS → playback audio out. Everything a test or a v2 GPU swap needs
 * arrives through `deps`; nothing here imports app singletons.
 */

/** Minimal surface of the `ws` socket the session touches. */
export interface VoiceSocket {
  on(event: 'message', cb: (data: WebSocketType.RawData, isBinary: boolean) => void): void;
  on(event: 'close', cb: () => void): void;
  on(event: 'error', cb: (err: Error) => void): void;
  on(event: 'pong', cb: () => void): void;
  send(data: string | Buffer): void;
  ping(): void;
  close(code?: number, reason?: string): void;
  terminate?(): void;
}

export interface VoiceResumeSnapshot {
  sessionId: string;
  userId: string;
  conversationId: string;
  turns: VoiceTurn[];
  instructions?: string;
  parentMessageId?: string | null;
  lastSeq: number;
  mode: VoiceMode;
  voice?: VoiceCatalogEntry;
  muted: boolean;
  expiresAt: number;
}

export interface VoiceResumeStore {
  save(snapshot: VoiceResumeSnapshot): Promise<void> | void;
  take(
    sessionId: string,
    userId: string,
  ): Promise<VoiceResumeSnapshot | null> | VoiceResumeSnapshot | null;
  delete(sessionId: string): Promise<void> | void;
}

/** Bounded in-process resume store; Redis-backed variant is used in wiring. */
export function createMemoryResumeStore(ttlMs = 60_000, maxEntries = 5000): VoiceResumeStore {
  const entries = new Map<string, VoiceResumeSnapshot>();
  const prune = () => {
    const now = Date.now();
    for (const [key, value] of entries) {
      if (value.expiresAt <= now) {
        entries.delete(key);
      }
    }
    while (entries.size > maxEntries) {
      const oldest = entries.keys().next().value;
      if (oldest == null) {
        break;
      }
      entries.delete(oldest);
    }
  };
  return {
    save(snapshot) {
      prune();
      entries.set(snapshot.sessionId, { ...snapshot, expiresAt: Date.now() + ttlMs });
    },
    take(sessionId, userId) {
      prune();
      const found = entries.get(sessionId);
      if (!found || found.userId !== userId || found.expiresAt <= Date.now()) {
        return null;
      }
      entries.delete(sessionId);
      return found;
    },
    delete(sessionId) {
      entries.delete(sessionId);
    },
  };
}

/** Redis TTL resume store (falls back to memory when Redis is absent). */
export function createVoiceResumeStore(opts: {
  redis?: VoiceRedisLike | null;
  ttlMs?: number;
  now?: () => number;
}): VoiceResumeStore {
  const ttlMs = opts.ttlMs ?? 60_000;
  const redis = opts.redis ?? null;
  const memory = createMemoryResumeStore(ttlMs);
  const now = opts.now ?? Date.now;
  const key = (sessionId: string) => `voice:resume:${sessionId}`;
  if (!redis) {
    return memory;
  }
  return {
    async save(snapshot) {
      const expiresAt = now() + ttlMs;
      const payload = { ...snapshot, expiresAt };
      memory.save(payload);
      try {
        await redis.set(key(snapshot.sessionId), JSON.stringify(payload), 'PX', ttlMs);
      } catch {
        /* memory fallback keeps same-replica resume working */
      }
    },
    async take(sessionId, userId) {
      let raw: string | null = null;
      try {
        raw = await redis.get(key(sessionId));
      } catch {
        raw = null;
      }
      if (raw) {
        try {
          const parsed = JSON.parse(raw) as VoiceResumeSnapshot;
          if (parsed.userId === userId && parsed.expiresAt > now()) {
            try {
              await redis.del(key(sessionId));
            } catch {
              /* TTL cleans up */
            }
            return parsed;
          }
        } catch {
          /* fall through to memory */
        }
      }
      return memory.take(sessionId, userId);
    },
    async delete(sessionId) {
      memory.delete(sessionId);
      try {
        await redis.del(key(sessionId));
      } catch {
        /* TTL cleans up */
      }
    },
  };
}

export interface VoiceGatewayDeps {
  config: VoiceConfig;
  cf: { accountId: string; token: string };
  llm: { baseUrl: string; apiKey: string };
  /** JWT verify → userId (or `{ userId, exp }`), or null when invalid. */
  verifyToken: (
    token: string,
  ) => Promise<string | { userId: string; exp?: number; pv?: number } | null>;
  /** The user's subscription tier, mirroring the images-generate lookup. */
  tierOf: (userId: string) => Promise<string | null>;
  /** Seconds already consumed today for the user's tier. */
  usedSeconds: (userId: string, tier: VoiceTier) => Promise<number>;
  /** Add seconds to the user's daily counter (fire-and-forget friendly). */
  addSeconds: (userId: string, tier: VoiceTier, seconds: number) => void | Promise<void>;
  /** Shared atomic usage store; overrides usedSeconds/addSeconds when present. */
  usage?: VoiceUsageStore;
  /** Redis-backed session lease factory; local fallback when absent. */
  createLease?: (opts: {
    userId: string;
    sessionId: string;
    ttlMs: number;
    onLost: () => void;
  }) => VoiceLease;
  /** Cross-replica one-session-per-user registry. */
  sessionRegistry?: VoiceSessionRegistry;
  /** Reconnect/resume snapshot store. */
  resumeStore?: VoiceResumeStore;
  /** Recheck token revocation / user deletion; true closes the session. */
  checkRevoked?: (userId: string, token: string) => Promise<boolean>;
  /** Per-turn cost ledger sink (V-30). */
  recordTurnCost?: (entry: Omit<VoiceTurnCost, 'estimatedUsd'>) => void | Promise<void>;
  store: {
    /** Thread snapshot: last turns (chronological) + chain anchor. */
    loadContext(
      userId: string,
      conversationId?: string,
    ): Promise<{
      conversationId: string;
      turns: VoiceTurn[];
      instructions?: string;
      parentMessageId?: string | null;
    } | null>;
    /** Persist one turn; returns the saved message id. */
    saveTurn(input: {
      userId: string;
      conversationId: string;
      parentMessageId?: string | null;
      role: 'user' | 'assistant';
      text: string;
    }): Promise<string | null>;
  };
  /** Test seams. */
  createStt?: (opts: NovaSttOptions) => FluxStt;
  createTts?: typeof openAuraTts;
  /**
   * Non-English speech out (aura is English-only). The same provider ladder as
   * read-aloud; WAV bytes are converted to playback PCM here, so no device
   * voice is ever involved.
   */
  synthesize?: (
    text: string,
    lang: string,
    opts?: { signal?: AbortSignal; timeoutMs?: number },
  ) => Promise<{ buffer: Buffer; mime: string }>;
  /** Env-gated Bhashini ULCA ASR; receives WAV bytes and a pinned language. */
  bhashiniStt?: (opts: {
    audio: Buffer;
    language: string;
    sampleRate: number;
    signal?: AbortSignal;
    timeoutMs?: number;
  }) => Promise<BhashiniSttResult>;
  /** Env-gated Bhashini ULCA TTS fallback when `synthesize` is absent. */
  bhashiniTts?: (opts: {
    text: string;
    language: string;
    signal?: AbortSignal;
    timeoutMs?: number;
  }) => Promise<BhashiniTtsResult>;
  chat?: typeof streamChat;
  /** Optional chat-first tool bridge; gated by the `voice.tools` flag. */
  voiceTools?: VoiceToolBridge;
  whisper?: typeof sttWhisper;
  now?: () => number;
  log?: (level: 'info' | 'warn' | 'error', message: string, meta?: Record<string, unknown>) => void;
  /** V5 observability seams (per-gateway defaults are created when absent). */
  metrics?: VoiceMetrics;
  voiceLogger?: VoiceLogger;
  /** V5 feature flags: static map and/or resolver (kill switches + providers). */
  flags?: Partial<TFeatureFlagMap>;
  getFlags?: () =>
    | Promise<Partial<TFeatureFlagMap> | undefined>
    | Partial<TFeatureFlagMap>
    | undefined;
}

const METER_INTERVAL_SECONDS = 30;
/** CF edge idles WebSockets ~100s; pings keep both directions warm. */
const PING_INTERVAL_MS = 25_000;
/** Muted keepalive: 1s of silence at 16kHz linear16. */
const SILENCE_FRAME = Buffer.alloc(CLIENT_SAMPLE_RATE * 2, 0);
/** CF's edge idles a socket after ~5s of quiet; stay under it. */
const SILENCE_INTERVAL_MS = 2000;
/** Mic/TTS activity stays billable for this long after the last frame. */
const ACTIVITY_GRACE_MS = 1500;
/** Stop/close final metering flush must finish within this bound. */
const STOP_FLUSH_TIMEOUT_MS = 5000;
const RESUME_TTL_MS = 60_000;
/** Max mic pre-roll kept while speaking/thinking (2s at 16kHz linear16). */
const MAX_PREROLL_BYTES = CLIENT_SAMPLE_RATE * 2 * 2;
/** Cap the turn buffer at 90s of PCM to bound pod memory. */
const MAX_TURN_PCM_BYTES = CLIENT_SAMPLE_RATE * 2 * 90;
/** Side-effect tool confirmations expire; silence never approves. */
const TOOL_APPROVAL_TIMEOUT_MS = 30_000;
/** Bound a single tool execution so a stuck tool cannot pin the voice turn. */
const TOOL_EXECUTION_TIMEOUT_MS = 30_000;
/** Tool-call rounds per voice turn. */
const MAX_VOICE_TOOL_ROUNDS = 4;
/** Cap tool output fed back to the realtime LLM. */
const MAX_VOICE_TOOL_RESULT_CHARS = 8000;

interface SpeculativeTurn {
  turnId: string;
  text: string;
  abort: AbortController;
  done: boolean;
  result: { text: string; model: string } | null;
  error: unknown;
  promise: Promise<void>;
}

export interface VoiceGateway {
  handleConnection(
    ws: VoiceSocket,
    auth: { token?: string; cid?: string; sessionId?: string },
  ): Promise<void>;
  metrics: VoiceMetrics;
  logger: VoiceLogger;
}

export interface OrderedTtsQueueOptions {
  concurrency?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  synthesize: (
    text: string,
    lang: string,
    opts?: { signal?: AbortSignal; timeoutMs?: number },
  ) => Promise<{ buffer: Buffer; mime: string } | null>;
  onAudio: (audio: { buffer: Buffer; mime: string }, seq: number) => void;
  onError: (err: unknown, seq: number) => void;
}

export interface OrderedTtsQueue {
  push(text: string, lang: string): void;
  flush(): Promise<void>;
  cancel(): void;
}

/**
 * Bounded-concurrency ordered TTS queue: prefetches up to `concurrency`
 * sentences while emitting audio strictly in push order; cancel() drops
 * queued and in-flight results on barge-in.
 */
export function createOrderedTtsQueue(opts: OrderedTtsQueueOptions): OrderedTtsQueue {
  const max = Math.max(1, Math.floor(opts.concurrency ?? 2));
  let cancelled = false;
  let nextSeq = 0;
  let emitSeq = 0;
  let active = 0;
  const queued = new Map<number, { text: string; lang: string }>();
  const done = new Map<
    number,
    { ok: true; audio: { buffer: Buffer; mime: string } | null } | { ok: false; error: unknown }
  >();
  let idleWaiters: Array<() => void> = [];

  const checkIdle = () => {
    if (idleWaiters.length === 0) {
      return;
    }
    if (cancelled || (active === 0 && queued.size === 0 && done.size === 0)) {
      const waiters = idleWaiters;
      idleWaiters = [];
      for (const resolve of waiters) {
        resolve();
      }
    }
  };

  const emitReady = () => {
    if (cancelled) {
      checkIdle();
      return;
    }
    while (done.has(emitSeq)) {
      const item = done.get(emitSeq);
      done.delete(emitSeq);
      emitSeq += 1;
      if (item?.ok) {
        if (item.audio) {
          try {
            opts.onAudio(item.audio, emitSeq - 1);
          } catch (err) {
            opts.onError(err, emitSeq - 1);
          }
        }
      } else if (item) {
        opts.onError(item.error, emitSeq - 1);
      }
    }
    checkIdle();
  };

  const pump = () => {
    while (!cancelled && active < max && queued.size > 0) {
      const seq = queued.keys().next().value as number;
      const task = queued.get(seq);
      queued.delete(seq);
      if (!task) {
        continue;
      }
      active += 1;
      let promise: Promise<{ buffer: Buffer; mime: string } | null>;
      try {
        promise = Promise.resolve(
          opts.synthesize(task.text, task.lang, {
            signal: opts.signal,
            timeoutMs: opts.timeoutMs,
          }),
        );
      } catch (err) {
        promise = Promise.reject(err);
      }
      promise
        .then(
          (audio) => {
            if (!cancelled) {
              done.set(seq, { ok: true, audio });
            }
          },
          (error) => {
            if (!cancelled) {
              done.set(seq, { ok: false, error });
            }
          },
        )
        .finally(() => {
          active -= 1;
          emitReady();
          pump();
        });
    }
    emitReady();
  };

  return {
    push(text, lang) {
      if (cancelled || !text) {
        return;
      }
      const seq = nextSeq;
      nextSeq += 1;
      queued.set(seq, { text, lang });
      pump();
    },
    flush() {
      return new Promise((resolve) => {
        idleWaiters.push(resolve);
        checkIdle();
      });
    },
    cancel() {
      cancelled = true;
      queued.clear();
      done.clear();
      checkIdle();
    },
  };
}

class ProviderTimeoutError extends Error {
  code = 'timeout' as const;
  constructor(label: string) {
    super(`${label} timed out`);
    this.name = 'ProviderTimeoutError';
  }
}

function isTimeoutError(err: unknown): boolean {
  return (err as { code?: string })?.code === 'timeout' || (err as Error)?.name === 'TimeoutError';
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  if (!(ms > 0)) {
    return promise;
  }
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new ProviderTimeoutError(label)), ms);
    timer.unref?.();
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function withFlushTimeout<T>(promise: Promise<T>, ms = STOP_FLUSH_TIMEOUT_MS): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
    timer.unref?.();
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * WAV -> 24 kHz mono PCM16 for the client's playback worklet.
 *
 * The sidecar emits mono 16-bit WAV at the model's rate (Kokoro 24 kHz, MMS
 * 16 kHz), so only MMS needs the linear resample. Returns null when the bytes
 * are not mono 16-bit PCM.
 */
export function toPlaybackPcm(wav: Buffer): Buffer | null {
  let offset = 12;
  let sampleRate = 0;
  let channels = 0;
  let bits = 0;
  while (offset + 8 <= wav.length) {
    const id = wav.toString('ascii', offset, offset + 4);
    const size = wav.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (id === 'fmt ') {
      channels = wav.readUInt16LE(body + 2);
      sampleRate = wav.readUInt32LE(body + 4);
      bits = wav.readUInt16LE(body + 14);
    } else if (id === 'data') {
      if (bits !== 16 || channels !== 1 || sampleRate === 0) {
        return null;
      }
      const pcm = wav.subarray(body, Math.min(body + size, wav.length));
      if (sampleRate === PLAYBACK_SAMPLE_RATE) {
        return Buffer.from(pcm);
      }
      const ratio = PLAYBACK_SAMPLE_RATE / sampleRate;
      const inCount = Math.floor(pcm.length / 2);
      const outCount = Math.floor(inCount * ratio);
      const out = Buffer.alloc(outCount * 2);
      for (let i = 0; i < outCount; i += 1) {
        const src = i / ratio;
        const i0 = Math.floor(src);
        const i1 = Math.min(i0 + 1, inCount - 1);
        const a = pcm.readInt16LE(i0 * 2);
        const b = pcm.readInt16LE(i1 * 2);
        out.writeInt16LE(Math.round(a + (b - a) * (src - i0)), i * 2);
      }
      return out;
    }
    offset = body + size + (size % 2);
  }
  return null;
}

export function createVoiceGateway(deps: VoiceGatewayDeps): VoiceGateway {
  /**
   * Nova-3 streams English well (punctuation + native end-of-turn) but its
   * `language=multi` transliterates Indic speech into Devanagari instead of
   * transcribing it, and per-language codes are rejected by the Cloudflare
   * proxy. It is therefore only safe when the operator has pinned a single
   * language; `auto` keeps flux plus the Whisper re-decode, which is the only
   * path that transcribes Indic correctly.
   */
  const novaRequested = /nova/i.test(String(deps.config.sttModel || ''));
  const novaSafe = novaRequested && deps.config.sttLanguage !== 'auto';
  const createSttOverride = deps.createStt;
  const createTts = deps.createTts ?? openAuraTts;
  const chat = deps.chat ?? streamChat;
  const whisper = deps.whisper ?? sttWhisper;
  const now = deps.now ?? Date.now;
  const log = deps.log ?? (() => {});
  const metrics = deps.metrics ?? createVoiceMetrics(now);
  const voiceLogger =
    deps.voiceLogger ??
    createVoiceLogger((entry) => log(entry.level, entry.event, entry.fields), now);
  const resumeStore = deps.resumeStore ?? createMemoryResumeStore(RESUME_TTL_MS);
  // One voice session per user: the map holds each session's closer so a
  // fresh connection can replace a stale one.
  const sessions = new Map<string, () => void>();

  return { handleConnection, metrics, logger: voiceLogger };

  async function handleConnection(
    ws: VoiceSocket,
    auth: { token?: string; cid?: string; sessionId?: string },
  ) {
    let closed = false;
    let seq = 0;
    const verified = auth.token ? await deps.verifyToken(auth.token) : null;
    const userId = typeof verified === 'string' ? verified : (verified?.userId ?? null);
    const tokenExp =
      verified && typeof verified === 'object' && typeof verified.exp === 'number'
        ? verified.exp
        : null;
    if (!userId) {
      send(ws, { type: 'error', code: 'auth', message: 'Authentication required' });
      ws.close(1008, 'unauthorized');
      return;
    }
    // Alias keeps TS's non-null narrowing alive inside the nested closures.
    const uid: string = userId;

    // V5 feature flags: kill switch + per-provider switches, defaults all true.
    let flags: Partial<TFeatureFlagMap> = { ...(deps.flags ?? {}) };
    const loadFlags = async () => {
      if (!deps.getFlags) {
        return flags;
      }
      try {
        const next = await deps.getFlags();
        if (next) {
          flags = { ...flags, ...next };
        }
      } catch {
        /* fail open to current flags/defaults */
      }
      return flags;
    };
    const flagOn = (key: keyof TFeatureFlagMap, fallback = true): boolean => {
      const value = flags[key];
      return typeof value === 'boolean' ? value : fallback;
    };
    await loadFlags();
    if (!flagOn('voice.realtime')) {
      voiceLogger.warn('kill_switch', { event: 'voice.realtime', scope: 'connection' });
      send(ws, { type: 'error', code: 'session', message: 'Voice realtime is disabled' });
      ws.close(1000, 'disabled');
      return;
    }

    let voice: VoiceCatalogEntry | undefined;
    let currentMode: VoiceMode = deps.config.defaultMode;
    /** Hold-to-talk gate: server drops mic audio unless the client reports held. */
    let holding = currentMode !== 'hold-to-talk';
    // Boxed so closures can read/write it without TS narrowing fights.
    type TurnState = 'listening' | 'thinking' | 'speaking';
    // Reads go through a function so TS can't narrow the box across closures.
    const box: { value: TurnState } = { value: 'listening' };
    const state = (): TurnState => box.value;
    let muted = false;
    let currentUserText = '';
    let lastClientAudio = 0;
    let lastTtsAudio = 0;
    /** Last mic/TTS activity for active-time billing and idle timeout. */
    let lastActivityAt = now();
    let activityVersion = 0;
    let billedActivityVersion = 0;
    const sessionStartedAt = now();
    let lastPongAt = now();
    let pingSent = false;
    /** Stream finished; the drain detector may return the session to listening. */
    let llmDoneAt = 0;
    let activeTurnId: string | null = null;

    let stt: FluxStt | null = null;
    let sttOpenedAt = 0;
    let activeSttProvider: 'flux' | 'nova' = novaSafe ? 'nova' : 'flux';
    let activeNovaSafe = novaSafe;
    let tts: AuraTts | null = null;
    let ttsEpoch = 0;
    let abort: AbortController | null = null;
    let spokenSentences = '';
    let meterAnchor = now();
    let pendingBillMs = 0;
    let usedAtStart = 0;
    let leaseLost = false;
    let lease: VoiceLease | null = null;
    let tokenExpired = false;
    /** Set by `interrupt`, checked after the aborted stream resolves. */
    let turnInterrupted = false;
    /** Mic PCM since the last end-of-turn: the whisper re-decode's input. */
    let turnPcm: Buffer[] = [];
    let turnPcmBytes = 0;
    /** Rolling mic pre-roll while speaking/thinking, preserved on server barge-in. */
    let preRollPcm: Buffer[] = [];
    let preRollBytes = 0;
    let turnLang = 'en';
    /** Per-turn ordered TTS queue (non-English / ladder fallback). */
    let ttsQueue: OrderedTtsQueue | null = null;
    /** Turn token gating stale audio after barge-in / across turns. */
    let playbackTurnId: string | null = null;
    let turnTrace: VoiceTurnTrace | null = null;
    let turnTraceFinished = false;
    let sessionMetricsStarted = false;
    let firstAudioMarked = false;
    let auraUsedThisTurn = false;
    let speculative: SpeculativeTurn | null = null;
    /** Per-turn cost metadata (V-30). */
    let turnSttSeconds = 0;
    let turnSttProvider = novaSafe ? 'nova' : 'flux';
    let turnTtsChars = 0;
    let turnTtsBytes = 0;
    let turnTtsProvider = 'aura';
    let turnModel = deps.config.llmModel;
    let turnCostRecorded = false;
    let turnStartedAt = now();
    let turnTtsErrorSent = false;
    /** Per-session pending side-effect confirmations, keyed by tool callId. */
    const pendingToolApprovals = new Map<
      string,
      {
        binding: { userId: string; toolId: string; toolName: string; input: unknown };
        token: string;
        resolve: (approved: boolean) => void;
      }
    >();

    let sessionId = '';
    let resumed = false;

    const snapshot = auth.sessionId
      ? await Promise.resolve(resumeStore.take(auth.sessionId, uid)).catch(() => null)
      : null;
    sessionId = snapshot?.sessionId ?? randomUUID();
    resumed = Boolean(snapshot);

    const previous = sessions.get(uid);
    if (previous) {
      previous();
    }

    const tier = normalizeTier(await deps.tierOf(uid));
    const readUsed = async (): Promise<number> => {
      if (deps.usage) {
        return deps.usage.getUsed('voice', uid);
      }
      return deps.usedSeconds(uid, tier);
    };
    const charge = async (seconds: number): Promise<void> => {
      if (!(seconds > 0)) {
        return;
      }
      if (deps.usage) {
        await deps.usage.addUsed('voice', uid, seconds);
        return;
      }
      await deps.addSeconds(uid, tier, seconds);
    };

    usedAtStart = await readUsed();
    const remaining = remainingSeconds(tier, usedAtStart, deps.config.tierMinutes);
    if (remaining <= 0) {
      metrics.capDenied({ tier, reason: 'quota' });
      voiceLogger.warn('cap_denied', { sessionId, tier, reason: 'quota' });
      send(ws, { type: 'error', code: 'cap', message: "You're out of voice time for today" });
      ws.close(1000, 'cap');
      return;
    }

    let ctx: {
      conversationId: string;
      turns: VoiceTurn[];
      instructions?: string;
      parentMessageId?: string | null;
    };
    if (snapshot) {
      ctx = {
        conversationId: snapshot.conversationId,
        turns: snapshot.turns,
        instructions: snapshot.instructions,
        parentMessageId: snapshot.parentMessageId,
      };
      currentMode = snapshot.mode;
      holding = currentMode !== 'hold-to-talk';
      voice = snapshot.voice;
      muted = snapshot.muted;
      seq = snapshot.lastSeq;
    } else {
      const loaded = await deps.store.loadContext(uid, auth.cid);
      if (!loaded) {
        send(ws, { type: 'error', code: 'server', message: 'Could not start the voice session' });
        ws.close(1011, 'no-context');
        return;
      }
      ctx = loaded;
    }

    const closeRef: { fn: (reason?: string) => Promise<void> } = {
      fn: async () => {},
    };
    const closer = () => {
      void closeRef.fn('replaced');
    };
    sessions.set(uid, closer);

    // Lease: heartbeat-bound Redis key; losing it (eviction/crash takeover) closes.
    if (deps.createLease) {
      lease = deps.createLease({
        userId: uid,
        sessionId,
        ttlMs: Math.max(3000, deps.config.heartbeatMs * 3),
        onLost: () => {
          leaseLost = true;
        },
      });
      try {
        await lease.renew();
      } catch {
        /* local fallback keeps running */
      }
    }
    // Cross-replica one-session-per-user eviction.
    if (deps.sessionRegistry) {
      await Promise.resolve(
        deps.sessionRegistry.claim(uid, sessionId, () => {
          leaseLost = true;
        }),
      ).catch(() => undefined);
    }

    // .unref(): the pod's lifetime belongs to the HTTP server, not these.
    const heartbeat = setInterval(
      () => {
        if (closed) {
          return;
        }
        void tick();
      },
      Math.max(1000, deps.config.heartbeatMs),
    );
    heartbeat.unref();

    const meter = setInterval(() => {
      if (!closed) {
        void billPeriod();
      }
    }, METER_INTERVAL_SECONDS * 1000);
    meter.unref();

    const ping = setInterval(() => {
      if (closed) {
        return;
      }
      ws.ping();
      pingSent = true;
      if (pingSent && now() - lastPongAt > deps.config.pongTimeoutMs) {
        send(ws, { type: 'error', code: 'timeout', message: 'Connection lost' });
        try {
          ws.terminate?.();
        } catch {
          /* socket already gone */
        }
        void close('zombie');
      }
    }, PING_INTERVAL_MS);
    ping.unref();

    const silence = setInterval(() => {
      // CF's edge injects `{"type":"KeepAlive"}` after ~5s of client quiet
      // and flux closes the socket on it (1011). Stream silence while the
      // user is idle so the edge never sees a quiet socket; if it dies
      // anyway, reopen it so the next utterance still lands.
      if (closed) {
        return;
      }
      if (!stt?.usable) {
        // Grace so a still-connecting socket isn't recreated every tick.
        if (now() - sttOpenedAt > 5000) {
          stt = openStt();
        }
        return;
      }
      if (muted || now() - lastClientAudio > 1500) {
        stt.sendAudio(SILENCE_FRAME);
      }
      // TTS drain: once the LLM stream is finished, return to listening only
      // after the last audio frame, so late PCM bytes are never dropped.
      // With no audio yet (aura connect ~1s + synth latency), wait longer -
      // flipping early would drop the whole reply's audio.
      if (
        llmDoneAt &&
        (state() === 'speaking' || state() === 'thinking') &&
        (lastTtsAudio > 0 ? now() - lastTtsAudio > 2000 : now() - llmDoneAt > 8000)
      ) {
        const turnId = activeTurnId ?? undefined;
        turnTrace?.mark('drain');
        llmDoneAt = 0;
        voiceLogger.info('playback_drained', { sessionId, turnId, source: 'timer' });
        send(ws, { type: 'playback-drained', turnId });
        backToListening();
      }
    }, SILENCE_INTERVAL_MS);
    silence.unref();

    let expiryTimer: ReturnType<typeof setTimeout> | null = null;
    if (tokenExp != null) {
      const delay = Math.max(0, tokenExp * 1000 - Date.now());
      expiryTimer = setTimeout(() => {
        tokenExpired = true;
        void tick();
      }, delay);
      expiryTimer.unref?.();
    }

    ws.on('pong', () => {
      lastPongAt = now();
    });
    ws.on('close', () => {
      void close('client closed');
    });
    ws.on('error', (err) => {
      log('warn', 'voice ws error', { userId: uid, error: err.message });
      void close('socket error');
    });
    ws.on('message', (data, isBinary) => {
      if (closed) {
        return;
      }
      if (isBinary) {
        onAudio(data as Buffer);
        return;
      }
      onControl(String(data));
    });

    // Providers open lazily; `ready` lands first so the client can show UI.
    // flux opens now anyway: its connect handshake takes ~1s, and a user
    // already mid-utterance would lose that audio if it opened on first
    // audio instead.
    if (!resolveSttChoice()) {
      voiceLogger.warn('provider_disabled', { sessionId, provider: 'stt' });
      send(ws, {
        type: 'error',
        code: 'provider',
        message: 'Speech recognition is disabled',
      });
      ws.close(1011, 'stt-disabled');
      return;
    }
    stt = openStt();
    send(ws, {
      type: 'ready',
      sessionId,
      protocol: VOICE_PROTOCOL,
      resumed,
      lastSeq: seq,
      voices: deps.config.voices,
      mode: currentMode,
      captions: deps.config.captionsDefault,
      remainingSeconds: remaining,
    });
    send(ws, { type: 'state', state: 'listening' });
    metrics.sessionStarted({ transport: 'ws', resumed });
    sessionMetricsStarted = true;
    voiceLogger.info('session_start', { sessionId, tier, resumed, transport: 'ws' });

    closeRef.fn = close;

    async function refreshStartFlags() {
      await loadFlags();
      if (closed) {
        return;
      }
      if (!flagOn('voice.realtime')) {
        voiceLogger.warn('kill_switch', { sessionId, event: 'voice.realtime', scope: 'start' });
        send(ws, { type: 'error', code: 'session', message: 'Voice realtime is disabled' });
        await close('disabled');
        return;
      }
      if (!resolveSttChoice()) {
        voiceLogger.warn('provider_disabled', { sessionId, provider: 'stt' });
        send(ws, {
          type: 'error',
          code: 'provider',
          message: 'Speech recognition is disabled',
        });
        await close('stt-disabled');
      }
    }

    async function tick() {
      if (closed) {
        return;
      }
      if (tokenExpired || (tokenExp != null && Date.now() >= tokenExp * 1000)) {
        send(ws, { type: 'error', code: 'expired', message: 'Voice session expired' });
        await close('token expired');
        return;
      }
      if (deps.checkRevoked && auth.token) {
        const revoked = await deps.checkRevoked(uid, auth.token).catch(() => false);
        if (revoked) {
          send(ws, { type: 'error', code: 'auth', message: 'Authentication revoked' });
          await close('revoked');
          return;
        }
      }
      if (lease) {
        const held = await lease.renew().catch(() => true);
        if (!held || leaseLost) {
          send(ws, { type: 'error', code: 'evicted', message: 'Voice session moved elsewhere' });
          await close('lease lost');
          return;
        }
      }
      if (leaseLost) {
        send(ws, { type: 'error', code: 'evicted', message: 'Voice session moved elsewhere' });
        await close('evicted');
        return;
      }
      await billPeriod();
      if (closed) {
        return;
      }
      const at = now();
      if (state() === 'listening' && at - lastActivityAt >= deps.config.idleTimeoutMs) {
        send(ws, { type: 'error', code: 'timeout', message: 'Voice session timed out' });
        await close('idle');
        return;
      }
      if (at - sessionStartedAt >= deps.config.maxSessionMs) {
        send(ws, { type: 'error', code: 'session', message: 'Voice session time limit reached' });
        await close('max-session');
        return;
      }
      const used = await readUsed();
      const left = remainingSeconds(tier, used, deps.config.tierMinutes);
      if (left <= 0) {
        metrics.capDenied({ tier, reason: 'quota' });
        voiceLogger.warn('cap_denied', { sessionId, tier, reason: 'quota' });
        send(ws, { type: 'error', code: 'cap', message: "You're out of voice time for today" });
        await close('cap');
      }
    }

    /** Bill only active time (mic/TTS activity or provider thinking/speaking). */
    async function billPeriod() {
      const at = now();
      const periodMs = Math.max(0, at - meterAnchor);
      if (periodMs <= 0) {
        return;
      }
      const speakingOrThinking = state() === 'thinking' || state() === 'speaking';
      let activeMs = 0;
      if (speakingOrThinking) {
        activeMs = periodMs;
      } else if (activityVersion !== billedActivityVersion) {
        activeMs = Math.min(
          periodMs,
          Math.max(0, lastActivityAt - meterAnchor) + ACTIVITY_GRACE_MS,
        );
      }
      billedActivityVersion = activityVersion;
      meterAnchor = at;
      pendingBillMs += activeMs;
      const wholeSeconds = Math.floor(pendingBillMs / 1000);
      if (wholeSeconds > 0) {
        pendingBillMs -= wholeSeconds * 1000;
        await charge(wholeSeconds).catch((err) =>
          log('warn', 'voice metering failed', { userId: uid, error: (err as Error).message }),
        );
      }
    }

    function onControl(raw: string) {
      let msg: { type?: string; [key: string]: unknown };
      try {
        msg = JSON.parse(raw);
      } catch {
        return;
      }
      switch (msg.type) {
        case 'start': {
          if (typeof msg.voice === 'string') {
            voice = deps.config.voices.find((v) => v.id === msg.voice);
          }
          if (msg.muted === true) {
            muted = true;
          }
          if (deps.getFlags) {
            void refreshStartFlags();
          }
          if (!stt?.usable) {
            stt = openStt();
          }
          // tts stays lazy: an aura socket idling through the user's speech
          // gets killed by the CF edge, and its first Speak would be lost.
          break;
        }
        case 'mute':
          muted = msg.muted === true;
          break;
        case 'voice-change': {
          if (typeof msg.voice === 'string') {
            const found = deps.config.voices.find((v) => v.id === msg.voice);
            if (found) {
              voice = found;
              send(ws, { type: 'voice-change', voice: found });
            }
          }
          break;
        }
        case 'mode': {
          if (msg.mode === 'hands-free' || msg.mode === 'hold-to-talk') {
            currentMode = msg.mode;
            holding = currentMode !== 'hold-to-talk';
            send(ws, { type: 'mode', mode: currentMode });
          }
          break;
        }
        case 'hold': {
          holding = msg.holding === true;
          break;
        }
        case 'resume': {
          const sid = typeof msg.sessionId === 'string' ? msg.sessionId : sessionId;
          if (sid === sessionId) {
            send(ws, {
              type: 'ready',
              sessionId,
              protocol: VOICE_PROTOCOL,
              resumed: true,
              lastSeq: seq,
              voices: deps.config.voices,
              mode: currentMode,
              captions: deps.config.captionsDefault,
              remainingSeconds: remainingSeconds(tier, usedAtStart, deps.config.tierMinutes),
            });
            send(ws, { type: 'state', state: state() });
          } else {
            send(ws, { type: 'error', code: 'session', message: 'Voice session not found' });
          }
          break;
        }
        case 'playback-drained': {
          // V1 client signals its local playback queue drained. Flip back to
          // listening immediately once the reply stream finished; the timer in
          // the silence interval remains the fallback for older clients.
          if ((state() === 'speaking' || state() === 'thinking') && (llmDoneAt || !abort)) {
            const turnId =
              typeof msg.turnId === 'string' ? msg.turnId : (activeTurnId ?? undefined);
            turnTrace?.mark('drain');
            llmDoneAt = 0;
            voiceLogger.info('playback_drained', { sessionId, turnId, source: 'client' });
            send(ws, { type: 'playback-drained', turnId });
            backToListening();
          }
          break;
        }
        case 'tts-done':
          // Legacy clients report local playback completion; playback is
          // server-side now, so the drain detector owns the handoff.
          break;
        case 'barge-in':
          interrupt({ fromServer: false });
          break;
        case 'tool-confirm': {
          const callId = typeof msg.callId === 'string' ? msg.callId : '';
          const pending = callId ? pendingToolApprovals.get(callId) : undefined;
          if (!pending) {
            break;
          }
          pendingToolApprovals.delete(callId);
          if (msg.approved !== true) {
            pending.resolve(false);
            break;
          }
          const verification = verifyApprovalToken(pending.token, pending.binding);
          pending.resolve(verification.ok);
          break;
        }
        case 'stop':
          void close('client stop');
          break;
        case 'ping':
          send(ws, { type: 'pong' });
          break;
        default:
          break;
      }
    }

    function resolveSttChoice(): { provider: 'flux' | 'nova'; model: string } | null {
      const novaEnabled = flagOn('voice.provider.nova');
      const fluxEnabled = flagOn('voice.provider.flux');
      if (novaSafe) {
        if (novaEnabled) {
          return { provider: 'nova', model: deps.config.sttModel };
        }
        if (fluxEnabled) {
          return { provider: 'flux', model: '@cf/deepgram/flux' };
        }
        return null;
      }
      if (fluxEnabled) {
        return { provider: 'flux', model: deps.config.sttModel };
      }
      if (novaEnabled) {
        return { provider: 'nova', model: '@cf/deepgram/nova-3' };
      }
      return null;
    }

    function sendAudioToStt(chunk: Buffer) {
      if (!stt?.usable) {
        // Same grace as the silence interval: without it a dead socket
        // becomes one CF reconnect per frame, and CF answers with 429s.
        if (now() - sttOpenedAt > 5000) {
          stt = openStt();
        }
        if (!stt?.usable) {
          return;
        }
      }
      stt.sendAudio(chunk);
    }

    function onAudio(chunk: Buffer) {
      lastClientAudio = now();
      lastActivityAt = now();
      activityVersion += 1;
      if (muted) {
        return;
      }
      // Hold-to-talk is enforced server-side: without an active hold the mic
      // audio never reaches STT or the turn buffer.
      if (currentMode === 'hold-to-talk' && !holding) {
        return;
      }
      if (state() !== 'listening') {
        // Feed mic audio to STT while speaking/thinking so Flux can emit
        // start-of-turn for server-side barge-in; keep a short pre-roll so the
        // first words of the new utterance survive the state flip. Client VAD
        // remains primary; this path is gated by config.serverBargeIn !== false.
        if (preRollBytes < MAX_PREROLL_BYTES) {
          preRollPcm.push(chunk);
          preRollBytes += chunk.length;
        }
        sendAudioToStt(chunk);
        return;
      }
      if (turnPcmBytes < MAX_TURN_PCM_BYTES) {
        turnPcm.push(chunk);
        turnPcmBytes += chunk.length;
      }
      sendAudioToStt(chunk);
    }

    function openStt(): FluxStt {
      const choice = resolveSttChoice();
      if (!choice) {
        return {
          sendAudio: () => {},
          close: () => {},
          get usable() {
            return false;
          },
        };
      }
      sttOpenedAt = now();
      activeSttProvider = choice.provider;
      activeNovaSafe = choice.provider === 'nova' && deps.config.sttLanguage !== 'auto';
      const factory = createSttOverride ?? (choice.provider === 'nova' ? openNovaStt : openFluxStt);
      const controller = new AbortController();
      const opts = {
        accountId: deps.cf.accountId,
        token: deps.cf.token,
        model: choice.model,
        language: deps.config.sttLanguage,
        sampleRate: CLIENT_SAMPLE_RATE,
        eotThreshold: deps.config.eotThreshold,
        eotTimeoutMs: deps.config.eotTimeoutMs,
        eagerEotThreshold: deps.config.eagerEotThreshold,
        timeoutMs: deps.config.sttTimeoutMs,
        connectTimeoutMs: deps.config.sttTimeoutMs,
        signal: controller.signal,
        onEvent: (event: { kind: string; text?: string; message?: string }) => {
          if (closed) {
            return;
          }
          if (event.kind === 'error') {
            metrics.providerError(activeSttProvider, 'stt', { tier });
            voiceLogger.warn('provider_error', {
              sessionId,
              tier,
              provider: activeSttProvider,
              stage: 'stt',
            });
            log('warn', 'voice stt error', { userId: uid, error: event.message });
            send(ws, { type: 'error', code: 'provider', message: 'Speech recognition failed' });
            return;
          }
          if (event.kind === 'start-of-turn') {
            handleStartOfTurn();
            return;
          }
          if (event.kind === 'interim' && event.text) {
            if (state() === 'listening') {
              send(ws, {
                type: 'user-transcript',
                text: event.text,
                final: false,
                ...(activeTurnId ? { turnId: activeTurnId } : {}),
              });
            }
            return;
          }
          if (event.kind === 'eager-end-of-turn' && event.text?.trim()) {
            if (state() === 'listening' && !speculative) {
              startSpeculative(event.text.trim());
            }
            return;
          }
          if (event.kind === 'turn-resumed') {
            cancelSpeculative('turn-resumed');
            return;
          }
          if (event.kind === 'end-of-turn' && state() === 'listening' && event.text?.trim()) {
            const pcm = Buffer.concat(turnPcm);
            turnPcm = [];
            turnPcmBytes = 0;
            preRollPcm = [];
            preRollBytes = 0;
            const finalText = event.text.trim();
            let precomputedReply: { text: string; model: string } | undefined;
            if (speculative) {
              if (speculative.text === finalText && speculative.done && speculative.result) {
                precomputedReply = speculative.result;
                voiceLogger.info('eager_commit', {
                  sessionId,
                  turnId: speculative.turnId,
                  tier,
                });
              } else {
                voiceLogger.info('eager_discard', {
                  sessionId,
                  turnId: speculative.turnId,
                  reason: speculative.done ? 'text-mismatch' : 'incomplete',
                });
              }
              speculative.abort.abort();
              speculative = null;
            }
            void beginTurn(finalText, pcm, { precomputedReply });
          }
        },
      };
      return factory(opts as NovaSttOptions);
    }

    function openTts(speaker?: string): AuraTts {
      const epoch = ++ttsEpoch;
      return createTts({
        accountId: deps.cf.accountId,
        token: deps.cf.token,
        model: deps.config.ttsModel,
        speaker,
        timeoutMs: deps.config.ttsTimeoutMs,
        connectTimeoutMs: deps.config.ttsTimeoutMs,
        ...(abort ? { signal: abort.signal } : {}),
        onAudio: (pcm) => {
          if (epoch !== ttsEpoch || closed || turnInterrupted) {
            return;
          }
          if (state() !== 'speaking' || playbackTurnId !== activeTurnId) {
            return;
          }
          lastTtsAudio = now();
          lastActivityAt = now();
          activityVersion += 1;
          turnTtsBytes += pcm.length;
          markFirstAudio();
          ws.send(pcm);
        },
        onError: (message) => {
          metrics.providerError('aura', 'tts', { tier });
          voiceLogger.warn('provider_error', {
            sessionId,
            tier,
            provider: 'aura',
            stage: 'tts',
          });
          log('warn', 'voice tts error', { userId: uid, error: message });
          if (!turnTtsErrorSent && !closed) {
            turnTtsErrorSent = true;
            send(ws, { type: 'error', code: 'provider', message: 'Speech synthesis failed' });
          }
        },
      } as Parameters<typeof createTts>[0]);
    }

    function markFirstAudio() {
      if (!firstAudioMarked) {
        firstAudioMarked = true;
        turnTrace?.mark('first-audio');
      }
    }

    function handleStartOfTurn() {
      if (deps.config.serverBargeIn === false) {
        return;
      }
      if (state() === 'speaking' || state() === 'thinking') {
        interrupt({ fromServer: true });
        return;
      }
      // New utterance while listening: drop stale speculative work and buffer.
      cancelSpeculative('start-of-turn');
      turnPcm = [];
      turnPcmBytes = 0;
      preRollPcm = [];
      preRollBytes = 0;
    }

    function cancelSpeculative(reason: string) {
      if (!speculative) {
        return;
      }
      const spec = speculative;
      speculative = null;
      spec.abort.abort();
      voiceLogger.info('eager_discard', {
        sessionId,
        turnId: spec.turnId,
        reason,
      });
    }

    function startSpeculative(text: string) {
      if (
        !flagOn('voice.provider.opraiz') ||
        flagOn('voice.tools', false) ||
        state() !== 'listening' ||
        !text.trim()
      ) {
        return;
      }
      const specAbort = new AbortController();
      const lang = resolveVoiceLang(deps.config.sttLanguage, text) ?? detectLanguage(text);
      const replyLang = lang !== 'en' ? `\n\nReply in ${lang}.` : '';
      const history: VoiceChatMessage[] = [
        {
          role: 'system',
          content:
            deps.config.voiceStyle +
            replyLang +
            (ctx.instructions ? `\n\nAdditional instructions:\n${ctx.instructions}` : ''),
        },
        ...ctx.turns.map((turn) => ({ role: turn.role, content: turn.text }) as VoiceChatMessage),
        { role: 'user', content: text },
      ];
      const models =
        deps.config.llmModelChain?.filter(Boolean).length > 0
          ? deps.config.llmModelChain.filter(Boolean)
          : [deps.config.llmModel];
      const spec: SpeculativeTurn = {
        turnId: randomUUID(),
        text,
        abort: specAbort,
        done: false,
        result: null,
        error: null,
        promise: Promise.resolve(),
      };
      spec.promise = (async () => {
        for (const model of models) {
          if (specAbort.signal.aborted) {
            return;
          }
          try {
            const full = await chat({
              baseUrl: deps.llm.baseUrl,
              apiKey: deps.llm.apiKey,
              model,
              messages: history,
              maxTokens: deps.config.maxTokens,
              temperature: deps.config.temperature,
              signal: specAbort.signal,
              timeoutMs: deps.config.llmTimeoutMs,
              onDelta: () => {},
            });
            if (specAbort.signal.aborted) {
              return;
            }
            spec.result = { text: full, model };
            spec.done = true;
            return;
          } catch (err) {
            if (specAbort.signal.aborted) {
              return;
            }
            spec.error = err;
            if (isTimeoutError(err)) {
              break;
            }
          }
        }
        spec.done = true;
      })();
      speculative = spec;
      voiceLogger.info('eager_start', { sessionId, turnId: spec.turnId, tier });
    }

    function recordTurnCost() {
      if (turnCostRecorded || !deps.recordTurnCost) {
        return;
      }
      turnCostRecorded = true;
      const llmInputChars =
        ctx.turns.reduce((sum, turn) => sum + turn.text.length, 0) + currentUserText.length;
      const llmOutputChars = spokenSentences.length;
      const llmTokens = Math.max(1, Math.ceil((llmInputChars + llmOutputChars) / 4));
      const entry: Omit<VoiceTurnCost, 'estimatedUsd'> = {
        userId: uid,
        sessionId,
        turnId: activeTurnId ?? randomUUID(),
        conversationId: ctx.conversationId,
        model: turnModel,
        sttProvider: turnSttProvider,
        sttSeconds: Math.round(turnSttSeconds * 100) / 100,
        llmTokens,
        llmProvider: 'opraiz',
        ttsProvider: turnTtsProvider,
        ttsChars: turnTtsChars,
        ttsSeconds: Math.round((turnTtsBytes / (PLAYBACK_SAMPLE_RATE * 2)) * 100) / 100,
        startedAt: turnStartedAt,
        completedAt: now(),
      };
      try {
        void Promise.resolve(deps.recordTurnCost(entry)).catch((err) =>
          log('warn', 'voice cost record failed', { error: (err as Error).message }),
        );
      } catch (err) {
        log('warn', 'voice cost record failed', { error: (err as Error).message });
      }
    }

    function denyPendingToolApprovals() {
      for (const pending of pendingToolApprovals.values()) {
        pending.resolve(false);
      }
      pendingToolApprovals.clear();
    }

    function requestToolApproval(
      callId: string,
      toolName: string,
      args: Record<string, unknown>,
    ): Promise<boolean> {
      const binding = {
        userId: uid,
        toolId: getChatFirstToolIdForToolName(toolName) ?? 'chat',
        toolName,
        input: args,
      };
      let token: string;
      try {
        token = createApprovalToken(binding).token;
      } catch {
        return Promise.resolve(false);
      }
      return new Promise<boolean>((resolve) => {
        const timer = setTimeout(() => {
          pendingToolApprovals.delete(callId);
          resolve(false);
        }, TOOL_APPROVAL_TIMEOUT_MS);
        timer.unref?.();
        pendingToolApprovals.set(callId, {
          binding,
          token,
          resolve: (approved) => {
            clearTimeout(timer);
            pendingToolApprovals.delete(callId);
            resolve(approved);
          },
        });
      });
    }

    function executeToolWithCancel(
      promise: Promise<string>,
      signal: AbortSignal | undefined,
      timeoutMs: number,
    ): Promise<string> {
      return new Promise<string>((resolve, reject) => {
        if (signal?.aborted) {
          reject(new Error('aborted'));
          return;
        }
        let settled = false;
        const finish = (fn: () => void) => {
          if (settled) {
            return;
          }
          settled = true;
          clearTimeout(timer);
          signal?.removeEventListener('abort', onAbort);
          fn();
        };
        const onAbort = () => finish(() => reject(new Error('aborted')));
        const timer = setTimeout(
          () => finish(() => reject(new ProviderTimeoutError('tool'))),
          timeoutMs,
        );
        timer.unref?.();
        signal?.addEventListener('abort', onAbort, { once: true });
        promise.then(
          (value) => finish(() => resolve(value)),
          (err) => finish(() => reject(err)),
        );
      });
    }

    async function beginTurn(
      text: string,
      pcm: Buffer,
      opts?: { precomputedReply?: { text: string; model: string } | null },
    ) {
      const turnId = randomUUID();
      activeTurnId = turnId;
      playbackTurnId = turnId;
      turnInterrupted = false;
      turnCostRecorded = false;
      turnStartedAt = now();
      turnSttSeconds = pcm.length / (CLIENT_SAMPLE_RATE * 2);
      turnSttProvider = activeSttProvider;
      turnTtsChars = 0;
      turnTtsBytes = 0;
      turnTtsProvider = 'aura';
      turnTtsErrorSent = false;
      firstAudioMarked = false;
      auraUsedThisTurn = false;
      preRollPcm = [];
      preRollBytes = 0;
      abort = new AbortController();
      turnTrace = metrics.startTurn({ turnId, labels: { tier } });
      turnTraceFinished = false;
      turnTrace.mark('eot');
      voiceLogger.info('turn_start', { sessionId, turnId, tier });
      box.value = 'thinking';
      send(ws, { type: 'state', state: 'thinking', turnId });

      if (!flagOn('voice.provider.opraiz')) {
        metrics.providerError('opraiz', 'llm', { tier });
        voiceLogger.warn('provider_disabled', {
          sessionId,
          turnId,
          provider: 'opraiz',
          stage: 'llm',
        });
        abort = null;
        send(ws, {
          type: 'error',
          code: 'provider',
          message: 'Voice replies are disabled',
          turnId,
        });
        backToListening();
        return;
      }

      // Language: Nova-3 streams every supported language, so its transcript
      // is authoritative and the ~1s Whisper re-decode is skipped. Flux only
      // streams English and its guess for foreign audio arrives as Latin-script
      // garbage no heuristic can catch, so it keeps the re-decode. Operators
      // serving English-only traffic set `sttLanguage: 'en'` to skip it too.
      const pinnedRaw =
        deps.config.sttLanguage && deps.config.sttLanguage !== 'auto'
          ? (normalizeVoiceLang(deps.config.sttLanguage) ?? deps.config.sttLanguage)
          : undefined;
      const skipDecode =
        deps.config.sttLanguage === 'en' || (activeNovaSafe && text.trim().length > 0);
      const bhashiniEnabled = flagOn('voice.provider.bhashini');
      const whisperEnabled = flagOn('voice.provider.whisper');
      if (pcm.length > 0 && !skipDecode) {
        let decodedText = '';
        let decodedLang = '';
        let usedBhashini = false;
        let bhashiniAttempted = false;
        // Pinned Indic/Urdu turns prefer Bhashini ULCA when configured; Whisper
        // auto-detect mislabels short Urdu/Tamil/Marathi clips.
        try {
          if (bhashiniEnabled && deps.bhashiniStt && pinnedRaw && pinnedRaw !== 'en') {
            bhashiniAttempted = true;
            const bhashini = await withTimeout(
              deps.bhashiniStt({
                audio: encodeWav(pcm, CLIENT_SAMPLE_RATE),
                language: pinnedRaw,
                sampleRate: CLIENT_SAMPLE_RATE,
                signal: abort?.signal,
                timeoutMs: deps.config.sttTimeoutMs,
              }),
              deps.config.sttTimeoutMs,
              'stt',
            );
            if (bhashini.ok && bhashini.text.trim()) {
              decodedText = bhashini.text.trim();
              decodedLang = normalizeVoiceLang(bhashini.language) ?? pinnedRaw;
              usedBhashini = true;
              turnSttProvider = 'bhashini';
            }
          }
          if (!usedBhashini && whisperEnabled) {
            const decoded = await withTimeout(
              whisper({
                accountId: deps.cf.accountId,
                token: deps.cf.token,
                audio: pcm,
                sampleRate: CLIENT_SAMPLE_RATE,
                ...(pinnedRaw && pinnedRaw !== 'en' ? { language: pinnedRaw } : {}),
                signal: abort?.signal,
                timeoutMs: deps.config.sttTimeoutMs,
              } as Parameters<typeof whisper>[0]),
              deps.config.sttTimeoutMs,
              'stt',
            );
            if (decoded && decoded.text) {
              decodedText = decoded.text;
              decodedLang = decoded.language;
              turnSttProvider = 'whisper';
              if (
                !bhashiniAttempted &&
                bhashiniEnabled &&
                deps.bhashiniStt &&
                normalizeVoiceLang(decoded.language) === 'ur'
              ) {
                const bhashini = await withTimeout(
                  deps.bhashiniStt({
                    audio: encodeWav(pcm, CLIENT_SAMPLE_RATE),
                    language: 'ur',
                    sampleRate: CLIENT_SAMPLE_RATE,
                    signal: abort?.signal,
                    timeoutMs: deps.config.sttTimeoutMs,
                  }),
                  deps.config.sttTimeoutMs,
                  'stt',
                );
                if (bhashini.ok && bhashini.text.trim()) {
                  decodedText = bhashini.text.trim();
                  decodedLang = 'ur';
                  turnSttProvider = 'bhashini';
                }
              }
            }
          }
        } catch (err) {
          const timeout = isTimeoutError(err);
          const provider = bhashiniAttempted ? 'bhashini' : 'whisper';
          metrics.providerError(provider, 'stt', { tier });
          voiceLogger.warn('provider_error', {
            sessionId,
            turnId,
            tier,
            provider,
            stage: 'stt',
            timeout,
          });
          log('warn', 'voice stt decode failed', {
            userId: uid,
            error: (err as Error).message,
            timeout,
          });
          if (!closed && !turnInterrupted) {
            send(ws, {
              type: 'error',
              code: timeout ? 'timeout' : 'provider',
              message: 'Speech recognition failed',
              turnId,
            });
          }
        }
        if (decodedText) {
          text = decodedText;
          turnLang = decodedLang;
        } else {
          // Whisper failed: keep the streamed text, but attribute the language
          // so a non-Latin transcript still reaches the client-TTS path.
          turnLang = detectLanguage(text);
        }
      } else if (skipDecode) {
        // The script of the transcript is the best signal available; a pinned
        // language survives inside its own script family.
        turnLang = resolveVoiceLang(deps.config.sttLanguage, text) ?? detectLanguage(text);
      }
      turnTrace?.mark('stt');
      send(ws, { type: 'user-transcript', text, final: true, turnId });
      currentUserText = text;

      const userMessageId = await deps.store.saveTurn({
        userId: uid,
        conversationId: ctx.conversationId,
        parentMessageId: ctx.parentMessageId ?? null,
        role: 'user',
        text,
      });
      if (userMessageId) {
        ctx.parentMessageId = userMessageId;
      }

      spokenSentences = '';
      const splitter = createSentenceSplitter();
      const replyLang = turnLang !== 'en' ? `\n\nReply in ${turnLang}.` : '';
      const history: VoiceChatMessage[] = [
        {
          role: 'system',
          content:
            deps.config.voiceStyle +
            replyLang +
            (ctx.instructions ? `\n\nAdditional instructions:\n${ctx.instructions}` : ''),
        },
        ...ctx.turns.map((turn) => ({ role: turn.role, content: turn.text }) as VoiceChatMessage),
        { role: 'user', content: text },
      ];

      // aura is English-only: non-English turns (and English when aura is
      // killed by flag) go through a bounded ordered synthesis queue so audio
      // is prefetched but emitted in sentence order. Captions still stream.
      const ensureTtsQueue = (): OrderedTtsQueue => {
        if (ttsQueue) {
          return ttsQueue;
        }
        const queueTurnId = turnId;
        ttsQueue = createOrderedTtsQueue({
          concurrency: 2,
          timeoutMs: deps.config.ttsTimeoutMs,
          signal: abort?.signal,
          synthesize: async (sentenceText, lang, synthOpts) => {
            if (closed || turnInterrupted) {
              return null;
            }
            if (deps.synthesize) {
              return withTimeout(
                deps.synthesize(sentenceText, lang, {
                  signal: synthOpts?.signal ?? abort?.signal,
                  timeoutMs: synthOpts?.timeoutMs ?? deps.config.ttsTimeoutMs,
                }),
                deps.config.ttsTimeoutMs,
                'tts',
              );
            }
            if (!flagOn('voice.provider.bhashini') || !deps.bhashiniTts) {
              return null;
            }
            const result = await withTimeout(
              deps.bhashiniTts({
                text: sentenceText,
                language: lang,
                signal: synthOpts?.signal ?? abort?.signal,
                timeoutMs: synthOpts?.timeoutMs ?? deps.config.ttsTimeoutMs,
              }),
              deps.config.ttsTimeoutMs,
              'tts',
            );
            if (!result.ok) {
              throw new Error(result.message);
            }
            return { buffer: result.buffer, mime: result.mime };
          },
          onAudio: (audio) => {
            if (
              closed ||
              turnInterrupted ||
              playbackTurnId !== queueTurnId ||
              activeTurnId !== queueTurnId ||
              state() !== 'speaking'
            ) {
              return;
            }
            const pcm = toPlaybackPcm(audio.buffer);
            if (!pcm) {
              return;
            }
            lastTtsAudio = now();
            lastActivityAt = now();
            activityVersion += 1;
            turnTtsBytes += pcm.length;
            markFirstAudio();
            ws.send(pcm);
          },
          onError: (err) => {
            const timeout = isTimeoutError(err);
            metrics.providerError(turnTtsProvider, 'tts', { tier });
            voiceLogger.warn('provider_error', {
              sessionId,
              turnId,
              tier,
              provider: turnTtsProvider,
              stage: 'tts',
              timeout,
            });
            log('warn', 'voice tts failed', {
              userId: uid,
              lang: turnLang,
              error: (err as Error)?.message,
            });
            if (!turnTtsErrorSent && !closed) {
              turnTtsErrorSent = true;
              send(ws, {
                type: 'error',
                code: timeout ? 'timeout' : 'provider',
                message: 'Speech synthesis failed',
                turnId,
              });
            }
          },
        });
        return ttsQueue;
      };

      const speakSentence = (sentence: string) => {
        spokenSentences += (spokenSentences ? ' ' : '') + sentence;
        turnTtsChars += sentence.length;
        if (state() === 'thinking') {
          box.value = 'speaking';
          send(ws, { type: 'state', state: 'speaking', turnId });
        }
        if (turnLang === 'en' && flagOn('voice.provider.aura')) {
          turnTtsProvider = 'aura';
          auraUsedThisTurn = true;
          if (!tts?.usable) {
            tts = openTts(voice?.id);
          }
          // Intermediate sentences are streamed without Flush; the turn flushes
          // once at stream completion so barge-in cancel clears one buffer.
          tts.speak(sentence, { flush: false });
          return;
        }
        const hasBhashiniTts = flagOn('voice.provider.bhashini') && Boolean(deps.bhashiniTts);
        if (!deps.synthesize && !hasBhashiniTts) {
          if (turnLang === 'en') {
            metrics.providerError('aura', 'tts', { tier });
            voiceLogger.warn('provider_disabled', {
              sessionId,
              turnId,
              provider: 'aura',
              stage: 'tts',
            });
            if (!turnTtsErrorSent && !closed) {
              turnTtsErrorSent = true;
              send(ws, {
                type: 'error',
                code: 'provider',
                message: 'Speech synthesis is disabled',
                turnId,
              });
            }
          }
          return;
        }
        turnTtsProvider = deps.synthesize ? 'ladder' : 'bhashini';
        ensureTtsQueue().push(sentence, turnLang);
      };

      const models =
        deps.config.llmModelChain?.filter(Boolean).length > 0
          ? deps.config.llmModelChain.filter(Boolean)
          : [deps.config.llmModel];
      turnModel = models[0];
      try {
        let full = '';
        let lastError: unknown = null;
        const toolBridge = deps.voiceTools;
        const toolsActive =
          flagOn('voice.tools', false) &&
          Boolean(toolBridge) &&
          (toolBridge?.definitions.length ?? 0) > 0;
        if (toolsActive && toolBridge) {
          const toolPayload: VoiceChatTool[] = toolBridge.definitions.map((definition) => ({
            type: 'function',
            function: {
              name: definition.name,
              ...(definition.description ? { description: definition.description } : {}),
              parameters: definition.parameters ?? { type: 'object', properties: {} },
            },
          }));
          const toolMessages: VoiceChatMessage[] = [...history];
          const allowedToolNames = new Set(toolBridge.definitions.map((d) => d.name));
          let finalText = '';
          let finalRoundStreamed = false;
          for (let round = 0; round < MAX_VOICE_TOOL_ROUNDS; round += 1) {
            if (closed || turnInterrupted) {
              return;
            }
            let content = '';
            let toolCalls: VoiceChatToolCall[] = [];
            let roundError: unknown = null;
            let roundModel = models[0];
            let roundStreamed = false;
            for (const model of models) {
              if (closed || turnInterrupted) {
                return;
              }
              content = '';
              toolCalls = [];
              roundStreamed = false;
              try {
                const modelAbort = abort;
                const chatPromise = chat({
                  baseUrl: deps.llm.baseUrl,
                  apiKey: deps.llm.apiKey,
                  model,
                  messages: toolMessages,
                  tools: toolPayload,
                  maxTokens: deps.config.maxTokens,
                  temperature: deps.config.temperature,
                  signal: modelAbort.signal,
                  timeoutMs: deps.config.llmTimeoutMs,
                  onDelta: (delta) => {
                    if (!delta) {
                      return;
                    }
                    roundStreamed = true;
                    send(ws, {
                      type: 'assistant-transcript',
                      text: delta,
                      delta: true,
                      final: false,
                      turnId,
                    });
                    for (const sentence of splitter.push(delta)) {
                      speakSentence(sentence);
                    }
                  },
                  onToolCalls: (calls) => {
                    toolCalls = calls;
                  },
                });
                let timer: ReturnType<typeof setTimeout> | undefined;
                const timeoutPromise = new Promise<never>((_, reject) => {
                  timer = setTimeout(() => {
                    modelAbort.abort();
                    reject(new ProviderTimeoutError('llm'));
                  }, deps.config.llmTimeoutMs);
                  timer.unref?.();
                });
                const clearTimer = () => {
                  if (timer) {
                    clearTimeout(timer);
                  }
                };
                void chatPromise.then(clearTimer, clearTimer);
                modelAbort.signal.addEventListener('abort', clearTimer, { once: true });
                content = await Promise.race([chatPromise, timeoutPromise]);
                clearTimer();
                roundModel = model;
                roundError = null;
                break;
              } catch (err) {
                roundError = err;
                if (closed || turnInterrupted || isTimeoutError(err)) {
                  throw err;
                }
                voiceLogger.warn('llm_model_failover', {
                  sessionId,
                  turnId,
                  tier,
                  model,
                  provider: 'opraiz',
                });
                log('warn', 'voice llm model failed, trying next', {
                  userId: uid,
                  model,
                  error: (err as Error).message,
                });
              }
            }
            if (roundError) {
              throw roundError;
            }
            turnModel = roundModel;
            if (toolCalls.length === 0) {
              finalText = content;
              finalRoundStreamed = roundStreamed;
              break;
            }
            toolMessages.push({
              role: 'assistant',
              content: content || '',
              tool_calls: toolCalls,
            });
            for (const call of toolCalls) {
              if (closed || turnInterrupted) {
                return;
              }
              const callId = call.id || randomUUID();
              const toolName = call.function?.name || '';
              let args: Record<string, unknown> = {};
              let argError: string | null = null;
              try {
                const parsed: unknown = call.function?.arguments
                  ? JSON.parse(call.function.arguments)
                  : {};
                if (parsed != null && typeof parsed === 'object' && !Array.isArray(parsed)) {
                  args = parsed as Record<string, unknown>;
                } else {
                  argError = 'Tool arguments must be a JSON object.';
                }
              } catch {
                argError = 'Tool arguments were not valid JSON.';
              }
              let resultText = '';
              if (argError || !toolName || !allowedToolNames.has(toolName)) {
                resultText = `Tool call rejected: ${argError || 'unknown tool'}`;
                send(ws, {
                  type: 'tool-call',
                  callId,
                  toolName: toolName || 'unknown',
                  status: 'error',
                  error: resultText,
                  turnId,
                });
              } else {
                const approval = voiceToolApproval(toolName, args);
                let approved = true;
                if (approval) {
                  send(ws, {
                    type: 'tool-call',
                    callId,
                    toolName,
                    status: 'pending-approval',
                    approval: {
                      category: approval.category,
                      reason: approval.reason,
                      ...(approval.allowedDecisions
                        ? { allowedDecisions: approval.allowedDecisions }
                        : {}),
                    },
                    turnId,
                  });
                  approved = await requestToolApproval(callId, toolName, args);
                  if (!approved) {
                    if (!closed && !turnInterrupted) {
                      send(ws, { type: 'tool-call', callId, toolName, status: 'denied', turnId });
                    }
                    resultText = 'The user did not confirm this action.';
                  }
                }
                if (approved) {
                  if (closed || turnInterrupted) {
                    return;
                  }
                  send(ws, { type: 'tool-call', callId, toolName, status: 'running', turnId });
                  try {
                    const raw = await executeToolWithCancel(
                      toolBridge.execute({
                        userId: uid,
                        conversationId: ctx.conversationId,
                        name: toolName,
                        args,
                        signal: abort?.signal,
                      }),
                      abort?.signal,
                      TOOL_EXECUTION_TIMEOUT_MS,
                    );
                    resultText = capToolResult(raw, MAX_VOICE_TOOL_RESULT_CHARS);
                    if (!closed && !turnInterrupted) {
                      send(ws, {
                        type: 'tool-call',
                        callId,
                        toolName,
                        status: 'completed',
                        turnId,
                      });
                    }
                  } catch (err) {
                    if (closed || turnInterrupted) {
                      return;
                    }
                    resultText = `Tool failed: ${(err as Error)?.message || 'unknown error'}`;
                    send(ws, {
                      type: 'tool-call',
                      callId,
                      toolName,
                      status: 'error',
                      error: resultText.slice(0, 300),
                      turnId,
                    });
                  }
                }
              }
              toolMessages.push({ role: 'tool', tool_call_id: callId, content: resultText });
            }
            if (round === MAX_VOICE_TOOL_ROUNDS - 1) {
              finalText = 'Sorry, I could not finish that request.';
            }
          }
          if (finalText && !finalRoundStreamed) {
            // Non-streaming model reply (or fallback text): emit once as a delta.
            send(ws, {
              type: 'assistant-transcript',
              text: finalText,
              delta: true,
              final: false,
              turnId,
            });
            for (const sentence of splitter.push(finalText)) {
              speakSentence(sentence);
            }
          }
          full = finalText;
        } else if (opts?.precomputedReply?.text?.trim()) {
          // Eager-EOT speculative stream already produced the reply; reuse it
          // instead of paying for a second LLM call.
          full = opts.precomputedReply.text;
          turnModel = opts.precomputedReply.model || models[0];
          for (const sentence of splitter.push(full)) {
            speakSentence(sentence);
          }
        } else {
          for (const model of models) {
            if (closed || turnInterrupted) {
              return;
            }
            let emitted = false;
            try {
              const modelAbort = abort;
              const chatPromise = chat({
                baseUrl: deps.llm.baseUrl,
                apiKey: deps.llm.apiKey,
                model,
                messages: history,
                maxTokens: deps.config.maxTokens,
                temperature: deps.config.temperature,
                signal: modelAbort.signal,
                timeoutMs: deps.config.llmTimeoutMs,
                onDelta: (delta) => {
                  emitted = true;
                  send(ws, {
                    type: 'assistant-transcript',
                    text: delta,
                    delta: true,
                    final: false,
                    turnId,
                  });
                  for (const sentence of splitter.push(delta)) {
                    speakSentence(sentence);
                  }
                },
              });
              let timer: ReturnType<typeof setTimeout> | undefined;
              const timeoutPromise = new Promise<never>((_, reject) => {
                timer = setTimeout(() => {
                  modelAbort.abort();
                  reject(new ProviderTimeoutError('llm'));
                }, deps.config.llmTimeoutMs);
                timer.unref?.();
              });
              const clearTimer = () => {
                if (timer) {
                  clearTimeout(timer);
                }
              };
              void chatPromise.then(clearTimer, clearTimer);
              modelAbort.signal.addEventListener('abort', clearTimer, { once: true });
              full = await Promise.race([chatPromise, timeoutPromise]);
              clearTimer();
              turnModel = model;
              lastError = null;
              break;
            } catch (err) {
              lastError = err;
              if (closed || turnInterrupted || emitted || isTimeoutError(err)) {
                throw err;
              }
              voiceLogger.warn('llm_model_failover', {
                sessionId,
                turnId,
                tier,
                model,
                provider: 'opraiz',
              });
              log('warn', 'voice llm model failed, trying next', {
                userId: uid,
                model,
                error: (err as Error).message,
              });
            }
          }
        }
        if (lastError) {
          throw lastError;
        }
        if (closed || turnInterrupted) {
          // The interrupt (or disconnect) already persisted the truncated
          // turn and notified the client; the aborted stream resolves late.
          return;
        }
        turnTrace?.mark('llm');
        // Short replies often arrive as one delta after the splitter's ender
        // regex (no trailing whitespace) — the tail must be spoken too, or
        // the user gets a silent reply.
        const tail = splitter.tail();
        if (tail) {
          speakSentence(tail);
        }
        if (auraUsedThisTurn) {
          tts?.flush?.();
        }
        await finishTurn(full.trim() || spokenSentences.trim());
        // Non-English / ladder audio is synthesized asynchronously; let it
        // drain before the detector starts its post-speech countdown.
        if (ttsQueue) {
          await ttsQueue.flush();
        }
        turnTrace?.mark('tts');
        recordTurnCost();
        voiceLogger.info('turn_reply_done', {
          sessionId,
          turnId,
          tier,
          provider: turnTtsProvider,
          model: turnModel,
        });
        // The drain detector (silence interval / client playback-drained)
        // flips back to listening once the last audio frame has been consumed.
        llmDoneAt = now();
      } catch (err) {
        if (closed || turnInterrupted) {
          return;
        }
        const timeout = isTimeoutError(err);
        metrics.providerError('opraiz', 'llm', { tier });
        voiceLogger.error('provider_error', {
          sessionId,
          turnId,
          tier,
          provider: 'opraiz',
          stage: 'llm',
          timeout,
        });
        log('error', 'voice llm failed', {
          userId: uid,
          error: (err as Error).message,
          timeout,
        });
        if (auraUsedThisTurn) {
          tts?.flush?.();
        }
        await persistAssistant(spokenSentences.trim());
        recordTurnCost();
        send(ws, {
          type: 'error',
          code: timeout ? 'timeout' : 'provider',
          message: timeout ? 'The voice reply timed out' : 'The voice reply failed',
          turnId,
        });
        backToListening();
      } finally {
        abort = null;
      }
    }

    /** Persist the assistant turn and advance the chain anchor. */
    async function finishTurn(text: string) {
      if (!text) {
        return;
      }
      const messageId = await deps.store.saveTurn({
        userId: uid,
        conversationId: ctx.conversationId,
        parentMessageId: ctx.parentMessageId ?? null,
        role: 'assistant',
        text,
      });
      if (messageId) {
        ctx.parentMessageId = messageId;
      }
      ctx.turns.push({ role: 'user', text: currentUserText });
      ctx.turns.push({ role: 'assistant', text });
      if (ctx.turns.length > deps.config.maxContextTurns * 2) {
        ctx.turns.splice(0, ctx.turns.length - deps.config.maxContextTurns * 2);
      }
      currentUserText = '';
      send(ws, {
        type: 'assistant-transcript',
        text,
        final: true,
        delta: false,
        turnId: activeTurnId ?? undefined,
      });
    }

    async function persistAssistant(text: string) {
      if (text) {
        await finishTurn(text);
      }
    }

    /** Client detected speech (or Flux start-of-turn): stop the reply, keep what was said. */
    function interrupt(opts?: { fromServer?: boolean }) {
      if (state() !== 'speaking' && state() !== 'thinking') {
        return;
      }
      const source = opts?.fromServer ? 'server' : 'client';
      metrics.recordBargeIn({ tier, source });
      voiceLogger.info('barge_in', {
        sessionId,
        turnId: activeTurnId ?? undefined,
        tier,
        source,
      });
      // Only persist here when a live stream was cut: a drain-phase interrupt
      // (LLM already finished) would double-save what finishTurn already kept.
      const wasStreaming = abort != null;
      abort?.abort();
      abort = null;
      turnInterrupted = true;
      denyPendingToolApprovals();
      // Drop queued/streaming synthesis and close the aura socket so no stale
      // audio from the aborted turn can leak into the next one.
      ttsQueue?.cancel();
      ttsQueue = null;
      try {
        tts?.cancel?.();
        tts?.close();
      } catch {
        /* already gone */
      }
      tts = null;
      ttsEpoch += 1;
      // Preserve mic pre-roll captured while speaking/thinking as the first
      // words of the new utterance.
      if (preRollBytes > 0) {
        turnPcm = preRollPcm;
        turnPcmBytes = preRollBytes;
        preRollPcm = [];
        preRollBytes = 0;
      }
      llmDoneAt = 0;
      playbackTurnId = null;
      send(ws, { type: 'audio-clear', turnId: activeTurnId ?? undefined });
      const kept = spokenSentences.trim();
      spokenSentences = '';
      if (kept && wasStreaming) {
        send(ws, { type: 'interrupted', text: kept, turnId: activeTurnId ?? undefined });
        void deps.store
          .saveTurn({
            userId: uid,
            conversationId: ctx.conversationId,
            parentMessageId: ctx.parentMessageId ?? null,
            role: 'assistant',
            text: kept,
          })
          .then((messageId) => {
            if (messageId) {
              ctx.parentMessageId = messageId;
            }
            ctx.turns.push({ role: 'user', text: currentUserText });
            ctx.turns.push({ role: 'assistant', text: kept });
            if (ctx.turns.length > deps.config.maxContextTurns * 2) {
              ctx.turns.splice(0, ctx.turns.length - deps.config.maxContextTurns * 2);
            }
            currentUserText = '';
            recordTurnCost();
          });
      } else {
        recordTurnCost();
      }
      backToListening();
    }

    function finishTurnTrace() {
      if (turnTrace && !turnTraceFinished) {
        turnTraceFinished = true;
        const summary = turnTrace.finish();
        voiceLogger.info('turn_complete', {
          sessionId,
          turnId: activeTurnId ?? undefined,
          tier,
          totalMs: summary.totalMs,
        });
      }
      turnTrace = null;
      turnTraceFinished = false;
    }

    function backToListening() {
      box.value = 'listening';
      playbackTurnId = null;
      llmDoneAt = 0;
      send(ws, { type: 'state', state: 'listening', turnId: activeTurnId ?? undefined });
      finishTurnTrace();
    }

    function send(socket: VoiceSocket, message: ServerVoiceMessage) {
      if (!closed) {
        const withSeq = { ...message, seq: (message as { seq?: number }).seq ?? ++seq };
        socket.send(JSON.stringify(withSeq));
      }
    }

    async function close(reason = 'server closing') {
      if (closed) {
        return;
      }
      closed = true;
      if (sessions.get(uid) === closer) {
        sessions.delete(uid);
      }
      clearInterval(heartbeat);
      clearInterval(meter);
      clearInterval(ping);
      clearInterval(silence);
      if (expiryTimer) {
        clearTimeout(expiryTimer);
      }
      cancelSpeculative('close');
      ttsQueue?.cancel();
      ttsQueue = null;
      abort?.abort();
      denyPendingToolApprovals();
      try {
        tts?.cancel?.();
      } catch {
        /* already gone */
      }
      ttsEpoch += 1;
      playbackTurnId = null;
      llmDoneAt = 0;
      preRollPcm = [];
      preRollBytes = 0;
      finishTurnTrace();
      if (sessionMetricsStarted) {
        metrics.sessionEnded();
        sessionMetricsStarted = false;
      }
      voiceLogger.info('session_end', {
        sessionId,
        tier,
        reason,
        durationMs: Math.max(0, now() - sessionStartedAt),
      });
      // Active-time billing: bill the part-interval remainder since the last
      // tick, capped so a restart loop can't double-bill a full interval.
      const at = now();
      const periodMs = Math.max(0, at - meterAnchor);
      const speakingOrThinking = state() === 'thinking' || state() === 'speaking';
      let activeMs = 0;
      if (speakingOrThinking) {
        activeMs = Math.min(periodMs, METER_INTERVAL_SECONDS * 1000);
      } else if (activityVersion !== billedActivityVersion) {
        activeMs = Math.min(
          periodMs,
          Math.min(
            METER_INTERVAL_SECONDS * 1000,
            Math.max(0, lastActivityAt - meterAnchor) + ACTIVITY_GRACE_MS,
          ),
        );
      }
      billedActivityVersion = activityVersion;
      pendingBillMs += activeMs;
      const finalSeconds = Math.ceil(pendingBillMs / 1000);
      pendingBillMs = 0;
      try {
        await withFlushTimeout(
          Promise.resolve(finalSeconds > 0 ? charge(finalSeconds) : undefined),
        );
      } catch {
        /* metering write failure must not block stop */
      }
      if (lease) {
        await withFlushTimeout(Promise.resolve(lease.release())).catch(() => undefined);
      }
      if (deps.sessionRegistry) {
        await withFlushTimeout(Promise.resolve(deps.sessionRegistry.release(uid, sessionId))).catch(
          () => undefined,
        );
      }
      const saveResume =
        reason !== 'cap' &&
        reason !== 'token expired' &&
        reason !== 'revoked' &&
        reason !== 'lease lost' &&
        reason !== 'evicted' &&
        reason !== 'max-session' &&
        reason !== 'replaced' &&
        reason !== 'disabled' &&
        reason !== 'stt-disabled';
      if (saveResume) {
        try {
          await withFlushTimeout(
            Promise.resolve(
              resumeStore.save({
                sessionId,
                userId: uid,
                conversationId: ctx.conversationId,
                turns: ctx.turns,
                instructions: ctx.instructions,
                parentMessageId: ctx.parentMessageId ?? null,
                lastSeq: seq,
                mode: currentMode,
                voice,
                muted,
                expiresAt: Date.now() + RESUME_TTL_MS,
              }),
            ),
          );
        } catch {
          /* resume is best effort */
        }
      }
      try {
        stt?.close();
        tts?.close();
      } catch {
        /* sockets already gone */
      }
      try {
        ws.close(1000, reason);
      } catch {
        /* socket already gone */
      }
    }
  }
}
