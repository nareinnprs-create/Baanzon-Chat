import { describe, expect, it, jest } from '@jest/globals';
import type { CollabRedisClient } from './redisBridge';
import type { CollabStreamEvent } from './events';
import { COLLAB_REDIS_CHANNEL, createCollabRedisBridge } from './redisBridge';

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
      for (const listener of [...client.messageListeners]) {
        listener(channel, message);
      }
    }
    return delivered;
  }
}

class FakeRedisClient implements CollabRedisClient {
  readonly channels = new Set<string>();
  readonly messageListeners = new Set<(channel: string, message: string) => void>();
  readonly disconnect = jest.fn();
  readonly unsubscribe = jest.fn(async (channel: string) => {
    this.channels.delete(channel);
    return 1;
  });

  readonly subscribe = jest.fn(async (channel: string) => {
    this.channels.add(channel);
    return 1;
  });

  constructor(private readonly bus: FakeRedisBus) {}

  publish(channel: string, message: string): Promise<number> | number {
    return this.bus.publish(channel, message);
  }

  on(event: 'message', listener: (channel: string, message: string) => void): unknown {
    if (event === 'message') {
      this.messageListeners.add(listener);
    }
    return this;
  }

  off(event: 'message', listener: (channel: string, message: string) => void): unknown {
    if (event === 'message') {
      this.messageListeners.delete(listener);
    }
    return this;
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
    expect(subscriber.messageListeners.size).toBe(1);

    await bridge.close?.();
    expect(subscriber.messageListeners.size).toBe(0);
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
});
