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
 * In-process SSE fan-out per collaboration room. Subscription registers the
 * connection paused, replays missed activity through `loadMissed`, then flushes
 * live events that arrived during the replay, so no event is lost or duplicated.
 */
export function createCollabStreamHub(): CollabStreamHub {
  const connections = new Map<string, Set<CollabConnection>>();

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

  function publish(roomId: string, event: CollabStreamEvent): void {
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
  }

  return { subscribe, publish, connectionCount, close };
}
