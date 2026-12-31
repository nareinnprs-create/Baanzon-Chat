import { useSyncExternalStore } from 'react';

/**
 * One page-level signal: the Diya session is taking the microphone.
 *
 * Dictation and Diya must never capture at the same time; the header button
 * announces the handover and the composer mic drops its take instead of
 * competing for the device.
 */
export const DIYA_OPEN_EVENT = 'baanzon:diya-open';

export function announceDiyaOpen(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(DIYA_OPEN_EVENT));
  }
}

let activeCount = 0;
const activeListeners = new Set<() => void>();

function notifyActive(): void {
  for (const listener of activeListeners) {
    listener();
  }
}

/** Page-level flag so chat autoplay can stand down while Diya holds the floor. */
export function setDiyaSessionActive(active: boolean): void {
  const next = active ? 1 : 0;
  if (next === activeCount) {
    return;
  }
  activeCount = next;
  notifyActive();
}

export function isDiyaSessionActive(): boolean {
  return activeCount > 0;
}

export function subscribeDiyaActive(listener: () => void): () => void {
  activeListeners.add(listener);
  return () => activeListeners.delete(listener);
}

/** React binding for {@link isDiyaSessionActive}. */
export function useDiyaActive(): boolean {
  return useSyncExternalStore(subscribeDiyaActive, isDiyaSessionActive, () => false);
}
