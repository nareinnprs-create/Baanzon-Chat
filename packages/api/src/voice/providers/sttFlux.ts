import WebSocket from 'ws';

/**
 * Streaming STT adapter for @cf/deepgram/flux (conversational, native
 * end-of-turn). Input: raw signed little-endian 16-bit PCM. Output: JSON
 * events (`Update` → interim, `EagerEndOfTurn`/`TurnResumed`/`StartOfTurn`
 * → fast-turn signals, `EndOfTurn` → turn complete).
 */
export type FluxEvent =
  | { kind: 'start-of-turn' }
  | { kind: 'interim'; text: string }
  | { kind: 'eager-end-of-turn'; text: string }
  | { kind: 'turn-resumed' }
  | { kind: 'end-of-turn'; text: string }
  | { kind: 'error'; message: string };

export interface FluxStt {
  sendAudio(chunk: Buffer): void;
  close(): void;
  /** False once the socket errored or closed; callers reopen lazily. */
  readonly usable: boolean;
}

/** Pure parser, exported for specs. */
export function parseFluxMessage(data: string): FluxEvent | null {
  let msg: { event?: string; transcript?: string };
  try {
    msg = JSON.parse(data);
  } catch {
    return null;
  }
  switch (msg.event) {
    case 'StartOfTurn':
      return { kind: 'start-of-turn' };
    case 'Update':
      return { kind: 'interim', text: msg.transcript ?? '' };
    case 'EagerEndOfTurn':
      return { kind: 'eager-end-of-turn', text: msg.transcript ?? '' };
    case 'TurnResumed':
      return { kind: 'turn-resumed' };
    case 'EndOfTurn':
      return { kind: 'end-of-turn', text: msg.transcript ?? '' };
    default:
      // KeepAlives and unknown frames: nothing to act on.
      return null;
  }
}

export interface FluxSttOptions {
  accountId: string;
  token: string;
  model?: string;
  sampleRate?: number;
  eotThreshold?: number;
  eotTimeoutMs?: number;
  /** Eager end-of-turn confidence; omitted = eager triggering off (v1 default). */
  eagerEotThreshold?: number;
  /** Abort a stuck connect handshake (default 10s). */
  connectTimeoutMs?: number;
  signal?: AbortSignal;
  onEvent: (event: FluxEvent) => void;
}

export function openFluxStt(opts: FluxSttOptions): FluxStt {
  const model = opts.model || '@cf/deepgram/flux';
  const url =
    `wss://api.cloudflare.com/client/v4/accounts/${opts.accountId}/ai/run/${model}` +
    `?encoding=linear16&sample_rate=${opts.sampleRate || 16000}` +
    `&eot_threshold=${opts.eotThreshold ?? 0.7}&eot_timeout_ms=${opts.eotTimeoutMs ?? 2500}` +
    (opts.eagerEotThreshold != null ? `&eager_eot_threshold=${opts.eagerEotThreshold}` : '');
  const ws = new WebSocket(url, { headers: { Authorization: `Bearer ${opts.token}` } });
  let usable = true;
  let opened = false;
  let closedByUs = false;
  let reportedError = false;
  let connectTimer: ReturnType<typeof setTimeout> | null = null;

  const clearTimer = () => {
    if (connectTimer) {
      clearTimeout(connectTimer);
      connectTimer = null;
    }
  };
  const cleanup = () => {
    clearTimer();
    opts.signal?.removeEventListener('abort', onAbort);
  };
  const fail = (message: string) => {
    usable = false;
    cleanup();
    if (!reportedError) {
      reportedError = true;
      opts.onEvent({ kind: 'error', message });
    }
  };
  const onAbort = () => {
    fail('Flux STT aborted');
    try {
      ws.close();
    } catch {
      /* already gone */
    }
  };
  if (opts.signal?.aborted) {
    queueMicrotask(onAbort);
  } else {
    opts.signal?.addEventListener('abort', onAbort, { once: true });
    connectTimer = setTimeout(() => {
      if (!opened) {
        fail('Flux STT connection timed out');
        try {
          ws.close();
        } catch {
          /* already gone */
        }
      }
    }, opts.connectTimeoutMs ?? 10_000);
    connectTimer.unref?.();
  }

  ws.on('open', () => {
    opened = true;
    clearTimer();
  });
  ws.on('message', (data, isBinary) => {
    if (isBinary) {
      return;
    }
    const event = parseFluxMessage(String(data));
    if (event) {
      opts.onEvent(event);
    }
  });
  ws.on('error', (err) => {
    fail(err.message);
  });
  ws.on('close', () => {
    usable = false;
    cleanup();
    if (!opened && !closedByUs && !reportedError) {
      reportedError = true;
      opts.onEvent({ kind: 'error', message: 'Flux STT connection closed before open' });
    }
  });
  return {
    sendAudio: (chunk) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(chunk);
      }
    },
    close: () => {
      closedByUs = true;
      usable = false;
      cleanup();
      try {
        ws.close();
      } catch {
        /* already gone */
      }
    },
    get usable() {
      return usable && ws.readyState === WebSocket.OPEN;
    },
  };
}
