import type { LiveVisualErrorCode, LiveVisualSource } from './types';
import i18n from '~/locales/i18n';
import strings from './i18n.json';

/**
 * Live visual strings. The English source lives in `./i18n.json`; once the
 * keys are promoted into the locale files the translated value wins and the
 * JSON string stays as the fallback.
 */
const KEYS = {
  controls: 'com_ui_voice_live_controls',
  cameraStart: 'com_ui_voice_live_camera_start',
  cameraStop: 'com_ui_voice_live_camera_stop',
  screenStart: 'com_ui_voice_live_screen_start',
  screenStop: 'com_ui_voice_live_screen_stop',
  snapshot: 'com_ui_voice_live_snapshot',
  stopAll: 'com_ui_voice_live_stop_all',
  preview: 'com_ui_voice_live_preview',
  previewCamera: 'com_ui_voice_live_preview_camera',
  previewScreen: 'com_ui_voice_live_preview_screen',
  statusCamera: 'com_ui_voice_live_status_camera',
  statusScreen: 'com_ui_voice_live_status_screen',
  statusBoth: 'com_ui_voice_live_status_both',
  privacy: 'com_ui_voice_live_privacy',
  badgeCamera: 'com_ui_voice_live_badge_camera',
  badgeScreen: 'com_ui_voice_live_badge_screen',
  badgeBoth: 'com_ui_voice_live_badge_both',
  badgeVisual: 'com_ui_voice_live_badge_visual',
  retry: 'com_ui_voice_live_retry',
  dismiss: 'com_ui_voice_live_dismiss',
  cameraUnsupported: 'com_ui_voice_live_camera_unsupported',
  screenUnsupported: 'com_ui_voice_live_screen_unsupported',
  cameraDenied: 'com_ui_voice_live_camera_denied',
  cameraUnavailable: 'com_ui_voice_live_camera_unavailable',
  cameraFailed: 'com_ui_voice_live_camera_failed',
  screenDenied: 'com_ui_voice_live_screen_denied',
  screenUnavailable: 'com_ui_voice_live_screen_unavailable',
  screenFailed: 'com_ui_voice_live_screen_failed',
  requestingCamera: 'com_ui_voice_live_requesting_camera',
  requestingScreen: 'com_ui_voice_live_requesting_screen',
  transcriptBadge: 'com_ui_voice_live_transcript_badge',
  pause: 'com_ui_voice_live_pause',
  resume: 'com_ui_voice_live_resume',
  blur: 'com_ui_voice_live_blur',
  unblur: 'com_ui_voice_live_unblur',
  paused: 'com_ui_voice_live_paused',
  consentIndicator: 'com_ui_voice_live_consent_indicator',
} as const satisfies Record<string, keyof typeof strings>;

export type LiveLabelKey = keyof typeof KEYS;

const untypedTranslate = i18n.t as unknown as (
  key: string,
  options?: Record<string, unknown>,
) => string;

function translate(key: LiveLabelKey, values?: Record<string, string | number>): string {
  return untypedTranslate(KEYS[key], { ...(values ?? {}), defaultValue: strings[KEYS[key]] });
}

export const LIVE_LABELS: Record<LiveLabelKey, string> = new Proxy(KEYS, {
  get: (_, key: string) => translate(key as LiveLabelKey),
});

export function formatLiveLabel(
  key: LiveLabelKey,
  values?: Record<string, string | number>,
): string {
  return translate(key, values);
}

const ERROR_KEYS: Record<LiveVisualSource, Record<LiveVisualErrorCode, LiveLabelKey>> = {
  camera: {
    denied: 'cameraDenied',
    unavailable: 'cameraUnavailable',
    unsupported: 'cameraUnsupported',
    failed: 'cameraFailed',
  },
  screen: {
    denied: 'screenDenied',
    unavailable: 'screenUnavailable',
    unsupported: 'screenUnsupported',
    failed: 'screenFailed',
  },
};

export function liveErrorMessage(source: LiveVisualSource, code: LiveVisualErrorCode): string {
  return LIVE_LABELS[ERROR_KEYS[source][code]];
}

export function liveSourceLabel(source: LiveVisualSource): string {
  return source === 'camera' ? LIVE_LABELS.badgeCamera : LIVE_LABELS.badgeScreen;
}
