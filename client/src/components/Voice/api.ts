/**
 * The one network call a Diya Orb session makes: POST `/api/diya/turn`.
 *
 * Failures are mapped to a small code vocabulary so the hook can surface a
 * human label without exposing any transport or model detail.
 */
import { voiceFetch } from '~/components/Voice/authFetch';

export type DiyaTurnErrorCode =
  | 'unavailable'
  | 'denied'
  | 'invalid'
  | 'quota'
  | 'rate'
  | 'upstream';

export class DiyaTurnError extends Error {
  code: DiyaTurnErrorCode;

  constructor(code: DiyaTurnErrorCode, message?: string) {
    super(message ?? code);
    this.name = 'DiyaTurnError';
    this.code = code;
  }
}

/** One prior turn echoed back so replies keep their context. */
export interface DiyaHistoryTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface DiyaTurnResult {
  reply: string;
  language?: string;
  voiceContextToken?: string;
}

const QUOTA_ERROR_CODES = new Set([
  'voice_quota_exhausted',
  'scribe_quota_exhausted',
  'read_aloud_limit',
]);

/** Latest server-signed orb context token, shared by turn and STT responses. */
let orbContextToken: string | null = null;

export function setOrbContextToken(token?: string | null): void {
  orbContextToken = typeof token === 'string' && token ? token : null;
}

export function getOrbContextToken(): string | null {
  return orbContextToken;
}

/** True only when a 429 body names a daily quota, not a burst rate limit. */
export async function isQuotaResponse(response: Response): Promise<boolean> {
  try {
    const body = (await response.json()) as { error?: unknown };
    return typeof body?.error === 'string' && QUOTA_ERROR_CODES.has(body.error);
  } catch {
    return false;
  }
}

/** Maps a failed response to the shared voice error vocabulary. */
export async function codeForResponse(response: Response): Promise<DiyaTurnErrorCode> {
  const status = response.status;
  if (status === 503 || status === 404) {
    return 'unavailable';
  }
  if (status === 401 || status === 403) {
    return 'denied';
  }
  if (status === 429) {
    return (await isQuotaResponse(response)) ? 'quota' : 'rate';
  }
  if (status >= 400 && status < 500) {
    return 'invalid';
  }
  return 'upstream';
}

/**
 * Sends one user utterance plus the settled history and returns reply text
 * plus any server-signed orb context token and reply language.
 */
export async function requestDiyaTurnDetailed(
  text: string,
  history: DiyaHistoryTurn[],
  signal: AbortSignal,
  token?: string,
  language?: string,
): Promise<DiyaTurnResult> {
  let response: Response;
  try {
    response = await voiceFetch('/api/diya/turn', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ text, history, ...(language ? { language } : {}) }),
      signal,
    });
  } catch (caught) {
    if (caught instanceof DOMException && caught.name === 'AbortError') {
      throw caught;
    }
    throw new DiyaTurnError('upstream');
  }
  if (!response.ok) {
    throw new DiyaTurnError(await codeForResponse(response));
  }
  let reply: unknown;
  let responseLanguage: unknown;
  let voiceContextToken: unknown;
  try {
    const data = (await response.json()) as {
      reply?: unknown;
      language?: unknown;
      voiceContextToken?: unknown;
    };
    reply = data?.reply;
    responseLanguage = data?.language;
    voiceContextToken = data?.voiceContextToken;
  } catch {
    throw new DiyaTurnError('upstream');
  }
  if (typeof reply !== 'string' || reply.trim() === '') {
    throw new DiyaTurnError('upstream');
  }
  if (typeof voiceContextToken === 'string' && voiceContextToken) {
    setOrbContextToken(voiceContextToken);
  }
  return {
    reply: reply.trim(),
    ...(typeof responseLanguage === 'string' && responseLanguage
      ? { language: responseLanguage }
      : {}),
    ...(typeof voiceContextToken === 'string' && voiceContextToken ? { voiceContextToken } : {}),
  };
}

/**
 * Sends one user utterance plus the settled history, resolves the reply text.
 * The session token is supplied by the caller (`useAuthContext`).
 */
export async function requestDiyaTurn(
  text: string,
  history: DiyaHistoryTurn[],
  signal: AbortSignal,
  token?: string,
  language?: string,
): Promise<string> {
  return (await requestDiyaTurnDetailed(text, history, signal, token, language)).reply;
}
