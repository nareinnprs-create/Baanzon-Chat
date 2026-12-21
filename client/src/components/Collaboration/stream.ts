import type { CollabStreamEvent } from './types';

export const INITIAL_RECONNECT_DELAY_MS = 1000;
export const MAX_RECONNECT_DELAY_MS = 15000;
export const RECONNECT_BACKOFF_FACTOR = 2;
export const COLLAB_POLL_INTERVAL_MS = 5000;
export const COLLAB_PRESENCE_HEARTBEAT_MS = 20000;

export const COLLAB_STREAM_EVENT_TYPES = [
  'comment.created',
  'comment.resolved',
  'comment.deleted',
  'draft.updated',
  'presence.updated',
  'presence.left',
  'member.added',
  'member.removed',
  'activity',
] as const;

export type CollabStreamEventType = (typeof COLLAB_STREAM_EVENT_TYPES)[number];

export function computeReconnectDelay(attempt: number): number {
  const safeAttempt = Number.isFinite(attempt) && attempt > 0 ? Math.floor(attempt) : 0;
  const delay = INITIAL_RECONNECT_DELAY_MS * Math.pow(RECONNECT_BACKOFF_FACTOR, safeAttempt);
  return Math.min(delay, MAX_RECONNECT_DELAY_MS);
}

export function parseCollabStreamEvent(raw: unknown): CollabStreamEvent | null {
  let value: unknown = raw;
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (value == null || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  const candidate = value as Record<string, unknown>;
  if (typeof candidate.roomId !== 'string' || typeof candidate.type !== 'string') {
    return null;
  }
  if (typeof candidate.actor !== 'string') {
    return null;
  }
  const seq = candidate.seq;
  if (seq !== null && (typeof seq !== 'number' || !Number.isFinite(seq))) {
    return null;
  }
  const payload =
    candidate.payload != null &&
    typeof candidate.payload === 'object' &&
    !Array.isArray(candidate.payload)
      ? (candidate.payload as Record<string, unknown>)
      : {};
  return {
    seq: seq as number | null,
    roomId: candidate.roomId,
    type: candidate.type,
    actor: candidate.actor,
    payload,
    createdAt:
      typeof candidate.createdAt === 'string' ? candidate.createdAt : new Date().toISOString(),
  };
}

export function parseReadyEvent(raw: unknown): { roomId: string; lastSeq: number } | null {
  let value: unknown = raw;
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (value == null || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  const candidate = value as Record<string, unknown>;
  if (typeof candidate.roomId !== 'string' || typeof candidate.lastSeq !== 'number') {
    return null;
  }
  return { roomId: candidate.roomId, lastSeq: candidate.lastSeq };
}
