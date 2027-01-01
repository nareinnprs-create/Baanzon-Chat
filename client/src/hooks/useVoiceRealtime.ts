import { useCallback, useContext, useEffect, useRef } from 'react';
import { useSetAtom, useAtomValue, useAtom } from 'jotai';
import type {
  RealtimeClientMessage,
  RealtimeServerMessage,
  VoiceErrorCode,
  VoicePendingToolApproval,
  VoiceToolCallState,
} from '~/components/Voice/types';
import {
  appendVoiceTranscriptAtom,
  resetVoiceSessionAtom,
  upsertVoiceTranscriptAtom,
  voiceBargeInAtom,
  voiceCaptionsAtom,
  voiceErrorAtom,
  voiceErrorCodeAtom,
  voiceMicLevelAtom,
  voiceModeAtom,
  voiceMutedAtom,
  voiceOutputLevelAtom,
  voicePendingToolApprovalAtom,
  voiceRemainingSecondsAtom,
  voiceSelectedVoiceAtom,
  voiceStatusAtom,
  voiceToolCallsAtom,
  voiceVoicesAtom,
} from '~/components/Voice/atoms';
import { VOICE_LABELS as L, formatVoiceLabel } from '~/components/Voice/labels';
import { createVoiceActivityDetector } from '~/utils/voice/vad';
import { adoptPrimedContexts } from '~/utils/voice/primeAudio';
import { VOICE_PROTOCOL } from '~/components/Voice/types';
import { ChatContext } from '~/Providers/ChatContext';
import { mapMicError } from '~/utils/voice/devices';
import { useAuthToken } from '~/hooks/AuthContext';

/**
 * Realtime voice session over one WebSocket to `/api/voice/realtime`
 * (protocol `baanzon.voice.v1`).
 *
 * Handshake: `POST /api/voice/session-token` mints a short-lived token (falls
 * back to the auth token); the browser offers `[token, 'baanzon.voice.v1']`
 * and the server echoes only the protocol marker. Mic -> 16 kHz linear16 PCM
 * (capture worklet) upstream; 24 kHz linear16 PCM (playback worklet)
 * downstream. Server JSON frames carry monotonic `seq`; transcript deltas are
 * accumulated per `turnId`. A transient socket close reconnects with bounded
 * backoff+jitter and resumes via `?sid=` + `{type:'resume'}`.
 */

export const CAPTURE_RATE = 16000;
export const PLAYBACK_RATE = 24000;
const CAPTURE_CHUNK = 1600; // 100 ms of samples per upstream frame
/** Ring holds 8 s so a fast server burst never overwrites unsampled audio. */
const PLAYBACK_RING = PLAYBACK_RATE * 8;
const LEVEL_TICK_MS = 100;
const PING_INTERVAL_MS = 20_000;
/** Barge-in needs sustained speech, not a click or a cough. */
const BARGE_IN_MIN_SPEECH_MS = 120;
const SESSION_TOKEN_PATH = '/api/voice/session-token';
const TOKEN_FETCH_TIMEOUT_MS = 8000;
const MAX_RECONNECT_ATTEMPTS = 3;
const RECONNECT_BASE_MS = 300;
const RECONNECT_MAX_MS = 5000;

const CAPTURE_WORKLET = `
class PCMCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.n = 0;
    this.chunk = new Int16Array(${CAPTURE_CHUNK});
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) { return true; }
    for (let i = 0; i < ch.length; i++) {
      let s = Math.round(ch[i] * 32767);
      if (s > 32767) s = 32767; else if (s < -32768) s = -32768;
      this.chunk[this.n++] = s;
      if (this.n === this.chunk.length) {
        this.port.postMessage(this.chunk.slice(0));
        this.n = 0;
      }
    }
    return true;
  }
}
registerProcessor('baanzon-pcm-capture', PCMCapture);
`;

const PLAYBACK_WORKLET = `
class PCMPlayer extends AudioWorkletProcessor {
  constructor() {
    super();
    this.cap = ${PLAYBACK_RING};
    this.q = new Float32Array(this.cap);
    this.r = 0;
    this.w = 0;
    this.len = 0;
    this.playing = false;
    this.acc = 0;
    this.n = 0;
    this.port.onmessage = (e) => {
      if (e.data && e.data.clear) {
        this.r = this.w = this.len = 0;
        this.playing = false;
        this.acc = 0;
        this.n = 0;
        this.port.postMessage({ level: 0 });
        return;
      }
      const pcm = e.data;
      const overflow = this.len + pcm.length - this.cap;
      if (overflow > 0) {
        this.r = (this.r + overflow) % this.cap;
        this.len -= overflow;
      }
      for (let i = 0; i < pcm.length; i++) {
        this.q[(this.w + i) % this.cap] = pcm[i] / 32768;
      }
      this.w = (this.w + pcm.length) % this.cap;
      this.len += pcm.length;
      this.playing = true;
    };
  }
  process(inputs, outputs) {
    const out = outputs[0][0];
    const n = Math.min(out.length, this.len);
    for (let i = 0; i < n; i++) { out[i] = this.q[(this.r + i) % this.cap]; }
    for (let i = n; i < out.length; i++) { out[i] = 0; }
    this.r = (this.r + n) % this.cap;
    this.len -= n;
    // Output level for the orb: RMS over ~1024 samples, posted ~every 40ms.
    for (let i = 0; i < out.length; i++) { this.acc += out[i] * out[i]; }
    this.n += out.length;
    if (this.n >= 1024) {
      const level = Math.min(1, Math.sqrt(this.acc / this.n) * 4);
      this.port.postMessage({ level: Number.isFinite(level) ? level : 0 });
      this.acc = 0;
      this.n = 0;
    }
    if (this.len === 0 && this.playing) {
      this.playing = false;
      this.port.postMessage({ drained: true });
    }
    return true;
  }
}
registerProcessor('baanzon-pcm-player', PCMPlayer);
`;

function workletUrl(code: string): string {
  return URL.createObjectURL(new Blob([code], { type: 'application/javascript' }));
}

function realtimeUrl(cid?: string, sid?: string): string {
  const scheme = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const url = new URL(`${scheme}//${window.location.host}/api/voice/realtime`);
  if (cid) {
    url.searchParams.set('cid', cid);
  }
  if (sid) {
    url.searchParams.set('sid', sid);
  }
  return url.toString();
}

/** Active conversation id from ChatContext or the `/c/:id` route fallback. */
function currentConversationId(contextId?: string | null): string | undefined {
  if (contextId) {
    return contextId;
  }
  if (typeof window === 'undefined') {
    return undefined;
  }
  const match = /^\/c\/([^/?#]+)/.exec(window.location.pathname);
  if (match && match[1] !== 'new') {
    return match[1];
  }
  return undefined;
}

async function fetchVoiceSessionToken(authToken: string): Promise<string | null> {
  if (typeof fetch !== 'function') {
    return null;
  }
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller
    ? setTimeout(() => {
        controller.abort();
      }, TOKEN_FETCH_TIMEOUT_MS)
    : null;
  try {
    const response = await fetch(SESSION_TOKEN_PATH, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: '{}',
      ...(controller ? { signal: controller.signal } : {}),
    });
    if (!response?.ok) {
      return null;
    }
    const data = (await response.json()) as { token?: unknown };
    return typeof data?.token === 'string' && data.token ? data.token : null;
  } catch {
    return null;
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

let transcriptSeq = 0;

export interface VoiceRealtimeHandle {
  end: () => void;
  toggleMuted: () => void;
  setVoice: (id: string) => void;
  /** Hold-to-talk gate: only while held does capture audio leave the browser. */
  setHolding?: (holding: boolean) => void;
  /** Side-effect tool call awaiting explicit confirmation, if any. */
  pendingToolApproval: VoicePendingToolApproval | null;
  /** Latest state per streamed tool call. */
  toolCalls: VoiceToolCallState[];
  /** Explicit approve/reject for a pending tool call; never auto-approved. */
  confirmTool: (callId: string, approved: boolean) => void;
}

/**
 * Best-effort localized spoken prompt; the visible banner is the authoritative
 * control. Spoken yes/no parsing is not performed over the WS lane: the user
 * approves/rejects explicitly with the buttons (or in chat).
 */
function announceToolApproval(toolName: string, reason: string): void {
  try {
    if (
      typeof window === 'undefined' ||
      typeof SpeechSynthesisUtterance === 'undefined' ||
      typeof window.speechSynthesis?.speak !== 'function'
    ) {
      return;
    }
    const readable = toolName.replace(/_/g, ' ');
    const text = formatVoiceLabel('toolApprovalSpoken', { tool: readable, reason });
    const utterance = new SpeechSynthesisUtterance(text);
    window.speechSynthesis.speak(utterance);
  } catch {
    /* optional announcement; never block approval UI */
  }
}

function errorMessageFor(code: VoiceErrorCode, fallback: string | undefined): string {
  switch (code) {
    case 'cap':
      return L.quotaReached;
    case 'auth':
      return L.authRequired;
    case 'expired':
    case 'evicted':
    case 'session':
      return L.connectionLost;
    case 'timeout':
      return fallback || L.connectionLost;
    case 'provider':
    case 'rate':
    case 'server':
    default:
      return fallback || L.errorHint;
  }
}

const TERMINAL_ERROR_CODES: readonly VoiceErrorCode[] = [
  'cap',
  'auth',
  'expired',
  'evicted',
  'session',
];

/** Starts the realtime session on mount and tears it down on unmount. */
export function useVoiceRealtime(onEnd: () => void): VoiceRealtimeHandle {
  const token = useAuthToken();
  const chat = useContext(ChatContext);
  const conversationId = chat?.conversation?.conversationId;
  const conversationIdRef = useRef<string | null>(conversationId ?? null);
  conversationIdRef.current = conversationId ?? null;

  const [selectedVoice, setSelectedVoice] = useAtom(voiceSelectedVoiceAtom);
  const selectedVoiceRef = useRef(selectedVoice);
  selectedVoiceRef.current = selectedVoice;
  const muted = useAtomValue(voiceMutedAtom);
  const status = useAtomValue(voiceStatusAtom);
  const statusRef = useRef(status);
  statusRef.current = status;

  const setStatus = useSetAtom(voiceStatusAtom);
  const setMuted = useSetAtom(voiceMutedAtom);
  const setBargeIn = useSetAtom(voiceBargeInAtom);
  const setMicLevel = useSetAtom(voiceMicLevelAtom);
  const setOutputLevel = useSetAtom(voiceOutputLevelAtom);
  const setMode = useSetAtom(voiceModeAtom);
  const setError = useSetAtom(voiceErrorAtom);
  const setErrorCode = useSetAtom(voiceErrorCodeAtom);
  const setVoices = useSetAtom(voiceVoicesAtom);
  const setRemaining = useSetAtom(voiceRemainingSecondsAtom);
  const setCaptions = useSetAtom(voiceCaptionsAtom);
  const appendTranscript = useSetAtom(appendVoiceTranscriptAtom);
  const upsertTranscript = useSetAtom(upsertVoiceTranscriptAtom);
  const setToolCalls = useSetAtom(voiceToolCallsAtom);
  const setPendingToolApproval = useSetAtom(voicePendingToolApprovalAtom);
  const pendingToolApproval = useAtomValue(voicePendingToolApprovalAtom);
  const toolCalls = useAtomValue(voiceToolCallsAtom);
  const reset = useSetAtom(resetVoiceSessionAtom);

  const mutedRef = useRef(false);
  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);
  const holdingRef = useRef(true);
  const modeRef = useRef<'hands-free' | 'hold-to-talk'>('hands-free');

  const handleEnd = useRef(onEnd);
  handleEnd.current = onEnd;

  // Mutable graph handles; React state only drives what the panel renders.
  const refs = useRef<{
    ws?: WebSocket;
    captureCtx?: AudioContext;
    playbackCtx?: AudioContext;
    playbackNode?: AudioWorkletNode;
    stream?: MediaStream;
    analyser?: AnalyserNode;
    levelBuf?: Float32Array<ArrayBuffer>;
    tick?: number;
    ping?: number;
    vad?: ReturnType<typeof createVoiceActivityDetector>;
    ended: boolean;
    unbound: Array<() => void>;
    /** Reply audio that arrived before the player existed; flushed on mount. */
    pendingAudio: ArrayBuffer[];
    micStarted: boolean;
    sessionId?: string;
    lastSeq: number;
    reconnectAttempts: number;
    reconnectTimer?: ReturnType<typeof setTimeout>;
    terminalError: boolean;
    serverState: 'listening' | 'thinking' | 'speaking' | null;
    activeTurnId?: string;
    /** Accumulated delta text per assistant turnId (or `stream`). */
    assistantText: Map<string, string>;
    /** One `resume` frame per reconnected socket, after `ready`. */
    resumeSent: boolean;
  }>({
    ended: true,
    unbound: [],
    pendingAudio: [],
    micStarted: false,
    lastSeq: 0,
    reconnectAttempts: 0,
    terminalError: false,
    serverState: null,
    assistantText: new Map(),
    resumeSent: false,
  });

  const clearPlayback = useCallback(() => {
    const r = refs.current;
    r.pendingAudio = [];
    r.playbackNode?.port.postMessage({ clear: true });
    setOutputLevel(0);
  }, [setOutputLevel]);

  const teardown = useCallback(() => {
    const r = refs.current;
    if (r.ended) {
      return;
    }
    r.ended = true;
    if (r.reconnectTimer) {
      clearTimeout(r.reconnectTimer);
      r.reconnectTimer = undefined;
    }
    if (r.tick) {
      clearInterval(r.tick);
      r.tick = undefined;
    }
    if (r.ping) {
      clearInterval(r.ping);
      r.ping = undefined;
    }
    for (const fn of r.unbound) {
      try {
        fn();
      } catch {
        /* node already gone */
      }
    }
    r.unbound = [];
    const ws = r.ws;
    r.ws = undefined;
    try {
      ws?.close(1000, 'client end');
    } catch {
      /* socket gone */
    }
    void r.captureCtx?.close().catch(() => undefined);
    void r.playbackCtx?.close().catch(() => undefined);
    r.stream?.getTracks().forEach((t) => t.stop());
    r.stream = undefined;
    r.captureCtx = undefined;
    r.playbackCtx = undefined;
    r.playbackNode = undefined;
    r.analyser = undefined;
    r.levelBuf = undefined;
    r.vad = undefined;
    r.pendingAudio = [];
    r.micStarted = false;
    r.sessionId = undefined;
    r.lastSeq = 0;
    r.reconnectAttempts = 0;
    r.terminalError = false;
    r.serverState = null;
    r.activeTurnId = undefined;
    r.assistantText.clear();
    r.resumeSent = false;
    setPendingToolApproval(null);
    setOutputLevel(0);
    setMicLevel(0);
  }, [setMicLevel, setOutputLevel, setPendingToolApproval]);

  const end = useCallback(() => {
    teardown();
    reset();
    handleEnd.current();
  }, [teardown, reset]);

  const toggleMuted = useCallback(() => {
    if (refs.current.ended) {
      return;
    }
    setMuted((prev) => {
      const next = !prev;
      const ws = refs.current.ws;
      if (ws?.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'mute', muted: next } satisfies RealtimeClientMessage));
      }
      setStatus(next ? 'muted' : 'listening');
      return next;
    });
  }, [setStatus, setMuted]);

  const setVoice = useCallback(
    (id: string) => {
      setSelectedVoice(id);
      const ws = refs.current.ws;
      if (!refs.current.ended && ws?.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify({ type: 'voice-change', voice: id } satisfies RealtimeClientMessage),
        );
      }
    },
    [setSelectedVoice],
  );

  const setHolding = useCallback((holding: boolean) => {
    holdingRef.current = holding;
    const ws = refs.current.ws;
    if (!refs.current.ended && ws?.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'hold', holding } satisfies RealtimeClientMessage));
    }
  }, []);

  const confirmTool = useCallback(
    (callId: string, approved: boolean) => {
      const ws = refs.current.ws;
      if (!refs.current.ended && ws?.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify({
            type: 'tool-confirm',
            callId,
            approved,
          } satisfies RealtimeClientMessage),
        );
      }
      setPendingToolApproval((prev) => (prev?.callId === callId ? null : prev));
    },
    [setPendingToolApproval],
  );

  useEffect(() => {
    if (!token) {
      setErrorCode('auth');
      setError(L.authRequired);
      setStatus('error');
      return;
    }
    const authToken = token;
    let cancelled = false;
    const r = refs.current;
    r.ended = false;
    r.unbound = [];
    r.pendingAudio = [];
    r.micStarted = false;
    r.sessionId = undefined;
    r.lastSeq = 0;
    r.reconnectAttempts = 0;
    r.reconnectTimer = undefined;
    r.terminalError = false;
    r.serverState = null;
    r.activeTurnId = undefined;
    r.assistantText = new Map();
    r.resumeSent = false;
    holdingRef.current = true;
    reset();
    setStatus('connecting');

    const send = (message: RealtimeClientMessage) => {
      const socket = refs.current.ws;
      if (socket && socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify(message));
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden' && !r.ended) {
        // Release mic/socket when the PWA is backgrounded; overlay stays open
        // so the user can explicitly reconnect on return.
        teardown();
        setStatus('idle');
      }
    };
    const handleOffline = () => {
      if (r.ended) {
        return;
      }
      teardown();
      setErrorCode('server');
      setError(L.offlineError);
      setStatus('offline');
    };
    const handleUnload = () => teardown();
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('beforeunload', handleUnload);
    window.addEventListener('pagehide', handleUnload);
    r.unbound.push(() => document.removeEventListener('visibilitychange', handleVisibility));
    r.unbound.push(() => window.removeEventListener('offline', handleOffline));
    r.unbound.push(() => window.removeEventListener('beforeunload', handleUnload));
    r.unbound.push(() => window.removeEventListener('pagehide', handleUnload));

    function scheduleReconnect() {
      if (cancelled || r.ended || r.terminalError) {
        return;
      }
      if (r.reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
        setErrorCode('server');
        setError(L.connectionLost);
        setStatus('error');
        teardown();
        return;
      }
      const attempt = r.reconnectAttempts;
      r.reconnectAttempts += 1;
      const delay =
        Math.min(RECONNECT_MAX_MS, RECONNECT_BASE_MS * 2 ** attempt) +
        Math.floor(Math.random() * 150);
      setStatus('connecting');
      r.reconnectTimer = setTimeout(() => {
        r.reconnectTimer = undefined;
        if (cancelled || r.ended || r.terminalError) {
          return;
        }
        void connect();
      }, delay);
    }

    function handleServerMessage(msg: RealtimeServerMessage) {
      if (typeof msg.seq === 'number' && msg.seq > r.lastSeq) {
        r.lastSeq = msg.seq;
      }
      switch (msg.type) {
        case 'ready': {
          r.sessionId = msg.sessionId;
          if (msg.resumed) {
            r.lastSeq = Math.max(r.lastSeq, msg.lastSeq ?? 0, msg.seq ?? 0);
          } else {
            r.lastSeq = Math.max(msg.lastSeq ?? 0, msg.seq ?? 0);
          }
          r.reconnectAttempts = 0;
          r.terminalError = false;
          setErrorCode(null);
          setError(null);
          setVoices(msg.voices);
          setRemaining(msg.remainingSeconds);
          setCaptions(msg.captions);
          setMode(msg.mode);
          modeRef.current = msg.mode;
          holdingRef.current = msg.mode !== 'hold-to-talk';
          if (!r.micStarted) {
            void startMic();
          }
          if (!msg.resumed) {
            send({ type: 'start', voice: selectedVoiceRef.current ?? undefined });
          } else if (!r.resumeSent) {
            // Server restored the snapshot from `?sid=`; acknowledge with the
            // protocol resume frame carrying the last seen sequence.
            r.resumeSent = true;
            send({ type: 'resume', sessionId: msg.sessionId, lastSeq: r.lastSeq });
          }
          return;
        }
        case 'state': {
          r.serverState = msg.state;
          if (msg.turnId) {
            r.activeTurnId = msg.turnId;
          }
          if (msg.state === 'listening') {
            setBargeIn(false);
            r.activeTurnId = undefined;
            setPendingToolApproval(null);
          }
          // The playback drain flips speaking → listening itself; a server
          // 'listening' while audio is still queued is only advisory.
          setStatus((prev) =>
            prev === 'speaking' && msg.state === 'listening' ? prev : msg.state,
          );
          return;
        }
        case 'user-transcript': {
          const id = msg.turnId ? `u-${msg.turnId}` : 'u-interim';
          upsertTranscript({
            id,
            role: 'user',
            text: msg.text,
            final: msg.final,
            at: Date.now(),
          });
          return;
        }
        case 'assistant-transcript': {
          const key = msg.turnId ?? 'stream';
          if (msg.delta === true) {
            const next = (r.assistantText.get(key) ?? '') + msg.text;
            r.assistantText.set(key, next);
            upsertTranscript({
              id: msg.turnId ? `a-${msg.turnId}` : 'a-stream',
              role: 'assistant',
              text: next,
              final: false,
              at: Date.now(),
            });
            return;
          }
          if (msg.final === true) {
            let id: string;
            if (msg.turnId) {
              id = `a-${msg.turnId}`;
            } else if (r.assistantText.has('stream')) {
              id = 'a-stream';
            } else {
              id = `a${++transcriptSeq}`;
            }
            upsertTranscript({
              id,
              role: 'assistant',
              text: msg.text,
              final: true,
              at: Date.now(),
            });
            r.assistantText.delete(key);
            return;
          }
          if (msg.final === false) {
            const id = msg.turnId ? `a-${msg.turnId}` : 'a-stream';
            r.assistantText.set(key, msg.text);
            upsertTranscript({
              id,
              role: 'assistant',
              text: msg.text,
              final: false,
              at: Date.now(),
            });
            return;
          }
          // Backward compatibility: legacy full-only frames (no delta/final).
          if (msg.turnId) {
            upsertTranscript({
              id: `a-${msg.turnId}`,
              role: 'assistant',
              text: msg.text,
              final: true,
              at: Date.now(),
            });
          } else {
            appendTranscript({
              id: `a${++transcriptSeq}`,
              role: 'assistant',
              text: msg.text,
              final: true,
              at: Date.now(),
            });
          }
          return;
        }
        case 'interrupted': {
          const key = msg.turnId ?? 'stream';
          const existing = r.assistantText.get(key);
          let id: string;
          if (msg.turnId) {
            id = `a-${msg.turnId}`;
          } else if (r.assistantText.has('stream')) {
            id = 'a-stream';
          } else {
            id = `a${++transcriptSeq}`;
          }
          upsertTranscript({
            id,
            role: 'assistant',
            text: msg.text || existing || '',
            final: true,
            interrupted: true,
            at: Date.now(),
          });
          r.assistantText.delete(key);
          setPendingToolApproval(null);
          return;
        }
        case 'audio-clear': {
          clearPlayback();
          setBargeIn(true);
          setPendingToolApproval(null);
          return;
        }
        case 'playback-drained': {
          r.serverState = 'listening';
          r.activeTurnId = undefined;
          setOutputLevel(0);
          setBargeIn(false);
          setPendingToolApproval(null);
          setStatus((prev) => (prev === 'speaking' ? 'listening' : prev));
          return;
        }
        case 'tool-call': {
          const state: VoiceToolCallState = {
            callId: msg.callId,
            toolName: msg.toolName,
            status: msg.status,
            ...(msg.approval ? { approval: msg.approval } : {}),
            ...(msg.error ? { error: msg.error } : {}),
            ...(msg.turnId ? { turnId: msg.turnId } : {}),
            updatedAt: Date.now(),
          };
          setToolCalls((prev) => {
            const index = prev.findIndex((entry) => entry.callId === msg.callId);
            if (index === -1) {
              return [...prev, state];
            }
            const next = prev.slice();
            next[index] = state;
            return next;
          });
          if (msg.status === 'pending-approval' && msg.approval) {
            setPendingToolApproval({
              callId: msg.callId,
              toolName: msg.toolName,
              approval: msg.approval,
              ...(msg.turnId ? { turnId: msg.turnId } : {}),
            });
            announceToolApproval(msg.toolName, msg.approval.reason);
          } else {
            setPendingToolApproval((prev) => (prev?.callId === msg.callId ? null : prev));
          }
          return;
        }
        case 'voice-change': {
          setSelectedVoice(msg.voice.id);
          setVoices((prev) =>
            prev.some((entry) => entry.id === msg.voice.id)
              ? prev.map((entry) => (entry.id === msg.voice.id ? msg.voice : entry))
              : [...prev, msg.voice],
          );
          return;
        }
        case 'mode': {
          setMode(msg.mode);
          modeRef.current = msg.mode;
          holdingRef.current = msg.mode !== 'hold-to-talk';
          return;
        }
        case 'pong':
          return;
        case 'error': {
          const code = msg.code;
          setErrorCode(code);
          setPendingToolApproval(null);
          if (TERMINAL_ERROR_CODES.includes(code)) {
            r.terminalError = true;
            setError(errorMessageFor(code, msg.message));
            setStatus('error');
            teardown();
          } else {
            setError(errorMessageFor(code, msg.message));
            setStatus('error');
          }
          return;
        }
        default:
          return;
      }
    }

    async function startMic() {
      if (r.micStarted) {
        return;
      }
      r.micStarted = true;
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        });
        if (cancelled || r.ended) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        r.stream = stream;
        // Contexts were primed inside the mic tap where possible; creating
        // them here (after getUserMedia) would be outside the gesture, which
        // leaves them suspended and the reply silent on mobile.
        const pair = adoptPrimedContexts(CAPTURE_RATE, PLAYBACK_RATE);
        const ctx = pair.capture;
        r.captureCtx = ctx;
        await ctx.audioWorklet.addModule(workletUrl(CAPTURE_WORKLET));
        const node = new AudioWorkletNode(ctx, 'baanzon-pcm-capture');
        node.port.onmessage = (e: MessageEvent) => {
          const socket = refs.current.ws;
          if (
            !refs.current.ended &&
            socket &&
            socket.readyState === WebSocket.OPEN &&
            !mutedRef.current &&
            (modeRef.current !== 'hold-to-talk' || holdingRef.current)
          ) {
            socket.send(e.data as ArrayBuffer);
          }
        };
        const source = ctx.createMediaStreamSource(stream);
        source.connect(node); // never to destination: no local echo
        r.unbound.push(() => {
          node.port.onmessage = null;
          node.disconnect();
          source.disconnect();
        });

        // Reply playback graph: 24 kHz linear16 with a ring buffer.
        const pctx = pair.playback;
        r.playbackCtx = pctx;
        await pctx.audioWorklet.addModule(workletUrl(PLAYBACK_WORKLET));
        const pnode = new AudioWorkletNode(pctx, 'baanzon-pcm-player');
        pnode.connect(pctx.destination);
        pnode.port.onmessage = (e: MessageEvent) => {
          if (typeof e.data?.level === 'number') {
            setOutputLevel(Math.min(1, Math.max(0, e.data.level)));
            return;
          }
          // Queue drained: hand control back to the user and ack the server
          // when it still believes it is speaking.
          if (e.data?.drained) {
            setOutputLevel(0);
            if (refs.current.serverState === 'speaking') {
              send({ type: 'playback-drained', turnId: refs.current.activeTurnId });
            }
            refs.current.serverState = 'listening';
            refs.current.activeTurnId = undefined;
            setStatus((prev) => (prev === 'speaking' ? 'listening' : prev));
            setBargeIn(false);
          }
        };
        r.playbackNode = pnode;
        r.unbound.push(() => {
          pnode.port.onmessage = null;
          pnode.disconnect();
        });
        // Audio that arrived before the player existed is flushed now.
        for (const buffer of r.pendingAudio.splice(0)) {
          pnode.port.postMessage(new Int16Array(buffer));
        }

        // Priming can be absent (overlay opened outside a tap): any context
        // still suspended resumes on the first tap anywhere in the document -
        // resume() must run inside the gesture itself.
        if (ctx.state !== 'running' || pctx.state !== 'running') {
          const resumeAll = () => {
            void refs.current.captureCtx?.resume().catch(() => undefined);
            void refs.current.playbackCtx?.resume().catch(() => undefined);
          };
          document.addEventListener('pointerdown', resumeAll, { once: true });
          r.unbound.push(() => document.removeEventListener('pointerdown', resumeAll));
        }

        // Level meter + barge-in VAD run off the same capture context.
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 2048;
        source.connect(analyser);
        r.analyser = analyser;
        r.levelBuf = new Float32Array(analyser.fftSize) as Float32Array<ArrayBuffer>;
        r.vad = createVoiceActivityDetector({ minSpeechMs: BARGE_IN_MIN_SPEECH_MS });

        setStatus('listening');

        r.tick = window.setInterval(() => {
          const a = refs.current.analyser;
          const buf = refs.current.levelBuf;
          if (!a || !buf) {
            return;
          }
          a.getFloatTimeDomainData(buf);
          let sum = 0;
          for (let i = 0; i < buf.length; i++) {
            sum += buf[i] * buf[i];
          }
          const level = Math.sqrt(sum / buf.length);
          setMicLevel(Math.min(1, level * 4));
          // Barge-in side effects stay outside the setStatus updater so React
          // strict/double invocation can never send duplicate frames.
          if (statusRef.current === 'speaking') {
            const event = refs.current.vad?.push(level);
            if (event === 'speech-start') {
              send({ type: 'barge-in' });
              clearPlayback();
              setBargeIn(true);
            }
          }
        }, LEVEL_TICK_MS);
      } catch (err) {
        const code = mapMicError(err);
        let message = L.micUnavailable;
        if (code === 'denied') {
          message = L.micPermissionDenied;
        } else if (code === 'inUse') {
          message = L.micInUse;
        } else if (code === 'overconstrained') {
          message = L.micOverconstrained;
        }
        setErrorCode(null);
        setError(message);
        setStatus('error');
        teardown();
        return;
      }
      const handleTrackEnded = () => {
        if (cancelled || refs.current.ended) {
          return;
        }
        teardown();
        setErrorCode(null);
        setError(L.micDisconnected);
        setStatus('error');
      };
      refs.current.stream?.getTracks().forEach((track) => {
        try {
          if (typeof track.addEventListener === 'function') {
            track.addEventListener('ended', handleTrackEnded);
          }
        } catch {
          /* older track implementations */
        }
      });
      refs.current.unbound.push(() => {
        refs.current.stream?.getTracks().forEach((track) => {
          try {
            if (typeof track.removeEventListener === 'function') {
              track.removeEventListener('ended', handleTrackEnded);
            }
          } catch {
            /* already released */
          }
        });
      });
    }

    async function connect() {
      if (cancelled || r.ended) {
        return;
      }
      const shortToken = await fetchVoiceSessionToken(authToken);
      if (cancelled || r.ended) {
        return;
      }
      const voiceToken = shortToken ?? authToken;
      if (!voiceToken) {
        setErrorCode('auth');
        setError(L.authRequired);
        setStatus('error');
        teardown();
        return;
      }
      const cid = currentConversationId(conversationIdRef.current);
      const url = realtimeUrl(cid, r.sessionId);
      let ws: WebSocket;
      try {
        ws = new WebSocket(url, [voiceToken, VOICE_PROTOCOL]);
      } catch {
        setErrorCode('server');
        setError(L.connectionFailed);
        setStatus('error');
        teardown();
        return;
      }
      ws.binaryType = 'arraybuffer';
      r.ws = ws;
      r.resumeSent = false;

      ws.onclose = () => {
        if (cancelled || r.ended || refs.current.ws !== ws) {
          return;
        }
        r.ws = undefined;
        setPendingToolApproval(null);
        if (r.terminalError) {
          return;
        }
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          setErrorCode('server');
          setError(L.offlineError);
          setStatus('offline');
          teardown();
          return;
        }
        scheduleReconnect();
      };

      ws.onerror = () => {
        if (cancelled || r.ended || refs.current.ws !== ws) {
          return;
        }
        // Do not tear down here: onclose schedules reconnect; if it never
        // arrives the overlay still shows Retry/Close with this error.
        setErrorCode('server');
        setError(L.connectionFailed);
        setStatus('error');
      };

      ws.onmessage = (event: MessageEvent) => {
        if (refs.current.ws !== ws) {
          return;
        }
        if (typeof event.data === 'string') {
          let msg: RealtimeServerMessage;
          try {
            msg = JSON.parse(event.data) as RealtimeServerMessage;
          } catch {
            return;
          }
          handleServerMessage(msg);
          return;
        }
        // Binary: reply audio. The player drains it and reports when done.
        const node = refs.current.playbackNode;
        if (node) {
          node.port.postMessage(new Int16Array(event.data as ArrayBuffer));
        } else {
          // Player not mounted yet (slow worklet load): hold recent audio
          // instead of dropping the reply. Same budget as the player ring.
          const pending = refs.current.pendingAudio;
          pending.push(event.data as ArrayBuffer);
          let bytes = pending.reduce((sum, b) => sum + b.byteLength, 0);
          while (bytes > PLAYBACK_RING * 2 && pending.length > 0) {
            bytes -= pending.shift()?.byteLength ?? 0;
          }
        }
      };
    }

    r.ping = window.setInterval(() => send({ type: 'ping' }), PING_INTERVAL_MS);
    void connect();

    return () => {
      cancelled = true;
      teardown();
    };
    // One session per mount: the socket and mic graph are established once and
    // `selectedVoice` binds at `ready` by design (the server binds it there).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  return {
    end,
    toggleMuted,
    setVoice,
    setHolding,
    confirmTool,
    pendingToolApproval,
    toolCalls,
  };
}

export default useVoiceRealtime;
