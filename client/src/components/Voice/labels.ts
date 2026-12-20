import i18n from '~/locales/i18n';

/**
 * Voice strings for Diya Orb, promoted into
 * `client/src/locales/en/translation.json` under the `com_ui_voice_*` keys.
 * The map resolves each key through i18next at access time, so components
 * keep the plain `VOICE_LABELS.key` API while every string stays translatable.
 */
const KEYS = {
  title: 'com_ui_voice_title',
  description: 'com_ui_voice_description',
  unsupportedTitle: 'com_ui_voice_unsupported_title',
  unsupportedDescription: 'com_ui_voice_unsupported_description',
  idleTitle: 'com_ui_voice_idle_title',
  idleDescription: 'com_ui_voice_idle_description',
  start: 'com_ui_voice_start',
  stop: 'com_ui_voice_stop',
  pressToTalk: 'com_ui_voice_press_to_talk',
  releaseToStop: 'com_ui_voice_release_to_stop',
  statusIdle: 'com_ui_voice_status_idle',
  statusConnecting: 'com_ui_voice_status_connecting',
  statusListening: 'com_ui_voice_status_listening',
  statusThinking: 'com_ui_voice_status_thinking',
  statusSpeaking: 'com_ui_voice_status_speaking',
  statusMuted: 'com_ui_voice_status_muted',
  statusError: 'com_ui_voice_status_error',
  statusUnsupported: 'com_ui_voice_status_unsupported',
  mute: 'com_ui_voice_mute',
  unmute: 'com_ui_voice_unmute',
  micLevel: 'com_ui_voice_mic_level',
  bargeIn: 'com_ui_voice_barge_in',
  bargeInActive: 'com_ui_voice_barge_in_active',
  transcriptHeading: 'com_ui_voice_transcript_heading',
  language: 'com_ui_voice_language',
  languageAuto: 'com_ui_voice_language_auto',
  transcriptEmpty: 'com_ui_voice_transcript_empty',
  speakerYou: 'com_ui_voice_speaker_you',
  speakerAssistant: 'com_ui_voice_speaker_assistant',
  errorTitle: 'com_ui_voice_error_title',
  errorDescription: 'com_ui_voice_error_description',
  quotaReached: 'com_ui_voice_quota_orb',
  micPermissionDenied: 'com_ui_voice_mic_permission_denied',
  micUnavailable: 'com_ui_voice_mic_unavailable',
  turnUnavailable: 'com_ui_voice_turn_unavailable',
  turnDenied: 'com_ui_voice_turn_denied',
  turnInvalid: 'com_ui_voice_turn_invalid',
  turnUpstream: 'com_ui_voice_turn_upstream',
  speakFailed: 'com_ui_voice_speak_failed',
  turnTimeout: 'com_ui_voice_turn_timeout',
  retry: 'com_ui_voice_retry',
  announceConnecting: 'com_ui_voice_announce_connecting',
  announceListening: 'com_ui_voice_announce_listening',
  announceSpeaking: 'com_ui_voice_announce_speaking',
  announceMuted: 'com_ui_voice_announce_muted',
  announceIdle: 'com_ui_voice_announce_idle',
  announceBargeIn: 'com_ui_voice_announce_barge_in',
  /* Realtime (server cascade) surface */
  openMode: 'com_ui_voice_open_mode',
  endSession: 'com_ui_voice_end_session',
  close: 'com_ui_voice_close',
  captions: 'com_ui_voice_captions',
  voicePicker: 'com_ui_voice_voice_picker',
  remaining: 'com_ui_voice_remaining',
  connectingHint: 'com_ui_voice_rt_connecting',
  listeningHint: 'com_ui_voice_rt_listening',
  speakingHint: 'com_ui_voice_rt_speaking',
  mutedHint: 'com_ui_voice_rt_muted',
  errorHint: 'com_ui_voice_rt_error',
  connectionLost: 'com_ui_voice_connection_lost',
  connectionFailed: 'com_ui_voice_connection_failed',
  /* Unified workspace and shared voice surface */
  controls: 'com_ui_voice_controls',
  quotaTitle: 'com_ui_voice_quota_title',
  recentHeading: 'com_ui_voice_recent_heading',
  recentEmpty: 'com_ui_voice_recent_empty',
  helpTitle: 'com_ui_voice_help_title',
  tipSpeak: 'com_ui_voice_tip_speak',
  tipInterrupt: 'com_ui_voice_tip_interrupt',
  tipLanguage: 'com_ui_voice_tip_language',
} as const satisfies Record<string, string>;

export type VoiceLabelKey = keyof typeof KEYS;

/**
 * English fallbacks for strings added after the locale files shipped. Once the
 * keys land in `translation.json` the locale value wins; until then the UI
 * still shows readable copy instead of raw keys.
 */
const DEFAULTS: Partial<Record<VoiceLabelKey, string>> = {
  controls: 'Voice controls',
  quotaTitle: 'Daily voice minutes used',
  recentHeading: 'Recent',
  recentEmpty: 'Your recent exchanges will appear here.',
  helpTitle: 'How it works',
  tipSpeak: 'Tap the orb and speak naturally. Diya replies out loud.',
  tipInterrupt: 'Speak over Diya or press Interrupt to cut in.',
  tipLanguage: 'Pin a language if auto-detect misses yours.',
};

/** i18next's typed resources only know keys already present in translation.json. */
const untypedTranslate = i18n.t as unknown as (
  key: string,
  options?: Record<string, unknown>,
) => string;

function translate(key: VoiceLabelKey, values?: Record<string, string | number>): string {
  const fallback = DEFAULTS[key];
  if (fallback != null) {
    return untypedTranslate(KEYS[key], { ...(values ?? {}), defaultValue: fallback });
  }
  return untypedTranslate(KEYS[key], values);
}

export const VOICE_LABELS: Record<VoiceLabelKey, string> = new Proxy(KEYS, {
  get: (_, key: string) => translate(key as VoiceLabelKey),
});

/** Interpolates i18next `{{token}}` placeholders declared in the resource strings. */
export function formatVoiceLabel(
  key: VoiceLabelKey,
  values?: Record<string, string | number>,
): string {
  return translate(key, values);
}
