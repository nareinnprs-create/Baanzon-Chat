import { useEffect, useRef, useState } from 'react';
import { SSE } from 'sse.js';
import type { CollabStreamEvent, CollabStreamStatus } from '../types';
import {
  COLLAB_STREAM_EVENT_TYPES,
  computeReconnectDelay,
  parseCollabStreamEvent,
  parseReadyEvent,
} from '../stream';
import { collabEventsUrl } from '../api';

export interface UseCollabStreamOptions {
  roomId?: string | null;
  token?: string;
  enabled?: boolean;
  /** The latest durable sequence the caller already has loaded. */
  initialLastEventId?: number | null;
  onEvent: (event: CollabStreamEvent) => void;
}

/**
 * Opens the room SSE stream with the bearer header (EventSource itself cannot
 * carry Authorization, so the existing sse.js EventSource-compatible transport
 * is used), reconnects with exponential backoff, and resumes from the last
 * durable event id through both the Last-Event-ID header and query fallback.
 */
export function useCollabStream({
  roomId,
  token,
  enabled = true,
  initialLastEventId = null,
  onEvent,
}: UseCollabStreamOptions): CollabStreamStatus {
  const [status, setStatus] = useState<CollabStreamStatus>('idle');
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;
  const lastEventIdRef = useRef<number | null>(initialLastEventId ?? null);

  useEffect(() => {
    if (initialLastEventId == null) {
      return;
    }
    lastEventIdRef.current = Math.max(lastEventIdRef.current ?? 0, initialLastEventId);
  }, [initialLastEventId]);

  useEffect(() => {
    if (!enabled || !roomId || !token) {
      setStatus('idle');
      return undefined;
    }

    lastEventIdRef.current = initialLastEventId ?? null;
    let disposed = false;
    let source: SSE | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let attempt = 0;

    const updateStatus = (next: CollabStreamStatus) => {
      if (!disposed) {
        setStatus(next);
      }
    };

    const closeCurrent = () => {
      const current = source;
      source = null;
      try {
        current?.close();
      } catch {
        /* the stream is already closed */
      }
    };

    const connect = () => {
      retryTimer = undefined;
      if (disposed) {
        return;
      }
      updateStatus('connecting');

      const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
      if (lastEventIdRef.current != null) {
        headers['Last-Event-ID'] = String(lastEventIdRef.current);
      }
      const next = new SSE(collabEventsUrl(roomId, lastEventIdRef.current), {
        method: 'GET',
        headers,
      });
      source = next;

      const handleReady = (message: Event) => {
        if (disposed || source !== next) {
          return;
        }
        const ready = parseReadyEvent((message as MessageEvent).data);
        if (ready) {
          lastEventIdRef.current = Math.max(lastEventIdRef.current ?? 0, ready.lastSeq);
        }
        attempt = 0;
        updateStatus('connected');
      };

      const handleEvent = (message: Event) => {
        if (disposed || source !== next) {
          return;
        }
        const event = parseCollabStreamEvent((message as MessageEvent).data);
        if (!event) {
          return;
        }
        const rawLastEventId = (message as MessageEvent).lastEventId;
        if (event.seq != null) {
          lastEventIdRef.current = Math.max(lastEventIdRef.current ?? 0, event.seq);
        } else if (typeof rawLastEventId === 'string' && /^\d+$/.test(rawLastEventId)) {
          lastEventIdRef.current = Math.max(
            lastEventIdRef.current ?? 0,
            Number.parseInt(rawLastEventId, 10),
          );
        }
        onEventRef.current(event);
      };

      next.addEventListener('ready', handleReady);
      for (const type of COLLAB_STREAM_EVENT_TYPES) {
        next.addEventListener(type, handleEvent);
      }
      next.onerror = () => {
        if (disposed || source !== next) {
          return;
        }
        closeCurrent();
        updateStatus('disconnected');
        if (disposed) {
          return;
        }
        const delay = computeReconnectDelay(attempt);
        attempt += 1;
        retryTimer = setTimeout(connect, delay);
      };
    };

    connect();

    return () => {
      disposed = true;
      if (retryTimer != null) {
        clearTimeout(retryTimer);
      }
      closeCurrent();
    };
    // initialLastEventId is read once when the room/token changes; later updates sync via the effect above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, roomId, token]);

  return status;
}
