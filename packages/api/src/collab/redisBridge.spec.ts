import { describe, expect, it, jest } from '@jest/globals';
import type { CollabRedisClient } from './redisBridge';
import type { CollabStreamEvent } from './events';
import { COLLAB_REDIS_CHANNEL, createCollabRedisBridge } from './redisBridge';
import { createCollabStreamHub } from './events';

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

class FakeRedisBus {
  readonly clients: FakeRedisClient[] = [];

  createClient(): FakeRedisClient {
    const client = new FakeRedisClient(this);
    this.clients.push(client);
    return client;
  }

  publish(channel: string, message: string): number {
    let delivered = 0;
    for (const client of this.clients) {
      if (!client.channels.has(channel)) {
        continue;
      }
      delivered += 1;
      for (const listener of [...client.listeners('message')]) {
        listener(channel, message);
      }
    }
    return delivered;
  }
}

class FakeRedisClient implements CollabRedisClient {
  readonly channels = new Set<string>();
  private readonly eventListeners = new Map<string, Set<(...args: string[]) => void>>();
  readonly disconnect = jest.fn();
  failPublish = false;
  failSubscribe = false;
  readonly unsubscribe = jest.fn(async (channel: string) => {
    this.channels.delete(channel);
    return 1;
  });

  readonly subscribe = jest.fn(async (channel: string) => {
    if (this.failSubscribe) {
      throw new Error('subscribe failed');
    }
    this.channels.add(channel);
    return 1;
  });

  constructor(private readonly bus: FakeRedisBus) {}

  listeners(event: string): Set<(...args: string[]) => void> {
    return this.eventListeners.get(event) ?? new Set();
  }

  publish(channel: string, message: string): Promise<number> | number {
    if (this.failPublish) {
      return Promise.reject(new Error('redis publish failed'));
    }
    return this.bus.publish(channel, message);
  }

  on(event: string, listener: (...args: string[]) => void): unknown {
    const set = this.eventListeners.get(event) ?? new Set();
    set.add(listener);
    this.eventListeners.set(event, set);
    return this;
  }

  off(event: string, listener: (...args: string[]) => void): unknown {
    this.eventListeners.get(event)?.delete(listener);
    return this;
  }

  emit(event: string, ...args: string[]): void {
    for (const listener of [...this.listeners(event)]) {
      listener(...args);
    }
  }

  simulateDisconnect(): void {
    this.channels.clear();
    this.emit('reconnect');
  }
}

describe('createCollabRedisBridge', () => {
  it('broadcasts events across replicas without echoing to the publishing replica', async () => {
    const bus = new FakeRedisBus();
    const firstPublisher = bus.createClient();
    const firstSubscriber = bus.createClient();
    const secondPublisher = bus.createClient();
    const secondSubscriber = bus.createClient();
    const first = createCollabRedisBridge({
      publisher: firstPublisher,
      subscriber: firstSubscriber,
      instanceId: 'replica-a',
    });
    const second = createCollabRedisBridge({
      publisher: secondPublisher,
      subscriber: secondSubscriber,
      instanceId: 'replica-b',
    });
    const firstListener = jest.fn();
    const secondListener = jest.fn();
    await first.subscribe(firstListener);
    await second.subscribe(secondListener);

    await first.publish('room-1', event(3, 'comment.created'));

    expect(secondListener).toHaveBeenCalledWith('room-1', event(3, 'comment.created'));
    expect(firstListener).not.toHaveBeenCalled();
    expect(firstSubscriber.channels.has(COLLAB_REDIS_CHANNEL)).toBe(true);
    expect(secondSubscriber.channels.has(COLLAB_REDIS_CHANNEL)).toBe(true);

    await first.publish('room-1', event(null, 'presence.updated'));
    expect(secondListener).toHaveBeenCalledTimes(2);
    expect(secondListener).toHaveBeenLastCalledWith('room-1', event(null, 'presence.updated'));
    expect(firstListener).not.toHaveBeenCalled();
  });

  it('ignores malformed envelopes and events on other channels', async () => {
    const bus = new FakeRedisBus();
    const publisher = bus.createClient();
    const subscriber = bus.createClient();
    const bridge = createCollabRedisBridge({
      publisher,
      subscriber,
      channel: 'custom:collab',
      instanceId: 'replica-a',
    });
    const listener = jest.fn();
    await bridge.subscribe(listener);

    bus.publish('custom:collab', 'not json');
    bus.publish('custom:collab', JSON.stringify({ origin: 'other', roomId: 'room-1' }));
    bus.publish(
      'custom:collab',
      JSON.stringify({ origin: 'other', roomId: 'room-1', event: { seq: 'bad' } }),
    );
    bus.publish(
      'custom:other',
      JSON.stringify({ origin: 'other', roomId: 'room-1', event: event(1) }),
    );
    expect(listener).not.toHaveBeenCalled();

    bus.publish(
      'custom:collab',
      JSON.stringify({ origin: 'other', roomId: 'room-1', event: event(1) }),
    );
    expect(listener).toHaveBeenCalledWith('room-1', event(1));
  });

  it('closes by detaching the listener, unsubscribing and optionally disconnecting clients', async () => {
    const bus = new FakeRedisBus();
    const publisher = bus.createClient();
    const subscriber = bus.createClient();
    const bridge = createCollabRedisBridge({
      publisher,
      subscriber,
      instanceId: 'replica-a',
      disconnectOnClose: true,
    });
    const listener = jest.fn();
    await bridge.subscribe(listener);
    expect(subscriber.listeners('message').size).toBe(1);

    await bridge.close?.();
    expect(subscriber.listeners('message').size).toBe(0);
    expect(subscriber.unsubscribe).toHaveBeenCalledWith(COLLAB_REDIS_CHANNEL);
    expect(subscriber.channels.size).toBe(0);
    expect(publisher.disconnect).toHaveBeenCalledTimes(1);
    expect(subscriber.disconnect).toHaveBeenCalledTimes(1);

    await expect(bridge.publish('room-1', event(1))).resolves.toBeUndefined();
    bus.publish(
      COLLAB_REDIS_CHANNEL,
      JSON.stringify({ origin: 'other', roomId: 'room-1', event: event(1) }),
    );
    expect(listener).not.toHaveBeenCalled();

    await bridge.close?.();
    expect(subscriber.unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('re-subscribes after reconnect and keeps delivering events', async () => {
    const bus = new FakeRedisBus();
    const first = createCollabRedisBridge({
      publisher: bus.createClient(),
      subscriber: bus.createClient(),
      instanceId: 'replica-a',
    });
    const secondSubscriber = bus.createClient();
    const second = createCollabRedisBridge({
      publisher: bus.createClient(),
      subscriber: secondSubscriber,
      instanceId: 'replica-b',
    });
    const secondListener = jest.fn();
    await first.subscribe(jest.fn());
    await second.subscribe(secondListener);

    secondSubscriber.simulateDisconnect();
    expect(secondSubscriber.channels.size).toBe(0);
    secondSubscriber.emit('ready');
    await Promise.resolve();
    await Promise.resolve();
    expect(secondSubscriber.channels.has(COLLAB_REDIS_CHANNEL)).toBe(true);

    await first.publish('room-1', event(7));
    expect(secondListener).toHaveBeenCalledWith('room-1', event(7));
  });

  it('logs and recovers from subscribe and publish failures', async () => {
    const bus = new FakeRedisBus();
    const publisher = bus.createClient();
    const subscriber = bus.createClient();
    subscriber.failSubscribe = true;
    const bridge = createCollabRedisBridge({
      publisher,
      subscriber,
      instanceId: 'replica-a',
      publishRetryDelayMs: 1,
    });
    const listener = jest.fn();
    await expect(bridge.subscribe(listener)).resolves.toBeUndefined();
    expect(subscriber.channels.size).toBe(0);

    subscriber.failSubscribe = false;
    subscriber.emit('ready');
    await Promise.resolve();
    await Promise.resolve();
    expect(subscriber.channels.has(COLLAB_REDIS_CHANNEL)).toBe(true);

    publisher.failPublish = true;
    await expect(bridge.publish('room-1', event(1))).resolves.toBeUndefined();
    publisher.failPublish = false;
    await bridge.publish('room-1', event(2));
    expect(listener).not.toHaveBeenCalled();
    expect(subscriber.listeners('error').size).toBe(1);
  });

  it('replays missed sequenced activity after reconnect and never replays ephemeral presence', async () => {
    const bus = new FakeRedisBus();
    const first = createCollabRedisBridge({
      publisher: bus.createClient(),
      subscriber: bus.createClient(),
      instanceId: 'replica-a',
    });
    const secondSubscriber = bus.createClient();
    const second = createCollabRedisBridge({
      publisher: bus.createClient(),
      subscriber: secondSubscriber,
      instanceId: 'replica-b',
    });
    const hub = createCollabStreamHub({ bridge: second });
    await first.subscribe(jest.fn());

    const written: string[] = [];
    const res = {
      writeHead: jest.fn(),
      flushHeaders: jest.fn(),
      write: jest.fn((chunk: string) => {
        written.push(chunk);
        return true;
      }),
      end: jest.fn(),
      on: jest.fn(),
    };
    const missed = [event(1, 'comment.created'), event(2, 'draft.updated')];
    await hub.subscribe({
      roomId: 'room-1',
      userId: 'user-1',
      res: res as never,
      lastSeq: 0,
      loadMissed: async () => missed,
    });
    expect(written.filter((chunk) => chunk.includes('"seq":1'))).toHaveLength(1);
    expect(written.filter((chunk) => chunk.includes('"seq":2'))).toHaveLength(1);

    // Presence published while replica-b's subscriber is disconnected is lost
    // (ephemeral, seq null) and must not be replayed on reconnect.
    secondSubscriber.simulateDisconnect();
    await first.publish('room-1', event(null, 'presence.updated'));
    secondSubscriber.emit('ready');
    await Promise.resolve();
    await Promise.resolve();

    await first.publish('room-1', event(3, 'comment.created'));
    expect(written.filter((chunk) => chunk.includes('"seq":3'))).toHaveLength(1);
    expect(written.filter((chunk) => chunk.includes('presence.updated'))).toHaveLength(0);

    // A fresh connection recovers the durable events through DB replay and
    // does not receive duplicate live events already delivered.
    const replayed: string[] = [];
    const reconnectedRes = {
      writeHead: jest.fn(),
      flushHeaders: jest.fn(),
      write: jest.fn((chunk: string) => {
        replayed.push(chunk);
        return true;
      }),
      end: jest.fn(),
      on: jest.fn(),
    };
    await hub.subscribe({
      roomId: 'room-1',
      userId: 'user-1',
      res: reconnectedRes as never,
      lastSeq: 0,
      loadMissed: async () => [event(1), event(2), event(3)],
    });
    await first.publish('room-1', event(3));
    expect(replayed.filter((chunk) => chunk.includes('"seq":3'))).toHaveLength(1);
    hub.close();
  });

  it('soaks multi-replica fan-out with a reconnect midway without duplicates', async () => {
    const bus = new FakeRedisBus();
    const replicas = ['a', 'b', 'c'].map((id) => {
      const subscriber = bus.createClient();
      const bridge = createCollabRedisBridge({
        publisher: bus.createClient(),
        subscriber,
        instanceId: `replica-${id}`,
      });
      const received: CollabStreamEvent[] = [];
      return { id, subscriber, bridge, received };
    });
    for (const replica of replicas) {
      await replica.bridge.subscribe((_roomId, received) => replica.received.push(received));
    }

    const total = 120;
    for (let seq = 1; seq <= total; seq++) {
      if (seq === 60) {
        replicas[1].subscriber.simulateDisconnect();
      }
      if (seq === 61) {
        replicas[1].subscriber.emit('ready');
        await Promise.resolve();
        await Promise.resolve();
      }
      const publisher = replicas[seq % replicas.length];
      await publisher.bridge.publish('room-1', event(seq));
    }

    // Each replica suppresses its own echoed publications; replica b also
    // missed seq 60 while disconnected (DB replay supplies it on reconnect).
    const expectedFor = (index: number, missed?: number) => {
      const expected = new Set<number>();
      for (let seq = 1; seq <= total; seq++) {
        if (seq % 3 === index || seq === missed) continue;
        expected.add(seq);
      }
      return expected;
    };
    const bSeqs = replicas[1].received.map((item) => item.seq);
    expect(new Set(bSeqs).size).toBe(bSeqs.length);
    expect(new Set(bSeqs)).toEqual(expectedFor(1, 60));
    for (const [index, replica] of [
      [0, replicas[0]],
      [2, replicas[2]],
    ] as const) {
      const seqs = replica.received.map((item) => item.seq);
      expect(seqs).toHaveLength(total - total / 3);
      expect(new Set(seqs)).toEqual(expectedFor(index));
    }
  });
});
