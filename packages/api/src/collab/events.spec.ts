import type { Response } from 'express';
import type { CollabStreamBridge } from './events';
import type { CollabStreamEvent } from './types';
import {
  COLLAB_SSE_HEADERS,
  COLLAB_STREAM_HEARTBEAT_MS,
  createCollabStreamHub,
  formatCollabSseEvent,
  formatCollabSseHeartbeat,
  formatCollabSseReady,
} from './events';

function event(seq: number | null, type = 'activity'): CollabStreamEvent {
  return {
    seq,
    roomId: 'room-1',
    type,
    actor: 'user-1',
    payload: { seq },
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function mockStreamResponse() {
  const writes: string[] = [];
  const listeners: Record<string, Array<() => void>> = {};
  const res = {
    headers: undefined as Record<string, string> | undefined,
    statusCode: 0,
    ended: false,
    writeHead(status: number, headers: Record<string, string>) {
      this.statusCode = status;
      this.headers = headers;
      return this;
    },
    flushHeaders() {},
    write(chunk: string) {
      writes.push(chunk);
      return true;
    },
    end() {
      this.ended = true;
      return this;
    },
    on(name: string, listener: () => void) {
      listeners[name] = listeners[name] ?? [];
      listeners[name].push(listener);
      return this;
    },
    emit(name: string) {
      for (const listener of listeners[name] ?? []) {
        listener();
      }
    },
  };
  return { res: res as unknown as Response, writes, raw: res };
}

describe('collab SSE formatting', () => {
  it('formats sequenced events with id, event and JSON data', () => {
    const frame = formatCollabSseEvent(event(7, 'comment.created'));
    expect(frame).toBe(
      `id: 7\nevent: comment.created\ndata: ${JSON.stringify(event(7, 'comment.created'))}\n\n`,
    );
  });

  it('omits the id line for ephemeral events', () => {
    const frame = formatCollabSseEvent(event(null, 'presence.updated'));
    expect(frame.startsWith('id:')).toBe(false);
    expect(frame).toContain('event: presence.updated\n');
  });

  it('formats heartbeat comments and ready frames', () => {
    expect(formatCollabSseHeartbeat()).toBe(': heartbeat\n\n');
    expect(formatCollabSseReady({ roomId: 'room-1', lastSeq: 4 })).toBe(
      'event: ready\ndata: {"roomId":"room-1","lastSeq":4}\n\n',
    );
  });
});

describe('createCollabStreamHub', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('replays missed events and flushes buffered live events without duplicates', async () => {
    const hub = createCollabStreamHub();
    const { res, writes, raw } = mockStreamResponse();
    const missed = deferred<CollabStreamEvent[]>();
    const subscribe = hub.subscribe({
      roomId: 'room-1',
      userId: 'user-1',
      res,
      lastSeq: 1,
      loadMissed: () => missed.promise,
    });

    expect(raw.statusCode).toBe(200);
    expect(raw.headers).toEqual(COLLAB_SSE_HEADERS);
    expect(writes[0]).toBe(formatCollabSseReady({ roomId: 'room-1', lastSeq: 1 }));
    expect(hub.connectionCount('room-1')).toBe(1);

    hub.publish('room-1', event(3));
    hub.publish('room-1', event(2));
    hub.publish('room-1', event(4));

    missed.resolve([event(2), event(3)]);
    await subscribe;

    const frames = writes.slice(1);
    expect(frames).toHaveLength(3);
    expect(frames[0]).toBe(formatCollabSseEvent(event(2)));
    expect(frames[1]).toBe(formatCollabSseEvent(event(3)));
    expect(frames[2]).toBe(formatCollabSseEvent(event(4)));

    hub.publish('room-1', event(2));
    hub.publish('room-1', event(null, 'presence.updated'));
    expect(writes).toHaveLength(5);
    expect(writes[4]).toContain('event: presence.updated');

    raw.emit('close');
    expect(hub.connectionCount()).toBe(0);
    hub.close();
  });

  it('writes heartbeats and cleans up on write failure', async () => {
    jest.useFakeTimers();
    const hub = createCollabStreamHub();
    const { res, writes, raw } = mockStreamResponse();
    await hub.subscribe({
      roomId: 'room-1',
      userId: 'user-1',
      res,
      lastSeq: 0,
    });

    jest.advanceTimersByTime(COLLAB_STREAM_HEARTBEAT_MS);
    expect(writes).toContain(formatCollabSseHeartbeat());

    raw.write = () => {
      throw new Error('socket closed');
    };
    jest.advanceTimersByTime(COLLAB_STREAM_HEARTBEAT_MS);
    expect(hub.connectionCount()).toBe(0);
  });

  it('closes all connections', async () => {
    const hub = createCollabStreamHub();
    const first = mockStreamResponse();
    const second = mockStreamResponse();
    await hub.subscribe({
      roomId: 'room-1',
      userId: 'user-1',
      res: first.res,
      lastSeq: 0,
    });
    await hub.subscribe({
      roomId: 'room-2',
      userId: 'user-2',
      res: second.res,
      lastSeq: 0,
    });
    expect(hub.connectionCount()).toBe(2);
    hub.close();
    expect(first.raw.ended).toBe(true);
    expect(second.raw.ended).toBe(true);
    expect(hub.connectionCount()).toBe(0);
  });

  it('forwards local publishes to an optional bridge and delivers remote events locally', async () => {
    let remoteListener: ((roomId: string, event: CollabStreamEvent) => void) | undefined;
    const bridge: jest.Mocked<CollabStreamBridge> = {
      publish: jest.fn(),
      subscribe: jest.fn((listener) => {
        remoteListener = listener;
      }),
      close: jest.fn(),
    };
    const hub = createCollabStreamHub({ bridge });
    const local = mockStreamResponse();
    await hub.subscribe({
      roomId: 'room-1',
      userId: 'user-1',
      res: local.res,
      lastSeq: 0,
    });

    hub.publish('room-1', event(1));
    expect(local.writes).toContain(formatCollabSseEvent(event(1)));
    expect(bridge.publish).toHaveBeenCalledWith('room-1', event(1));

    remoteListener?.('room-1', event(2, 'comment.created'));
    expect(local.writes).toContain(formatCollabSseEvent(event(2, 'comment.created')));
    expect(bridge.publish).toHaveBeenCalledTimes(1);

    remoteListener?.('room-1', event(2, 'comment.created'));
    expect(
      local.writes.filter((chunk) => chunk === formatCollabSseEvent(event(2, 'comment.created'))),
    ).toHaveLength(1);

    hub.close();
    expect(bridge.close).toHaveBeenCalledTimes(1);
    expect(local.raw.ended).toBe(true);
  });
});
