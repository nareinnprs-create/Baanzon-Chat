/**
 * Diya audio client: speech in (server Whisper) and speech out (server TTS).
 *
 * Both legs talk to our API, so the device never contributes a voice, a
 * locale or a language pack - every user hears the same fixed female voice
 * per language, and any language the server supports is recognized and
 * spoken regardless of browser settings.
 */

import { voiceFetch } from '~/components/Voice/authFetch';

const SCRIPT_LANG: Array<[RegExp, string]> = [
  [/[\u0900-\u097F]/, 'hi'],
  [/[\u0980-\u09FF]/, 'bn'],
  [/[\u0A00-\u0A7F]/, 'pa'],
  [/[\u0A80-\u0AFF]/, 'gu'],
  [/[\u0B00-\u0B7F]/, 'or'],
  [/[\u0B80-\u0BFF]/, 'ta'],
  [/[\u0C00-\u0C7F]/, 'te'],
  [/[\u0C80-\u0CFF]/, 'kn'],
  [/[\u0D00-\u0D7F]/, 'ml'],
];

/**
 * Languages the server can speak. A detected code outside this set is either
 * a Whisper mistake or a language the product does not voice, so it must never
 * become the session language.
 */
export const SUPPORTED_VOICE_LANGS: ReadonlySet<string> = new Set([
  'en',
  'hi',
  'es',
  'fr',
  'it',
  'pt',
  'ja',
  'zh',
  'ta',
  'te',
  'bn',
  'gu',
  'kn',
  'ml',
  'pa',
  'or',
  'as',
  'mr',
  'ur',
  'mai',
]);

/** Normalizes a language tag to a supported voice code (`mai`, `ta`, `ur`). */
export function normalizeVoiceLang(code: string | null | undefined): string | null {
  const base = String(code ?? '')
    .toLowerCase()
    .trim()
    .split(/[-_]/)[0];
  if (SUPPORTED_VOICE_LANGS.has(base)) {
    return base;
  }
  const short = base.slice(0, 2);
  return SUPPORTED_VOICE_LANGS.has(short) ? short : null;
}

export function isSupportedVoiceLang(code: string | null | undefined): boolean {
  return normalizeVoiceLang(code) != null;
}

/** Language of a text by its script; Latin text stays English. */
export function detectLang(text: string, fallback = 'en'): string {
  for (const [pattern, lang] of SCRIPT_LANG) {
    if (pattern.test(text)) {
      return lang;
    }
  }
  return fallback;
}

function authHeaders(token?: string | null): Record<string, string> {
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function blobToBase64(blob: Blob): Promise<string> {
  // FileReader works in every target browser and in jsdom, unlike Blob.arrayBuffer.
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error ?? new Error('could not read audio'));
    reader.readAsDataURL(blob);
  });
}

export interface TranscriptionResult {
  text: string;
  language: string | null;
  /** Short-lived signed orb context token for the reply's /tts calls. */
  voiceContextToken?: string;
}

/**
 * The daily budget is gone. Callers map this to "limit reached, resets
 * tomorrow" instead of a generic failure, which is what a 429 used to look
 * like on all three voice surfaces.
 */
export type VoiceQuotaScope = 'voice' | 'scribe' | 'read_aloud';

export class VoiceQuotaError extends Error {
  scope: VoiceQuotaScope;

  constructor(scope: VoiceQuotaScope) {
    super(`voice quota exhausted: ${scope}`);
    this.name = 'VoiceQuotaError';
    this.scope = scope;
  }
}

/**
 * Only a 429 that names a daily budget is a quota error. A rate-limiter 429
 * (`{ message }`) is a transient burst limit and must not claim the day's
 * budget is spent.
 */
async function quotaScopeFor(response: Response): Promise<'voice' | 'scribe' | null> {
  const body = (await response.json().catch(() => ({}))) as { error?: unknown };
  if (body?.error === 'scribe_quota_exhausted') {
    return 'scribe';
  }
  if (body?.error === 'voice_quota_exhausted') {
    return 'voice';
  }
  return null;
}

/** Speech in: audio blob -> transcript (+ detected language). */
export async function transcribeAudio(
  blob: Blob,
  token?: string | null,
  language?: string,
  purpose: 'orb' | 'scribe' = 'orb',
): Promise<TranscriptionResult> {
  const audio = await blobToBase64(blob);
  const normalized = normalizeVoiceLang(language);
  let response: Response;
  if (normalized === 'ur') {
    // Pinned Urdu uses the dedicated Bhashini route; fall back to /stt when
    // Bhashini is unconfigured on this deployment.
    response = await voiceFetch('/api/voice/stt/urdu', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders(token) },
      body: JSON.stringify({ audio, purpose }),
    });
    if (response.status === 503) {
      response = await voiceFetch('/api/voice/stt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders(token) },
        body: JSON.stringify({ audio, purpose, language: 'ur' }),
      });
    }
  } else {
    response = await voiceFetch('/api/voice/stt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders(token) },
      body: JSON.stringify({ audio, purpose, ...(language ? { language } : {}) }),
    });
  }
  if (response.status === 429) {
    const scope = await quotaScopeFor(response);
    if (scope) {
      throw new VoiceQuotaError(scope);
    }
    throw new Error(`transcription failed (${response.status})`);
  }
  if (response.status === 422) {
    // The server refused the clip: no speech, a known Whisper artifact, or a
    // language it cannot speak. Silence is the right outcome, not an error.
    return { text: '', language: null };
  }
  if (!response.ok) {
    throw new Error(`transcription failed (${response.status})`);
  }
  const data = await response.json();
  return {
    text: typeof data?.text === 'string' ? data.text : '',
    language: typeof data?.language === 'string' ? data.language : null,
    ...(typeof data?.voiceContextToken === 'string' && data.voiceContextToken
      ? { voiceContextToken: data.voiceContextToken }
      : {}),
  };
}

/** Speech out: text -> playable audio blob in the fixed Diya voice. */
export async function synthesizeSpeech(
  text: string,
  lang: string,
  token?: string | null,
  purpose: 'orb' | 'read_aloud' = 'read_aloud',
  voiceContextToken?: string | null,
): Promise<Blob> {
  const response = await voiceFetch('/api/voice/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders(token) },
    body: JSON.stringify({
      text,
      lang,
      purpose,
      ...(voiceContextToken ? { voiceContextToken } : {}),
    }),
  });
  if (response.status === 429) {
    const body = (await response.json().catch(() => ({}))) as { error?: unknown };
    if (body?.error === 'read_aloud_limit') {
      throw new VoiceQuotaError('read_aloud');
    }
    throw new Error(`speech synthesis failed (${response.status})`);
  }
  if (!response.ok) {
    throw new Error(`speech synthesis failed (${response.status})`);
  }
  return response.blob();
}
