import WebSocket from 'ws';

/**
 * Streaming TTS adapter for @cf/deepgram/aura. One WebSocket per voice
 * session: sentences are spoken as they arrive (`Speak` + `Flush` per
 * sentence) and raw linear16 PCM frames come back as binary messages.
 * Verified against the live CF endpoint: WS output is raw PCM16 (~24kHz),
 * not MP3.
 */
export interface AuraSpeakOptions {
  /** Send Flush after this Speak (default true). Pass false to stream text and flush explicitly. */
  flush?: boolean;
}

export interface AuraTts {
  speak(text: string, opts?: AuraSpeakOptions): void;
  flush(): void;
  /** Drops queued/buffered speech for the current turn and ignores stale audio until the next speak. */
  cancel?(): void;
  close(): void;
  readonly usable: boolean;
}

export function openAuraTts(opts: {
  accountId: string;
  token: string;
  model?: string;
  speaker?: string;
  /** Abort a stuck connect handshake (default 10s). */
  connectTimeoutMs?: number;
  signal?: AbortSignal;
  onAudio: (pcm: Buffer) => void;
  onError: (message: string) => void;
}): AuraTts {
  const model = opts.model || '@cf/deepgram/aura-1';
  const url = `wss://api.cloudflare.com/client/v4/accounts/${opts.accountId}/ai/run/${model}`;
  const ws = new WebSocket(url, { headers: { Authorization: `Bearer ${opts.token}` } });
  let usable = true;
  let opened = false;
  let closedByUs = false;
  let reportedError = false;
  /** Stale audio from a cancelled turn is dropped until the next speak(). */
  let stale = false;
  // Speaks that arrive while the socket is still connecting (e.g. a fresh
  // open inside speakSentence): ws.send would silently drop them, leaving a
  // reply with audio but no Speak behind it.
  const pending: Array<{ text: string; flush: boolean }> = [];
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
    stale = true;
    pending.length = 0;
    cleanup();
    if (!reportedError) {
      reportedError = true;
      opts.onError(message);
    }
  };
  const onAbort = () => {
    fail('Aura TTS aborted');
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
        fail('Aura TTS connection timed out');
        try {
          ws.close();
        } catch {
          /* already gone */
        }
      }
    }, opts.connectTimeoutMs ?? 10_000);
    connectTimer.unref?.();
  }

  const send = (obj: unknown) => {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(obj));
    }
  };
  const sendSpeak = (text: string, flush: boolean) => {
    const message: Record<string, unknown> = { type: 'Speak', text };
    if (opts.speaker) {
      message.speaker = opts.speaker;
    }
    send(message);
    if (flush) {
      send({ type: 'Flush' });
    }
  };
  const drainPending = () => {
    for (const item of pending.splice(0)) {
      sendSpeak(item.text, item.flush);
    }
  };
  ws.on('open', () => {
    opened = true;
    clearTimer();
    drainPending();
  });
  ws.on('message', (data, isBinary) => {
    if (isBinary) {
      if (!stale && usable) {
        opts.onAudio(data as Buffer);
      }
      return;
    }
    // Metadata (request ids, usage) carries nothing the session needs.
  });
  ws.on('error', (err) => {
    fail(err.message);
  });
  ws.on('close', () => {
    usable = false;
    pending.length = 0;
    cleanup();
    if (!opened && !closedByUs && !reportedError) {
      reportedError = true;
      opts.onError('Aura TTS connection closed before open');
    }
  });
  return {
    speak: (text, speakOpts) => {
      const flush = speakOpts?.flush !== false;
      if (ws.readyState === WebSocket.OPEN) {
        stale = false;
        sendSpeak(text, flush);
        return;
      }
      if (usable && ws.readyState === WebSocket.CONNECTING) {
        pending.push({ text, flush });
      }
    },
    flush: () => {
      if (ws.readyState === WebSocket.OPEN) {
        send({ type: 'Flush' });
      }
    },
    cancel: () => {
      pending.length = 0;
      stale = true;
      send({ type: 'Clear' });
    },
    close: () => {
      closedByUs = true;
      usable = false;
      pending.length = 0;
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
