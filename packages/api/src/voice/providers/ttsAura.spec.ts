jest.mock('ws', () => {
  class MockWebSocket {
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSING = 2;
    static CLOSED = 3;
    static instances: MockWebSocket[] = [];
    url: string;
    options: unknown;
    readyState = 0;
    sent: string[] = [];
    closed = false;
    private handlers: Record<string, Array<(...args: unknown[]) => void>> = {};

    constructor(url: string, options?: unknown) {
      this.url = url;
      this.options = options;
      MockWebSocket.instances.push(this);
    }

    on(event: string, cb: (...args: unknown[]) => void): this {
      (this.handlers[event] ??= []).push(cb);
      return this;
    }

    send(data: unknown): void {
      this.sent.push(String(data));
    }

    close(): void {
      if (this.closed) {
        return;
      }
      this.closed = true;
      this.readyState = MockWebSocket.CLOSED;
      this.emit('close');
    }

    emit(event: string, ...args: unknown[]): void {
      for (const cb of this.handlers[event] ?? []) {
        cb(...args);
      }
    }

    open(): void {
      this.readyState = MockWebSocket.OPEN;
      this.emit('open');
    }

    last(): { type?: string; text?: string; speaker?: string } | null {
      if (this.sent.length === 0) {
        return null;
      }
      return JSON.parse(this.sent[this.sent.length - 1]);
    }
  }
  return { __esModule: true, default: MockWebSocket };
});

import WebSocket from 'ws';
import { openAuraTts } from './ttsAura';

interface FakeSocket {
  url: string;
  readyState: number;
  sent: string[];
  closed: boolean;
  open(): void;
  emit(event: string, ...args: unknown[]): void;
  last(): { type?: string; text?: string; speaker?: string } | null;
}

const MockWS = WebSocket as unknown as { instances: FakeSocket[] };

function open(opts: Partial<Parameters<typeof openAuraTts>[0]> = {}) {
  const onAudio = jest.fn();
  const onError = jest.fn();
  const tts = openAuraTts({
    accountId: 'acct',
    token: 'token',
    onAudio,
    onError,
    ...opts,
  });
  const ws = MockWS.instances[MockWS.instances.length - 1];
  return { tts, ws, onAudio, onError };
}

describe('openAuraTts', () => {
  beforeEach(() => {
    MockWS.instances = [];
    jest.useRealTimers();
  });

  it('queues speaks while connecting and drains them on open', () => {
    const { tts, ws, onError } = open({ speaker: 'asteria' });
    tts.speak('Hello there.');
    tts.speak('How are you?');
    expect(ws.sent).toEqual([]);
    expect(tts.usable).toBe(false);

    ws.open();
    expect(tts.usable).toBe(true);
    expect(ws.sent.map((s) => JSON.parse(s))).toEqual([
      { type: 'Speak', text: 'Hello there.', speaker: 'asteria' },
      { type: 'Flush' },
      { type: 'Speak', text: 'How are you?', speaker: 'asteria' },
      { type: 'Flush' },
    ]);
    expect(onError).not.toHaveBeenCalled();
  });

  it('clears the pending queue on a failed connect and never queues into a dead socket', () => {
    const { tts, ws, onError } = open();
    tts.speak('queued before failure');
    ws.emit('error', new Error('handshake rejected'));
    expect(onError).toHaveBeenCalledWith('handshake rejected');
    expect(tts.usable).toBe(false);

    tts.speak('after failure');
    ws.open();
    expect(ws.sent).toEqual([]);
    expect(tts.usable).toBe(false);
  });

  it('reports a close before open once and drops queued text', () => {
    const { tts, ws, onError } = open();
    tts.speak('queued');
    ws.emit('close');
    expect(onError).toHaveBeenCalledWith('Aura TTS connection closed before open');
    expect(onError).toHaveBeenCalledTimes(1);
    expect(tts.usable).toBe(false);
  });

  it('streams Speak without per-sentence Flush when requested and flushes explicitly', () => {
    const { tts, ws } = open();
    ws.open();
    tts.speak('first part ', { flush: false });
    tts.speak('second part', { flush: false });
    expect(ws.sent.map((s) => JSON.parse(s))).toEqual([
      { type: 'Speak', text: 'first part ' },
      { type: 'Speak', text: 'second part' },
    ]);
    tts.flush();
    expect(ws.last()).toEqual({ type: 'Flush' });
  });

  it('cancel clears queued speech, sends Clear and drops stale audio until the next speak', () => {
    const { tts, ws, onAudio } = open();
    ws.open();
    tts.speak('old turn');
    ws.emit('message', Buffer.from([1, 2]), true);
    expect(onAudio).toHaveBeenCalledTimes(1);

    tts.cancel?.();
    expect(ws.last()).toEqual({ type: 'Clear' });
    ws.emit('message', Buffer.from([3, 4]), true);
    expect(onAudio).toHaveBeenCalledTimes(1);

    tts.speak('new turn');
    ws.emit('message', Buffer.from([5, 6]), true);
    expect(onAudio).toHaveBeenCalledTimes(2);
  });

  it('cancel resets the pending queue while still connecting', () => {
    const { tts, ws } = open();
    tts.speak('stale queued');
    tts.cancel?.();
    ws.open();
    expect(ws.sent).toEqual([]);
  });

  it('times out a stuck connect handshake', () => {
    jest.useFakeTimers();
    const { tts, ws, onError } = open({ connectTimeoutMs: 50 });
    tts.speak('queued');
    jest.advanceTimersByTime(51);
    expect(onError).toHaveBeenCalledWith('Aura TTS connection timed out');
    expect(ws.closed).toBe(true);
    expect(tts.usable).toBe(false);
  });

  it('honours an AbortSignal during connect', async () => {
    const controller = new AbortController();
    const { ws, onError } = open({ signal: controller.signal });
    controller.abort();
    await Promise.resolve();
    expect(onError).toHaveBeenCalledWith('Aura TTS aborted');
    expect(ws.closed).toBe(true);
  });
});
