jest.mock('ws', () => {
  class MockWebSocket {
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSING = 2;
    static CLOSED = 3;
    static instances: MockWebSocket[] = [];
    url: string;
    readyState = 0;
    sent: Array<string | Buffer> = [];
    closed = false;
    private handlers: Record<string, Array<(...args: unknown[]) => void>> = {};

    constructor(url: string) {
      this.url = url;
      MockWebSocket.instances.push(this);
    }

    on(event: string, cb: (...args: unknown[]) => void): this {
      (this.handlers[event] ??= []).push(cb);
      return this;
    }

    send(data: unknown): void {
      this.sent.push(data as string | Buffer);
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
  }
  return { __esModule: true, default: MockWebSocket };
});

import WebSocket from 'ws';
import { openFluxStt, parseFluxMessage } from './sttFlux';

interface FakeSocket {
  url: string;
  readyState: number;
  sent: Array<string | Buffer>;
  closed: boolean;
  open(): void;
  emit(event: string, ...args: unknown[]): void;
}

const MockWS = WebSocket as unknown as { instances: FakeSocket[] };

describe('parseFluxMessage', () => {
  it('maps all Flux turn events including eager EOT and resume', () => {
    expect(parseFluxMessage('{"event":"StartOfTurn"}')).toEqual({ kind: 'start-of-turn' });
    expect(parseFluxMessage('{"event":"Update","transcript":"hel"}')).toEqual({
      kind: 'interim',
      text: 'hel',
    });
    expect(parseFluxMessage('{"event":"EagerEndOfTurn","transcript":"hello"}')).toEqual({
      kind: 'eager-end-of-turn',
      text: 'hello',
    });
    expect(parseFluxMessage('{"event":"TurnResumed"}')).toEqual({ kind: 'turn-resumed' });
    expect(parseFluxMessage('{"event":"EndOfTurn","transcript":"hello"}')).toEqual({
      kind: 'end-of-turn',
      text: 'hello',
    });
  });

  it('ignores keepalives, unknown events and malformed JSON', () => {
    expect(parseFluxMessage('{"event":"KeepAlive"}')).toBeNull();
    expect(parseFluxMessage('{"event":"SomethingElse"}')).toBeNull();
    expect(parseFluxMessage('not json')).toBeNull();
  });
});

describe('openFluxStt', () => {
  beforeEach(() => {
    MockWS.instances = [];
    jest.useRealTimers();
  });

  it('forwards parsed events and ignores binary frames', () => {
    const events: unknown[] = [];
    const stt = openFluxStt({
      accountId: 'acct',
      token: 'token',
      eagerEotThreshold: 0.4,
      onEvent: (event) => events.push(event),
    });
    const ws = MockWS.instances[0];
    expect(ws.url).toContain('eager_eot_threshold=0.4');
    ws.open();
    ws.emit('message', '{"event":"StartOfTurn"}', false);
    ws.emit('message', '{"event":"EagerEndOfTurn","transcript":"hi"}', false);
    ws.emit('message', '{"event":"TurnResumed"}', false);
    ws.emit('message', '{"event":"EndOfTurn","transcript":"hi there"}', false);
    ws.emit('message', Buffer.from([1, 2]), true);
    expect(events).toEqual([
      { kind: 'start-of-turn' },
      { kind: 'eager-end-of-turn', text: 'hi' },
      { kind: 'turn-resumed' },
      { kind: 'end-of-turn', text: 'hi there' },
    ]);
    expect(stt.usable).toBe(true);
  });

  it('reports socket errors and becomes unusable', () => {
    const events: unknown[] = [];
    const stt = openFluxStt({
      accountId: 'acct',
      token: 'token',
      onEvent: (event) => events.push(event),
    });
    const ws = MockWS.instances[0];
    ws.emit('error', new Error('boom'));
    expect(events).toEqual([{ kind: 'error', message: 'boom' }]);
    expect(stt.usable).toBe(false);
    stt.sendAudio(Buffer.from([1]));
    expect(ws.sent).toEqual([]);
  });

  it('times out a stuck connect handshake', () => {
    jest.useFakeTimers();
    const events: unknown[] = [];
    openFluxStt({
      accountId: 'acct',
      token: 'token',
      connectTimeoutMs: 50,
      onEvent: (event) => events.push(event),
    });
    jest.advanceTimersByTime(51);
    expect(events).toEqual([{ kind: 'error', message: 'Flux STT connection timed out' }]);
    expect(MockWS.instances[0].closed).toBe(true);
  });

  it('honours an AbortSignal during connect', async () => {
    const controller = new AbortController();
    const events: unknown[] = [];
    openFluxStt({
      accountId: 'acct',
      token: 'token',
      signal: controller.signal,
      onEvent: (event) => events.push(event),
    });
    controller.abort();
    await Promise.resolve();
    expect(events).toEqual([{ kind: 'error', message: 'Flux STT aborted' }]);
    expect(MockWS.instances[0].closed).toBe(true);
  });
});
