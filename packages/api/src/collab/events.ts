import { logger } from '@librechat/data-schemas';
import type { Response } from 'express';

/** A single SSE frame payload. Ephemeral events (presence) carry no sequence id. */
export interface CollabStreamEvent {
  seq: number | null;
  roomId: string;
  type: string;
  actor: string;
  payload: Record<string, unknown>;
  createdAt: string;
}

export const COLLAB_STREAM_HEARTBEAT_MS = 25000;

export const COLLAB_SSE_HEADERS: Record<string, string> = {
  'Content-Type': 'text/event-stream; charset=utf-8',
  'Cache-Control': 'no-cache, no-transform',
  Connection: 'keep-alive',
  'X-Accel-Buffering': 'no',
};

export function formatCollabSseEvent(event: CollabStreamEvent): string {
  const lines: string[] = [];
  if (event.seq != null) {
    lines.push(`id: ${event.seq}`);
  }
  lines.push(`event: ${event.type}`);
  lines.push(`data: ${JSON.stringify(event)}`);
  return `${lines.join('\n')}\n\n`;
}

export function formatCollabSseHeartbeat(): string {
  return ': heartbeat\n\n';
}

export function formatCollabSseReady(data: { roomId: string; lastSeq: number }): string {
  return `event: ready\ndata: ${JSON.stringify(data)}\n\n`;
}

export interface CollabStreamSubscribeParams {
  roomId: string;
  userId: string;
  res: Response;
  lastSeq: number;
  loadMissed?: (afterSeq: number) => Promise<CollabStreamEvent[]>;
}

export interface CollabStreamHub {
  subscribe(params: CollabStreamSubscribeParams): Promise<void>;
  publish(roomId: string, event: CollabStreamEvent): void;
  connectionCount(roomId?: string): number;
  close(): void;
}

/**
 * Optional fan-out bridge for deployments running more than one API replica.
 * Local publishes are always delivered in-process first, then forwarded to the
 * bridge; remote events arrive through `subscribe` and are delivered locally.
 */
export interface CollabStreamBridge {
  publish(roomId: string, event: CollabStreamEvent): void | Promise<void>;
  subscribe(listener: (roomId: string, event: CollabStreamEvent) => void): void | Promise<void>;
  close?(): void | Promise<void>;
}

export interface CollabStreamHubOptions {
  bridge?: CollabStreamBridge;
}

function ignoreAsyncError(result: unknown, message: string): void {
  if (result != null && typeof (result as Promise<void>).catch === 'function') {
    (result as Promise<void>).catch((error) => {
      logger.warn(message, error);
    });
  }
}

interface CollabConnection {
  roomId: string;
  userId: string;
  res: Response;
  lastSeq: number;
  paused: boolean;
  pending: CollabStreamEvent[];
  heartbeat: NodeJS.Timeout;
  closed: boolean;
}

const MAX_PENDING_EVENTS = 1000;

/**
 * SSE fan-out per collaboration room. Subscription registers the connection
 * paused, replays missed activity through `loadMissed`, then flushes live
 * events that arrived during the replay, so no event is lost or duplicated.
 * Without a bridge the hub is in-process only (single API replica); pass a
 * `CollabStreamBridge` (e.g. `createCollabRedisBridge`) for multi-replica fan-out.
 */
export function createCollabStreamHub(options: CollabStreamHubOptions = {}): CollabStreamHub {
  const connections = new Map<string, Set<CollabConnection>>();
  const bridge = options.bridge;

  function remove(connection: CollabConnection): void {
    if (connection.closed) {
      return;
    }
    connection.closed = true;
    clearInterval(connection.heartbeat);
    const set = connections.get(connection.roomId);
    if (set == null) {
      return;
    }
    set.delete(connection);
    if (set.size === 0) {
      connections.delete(connection.roomId);
    }
  }

  function send(connection: CollabConnection, event: CollabStreamEvent): void {
    if (connection.closed) {
      return;
    }
    if (event.seq != null && event.seq <= connection.lastSeq) {
      return;
    }
    try {
      connection.res.write(formatCollabSseEvent(event));
      if (event.seq != null) {
        connection.lastSeq = event.seq;
      }
    } catch {
      remove(connection);
    }
  }

  async function subscribe({
    roomId,
    userId,
    res,
    lastSeq,
    loadMissed,
  }: CollabStreamSubscribeParams): Promise<void> {
    res.writeHead(200, COLLAB_SSE_HEADERS);
    res.flushHeaders?.();

    const connection: CollabConnection = {
      roomId,
      userId,
      res,
      lastSeq: Number.isFinite(lastSeq) && lastSeq > 0 ? Math.floor(lastSeq) : 0,
      paused: true,
      pending: [],
      heartbeat: setInterval(() => {
        try {
          res.write(formatCollabSseHeartbeat());
        } catch {
          remove(connection);
        }
      }, COLLAB_STREAM_HEARTBEAT_MS),
      closed: false,
    };
    connection.heartbeat.unref?.();

    let set = connections.get(roomId);
    if (set == null) {
      set = new Set<CollabConnection>();
      connections.set(roomId, set);
    }
    set.add(connection);

    res.on('close', () => remove(connection));
    res.on('error', () => remove(connection));

    try {
      res.write(formatCollabSseReady({ roomId, lastSeq: connection.lastSeq }));
      if (loadMissed != null) {
        const missed = await loadMissed(connection.lastSeq);
        const ordered = [...missed].sort((left, right) => (left.seq ?? 0) - (right.seq ?? 0));
        for (const event of ordered) {
          if (connection.closed) {
            return;
          }
          send(connection, event);
        }
      }
      connection.paused = false;
      const buffered = connection.pending.sort((left, right) => (left.seq ?? 0) - (right.seq ?? 0));
      connection.pending = [];
      for (const event of buffered) {
        send(connection, event);
      }
    } catch (error) {
      remove(connection);
      throw error;
    }
  }

  function deliverLocal(roomId: string, event: CollabStreamEvent): void {
    const set = connections.get(roomId);
    if (set == null || set.size === 0) {
      return;
    }
    for (const connection of [...set]) {
      if (connection.closed) {
        continue;
      }
      if (connection.paused) {
        connection.pending.push(event);
        if (connection.pending.length > MAX_PENDING_EVENTS) {
          connection.pending.shift();
        }
        continue;
      }
      send(connection, event);
    }
  }

  function publish(roomId: string, event: CollabStreamEvent): void {
    deliverLocal(roomId, event);
    if (!bridge) {
      return;
    }
    try {
      ignoreAsyncError(
        bridge.publish(roomId, event),
        '[collab] Failed to publish stream event to bridge',
      );
    } catch (error) {
      logger.warn('[collab] Failed to publish stream event to bridge', error);
    }
  }

  if (bridge) {
    try {
      ignoreAsyncError(
        bridge.subscribe((roomId, event) => deliverLocal(roomId, event)),
        '[collab] Failed to subscribe stream hub to bridge',
      );
    } catch (error) {
      logger.warn('[collab] Failed to subscribe stream hub to bridge', error);
    }
  }

  function connectionCount(roomId?: string): number {
    if (roomId == null) {
      let total = 0;
      for (const set of connections.values()) {
        total += set.size;
      }
      return total;
    }
    return connections.get(roomId)?.size ?? 0;
  }

  function close(): void {
    for (const set of connections.values()) {
      for (const connection of [...set]) {
        remove(connection);
        try {
          connection.res.end();
        } catch {
          /* the socket is already gone */
        }
      }
    }
    connections.clear();
    if (bridge?.close) {
      try {
        ignoreAsyncError(bridge.close(), '[collab] Failed to close stream bridge');
      } catch (error) {
        logger.warn('[collab] Failed to close stream bridge', error);
      }
    }
  }

  return { subscribe, publish, connectionCount, close };
}
