import type { AudioOverviewSegment } from './types';

/**
 * Maps the player's current time to a transcript segment. The stored timeline
 * is proportional to the audio duration, so a slight provider-duration drift
 * cannot push the highlight off the end.
 */
export function getActiveSegmentIndex(
  segments: AudioOverviewSegment[],
  currentTimeSeconds: number,
  durationSeconds: number,
  timelineDurationMs: number,
): number {
  if (!Array.isArray(segments) || segments.length === 0) {
    return -1;
  }
  const duration = durationSeconds > 0 ? durationSeconds : 0;
  const ratio = duration > 0 ? Math.min(1, Math.max(0, currentTimeSeconds / duration)) : 0;
  if (timelineDurationMs > 0) {
    const timelineMs = ratio * timelineDurationMs;
    const index = segments.findIndex(
      (segment) => timelineMs >= segment.startMs && timelineMs < segment.endMs,
    );
    if (index !== -1) {
      return index;
    }
    const last = segments[segments.length - 1];
    if (timelineMs >= last.endMs) {
      return segments.length - 1;
    }
  }
  return Math.min(segments.length - 1, Math.floor(ratio * segments.length));
}

export function formatAudioTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return '0:00';
  }
  const total = Math.floor(seconds);
  const minutes = Math.floor(total / 60);
  const remainder = total % 60;
  return `${minutes}:${remainder.toString().padStart(2, '0')}`;
}

export function formatPlaybackRate(rate: number): string {
  return `${rate}x`;
}
