import type { VoiceStatus } from './types';
import { VOICE_LABELS as L } from './labels';

/** Statuses during which the microphone session is live. */
export const ACTIVE_VOICE_STATUSES: readonly VoiceStatus[] = [
  'connecting',
  'listening',
  'thinking',
  'speaking',
  'muted',
];

export function isVoiceActive(status: VoiceStatus): boolean {
  return ACTIVE_VOICE_STATUSES.includes(status);
}

export const VOICE_STATUS_LABELS: Record<VoiceStatus, string> = {
  idle: L.statusIdle,
  connecting: L.statusConnecting,
  listening: L.statusListening,
  thinking: L.statusThinking,
  speaking: L.statusSpeaking,
  muted: L.statusMuted,
  error: L.statusError,
  unsupported: L.statusUnsupported,
  offline: L.statusOffline,
  interrupted: L.statusInterrupted,
};

/**
 * Semantic text tone per lifecycle status, shared by the status pill, orb
 * stage and waveform so every voice surface speaks the same colour language.
 */
export function voiceStatusTone(status: VoiceStatus): string {
  switch (status) {
    case 'listening':
      return 'text-brand-celadon';
    case 'speaking':
      return 'text-accent-primary';
    case 'thinking':
      return 'text-status-warning';
    case 'connecting':
      return 'text-status-info';
    case 'error':
      return 'text-status-error';
    case 'offline':
      return 'text-status-warning';
    case 'interrupted':
      return 'text-status-warning';
    case 'muted':
    case 'unsupported':
    case 'idle':
    default:
      return 'text-text-secondary';
  }
}

/** True when the surfaced error is the daily voice-minutes cap. */
export function isQuotaError(error: string | null | undefined): boolean {
  return error != null && error === L.quotaReached;
}
