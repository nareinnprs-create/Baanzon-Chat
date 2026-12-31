import type { VoiceTier } from './types';

/**
 * Daily voice minutes per tier. Voice bills active session time and costs
 * more per minute than images, so caps are ~2x the image caps at every tier.
 */
export const VOICE_TIER_MINUTES: Record<VoiceTier, number> = {
  free: 10,
  lite: 30,
  pro: 120,
  enterprise: 400,
};

/** Dictation (scribe) daily budget multiple over the voice minute cap. */
export const SCRIBE_TIER_MULTIPLE = 3;

/** Read-aloud daily character caps per tier. */
export const TTS_DAILY_CHARS: Record<VoiceTier, number> = {
  free: 20000,
  lite: 50000,
  pro: 150000,
  enterprise: 300000,
};

/** Day boundary for usage caps: midnight IST (matches chat + image caps). */
export const voiceDayKey = (d: Date = new Date()): string =>
  d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

export function normalizeTier(tier?: string | null): VoiceTier {
  const t = String(tier || 'free').toLowerCase();
  return t === 'lite' || t === 'pro' || t === 'enterprise' ? t : 'free';
}

/** Seconds the user may still use today given seconds already consumed. */
export function remainingSeconds(
  tier: VoiceTier,
  usedSeconds: number,
  tierMinutes?: Partial<Record<VoiceTier, number>>,
): number {
  const capMinutes = tierMinutes?.[tier] ?? VOICE_TIER_MINUTES[tier];
  return Math.max(0, capMinutes * 60 - usedSeconds);
}

/** Scribe (dictation) daily cap in seconds, scaled off the voice minute cap. */
export function scribeCapSeconds(
  tier: VoiceTier,
  tierMinutes?: Partial<Record<VoiceTier, number>>,
  multiple: number = SCRIBE_TIER_MULTIPLE,
): number {
  const minutes = tierMinutes?.[tier] ?? VOICE_TIER_MINUTES[tier] ?? 10;
  const factor = Number.isFinite(multiple) && multiple > 0 ? multiple : SCRIBE_TIER_MULTIPLE;
  return Math.round(minutes * factor * 60);
}

export function ttsCapChars(tier: VoiceTier): number {
  return TTS_DAILY_CHARS[tier] ?? TTS_DAILY_CHARS.free;
}
