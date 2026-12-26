import { randomUUID } from 'crypto';
import { logger } from '@librechat/data-schemas';
import type { CollabStreamBridge, CollabStreamEvent } from './events';

/** Minimal Redis pub/sub surface (ioredis-compatible). */
export interface CollabRedisClient {
  publish(channel: string, message: string): Promise<number> | number;
  subscribe(channel: string): Promise<unknown> | unknown;
  unsubscribe?(channel: string): Promise<unknown> | unknown;
  on?(event: 'message', listener: (channel: string, message: string) => void): unknown;
  off?(event: 'message', listener: (channel: string, message: string) => void): unknown;
  removeListener?(event: 'message', listener: (channel: string, message: string) => void): unknown;
  disconnect?(): void;
}

export interface CollabRedisBridgeOptions {
  /** Dedicated publisher client; should fail fast (`enableOfflineQueue: false`). */
  publisher: CollabRedisClient;
  /** Dedicated subscriber client; must not be shared with command traffic. */
  subscriber: CollabRedisClient;
  /** Pub/sub channel; defaults to `collab:stream`. */
  channel?: string;
  /** Origin id used to skip a replica's own echoed publications. */
  instanceId?: string;
  /** Disconnect both clients on `close()`; enable when the bridge owns duplicates. */
  disconnectOnClose?: boolean;
}

interface CollabBridgeEnvelope {
  origin: string;
  roomId: string;
  event: CollabStreamEvent;
}

export const COLLAB_REDIS_CHANNEL = 'collab:stream';

function isCollabStreamEvent(value: unknown): value is CollabStreamEvent {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const record = value as Record<string, unknown>;
  if (record.seq !== null && typeof record.seq !== 'number') {
    return false;
  }
  return (
    typeof record.roomId === 'string' &&
    typeof record.type === 'string' &&
    typeof record.actor === 'string' &&
    typeof record.createdAt === 'string' &&
    record.payload != null &&
    typeof record.payload === 'object' &&
    !Array.isArray(record.payload)
  );
}

/**
 * Redis pub/sub bridge for the collaboration SSE hub. Every replica subscribes
 * to one channel and forwards its own publishes; a replica ignores messages it
 * published itself so ephemeral (seq-less) events are never duplicated locally.
 * Activity replay from the database on subscribe still covers missed messages
 * across reconnects or a bridge that was briefly unavailable.
 */
export function createCollabRedisBridge(options: CollabRedisBridgeOptions): CollabStreamBridge {
  const { publisher, subscriber } = options;
  const channel = options.channel?.trim() || COLLAB_REDIS_CHANNEL;
  const instanceId = options.instanceId?.trim() || randomUUID();
  const disconnectOnClose = options.disconnectOnClose === true;

  let listener: ((roomId: string, event: CollabStreamEvent) => void) | null = null;
  let closed = false;

  function onMessage(receivedChannel: string, message: string): void {
    if (closed || receivedChannel !== channel) {
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(message);
    } catch {
      return;
    }
    if (parsed == null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return;
    }
    const envelope = parsed as Partial<CollabBridgeEnvelope>;
    if (envelope.origin === instanceId) {
      return;
    }
    if (typeof envelope.roomId !== 'string' || !isCollabStreamEvent(envelope.event)) {
      return;
    }
    listener?.(envelope.roomId, envelope.event);
  }

  return {
    publish(roomId: string, event: CollabStreamEvent): Promise<void> {
      if (closed) {
        return Promise.resolve();
      }
      const envelope: CollabBridgeEnvelope = { origin: instanceId, roomId, event };
      return Promise.resolve(publisher.publish(channel, JSON.stringify(envelope))).then(
        () => undefined,
      );
    },

    async subscribe(onEvent): Promise<void> {
      if (closed) {
        return;
      }
      listener = onEvent;
      subscriber.on?.('message', onMessage);
      await subscriber.subscribe(channel);
    },

    async close(): Promise<void> {
      if (closed) {
        return;
      }
      closed = true;
      listener = null;
      if (typeof subscriber.off === 'function') {
        subscriber.off('message', onMessage);
      } else {
        subscriber.removeListener?.('message', onMessage);
      }
      try {
        await subscriber.unsubscribe?.(channel);
      } catch (error) {
        logger.warn('[collab] Failed to unsubscribe collab stream bridge', error);
      }
      if (disconnectOnClose) {
        subscriber.disconnect?.();
        publisher.disconnect?.();
      }
    },
  };
}
