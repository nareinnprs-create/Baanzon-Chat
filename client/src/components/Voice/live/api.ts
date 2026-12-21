import type { DiyaTurnErrorCode } from '~/components/Voice/api';
import type { DiyaHistoryTurn } from '~/components/Voice/api';
import type { LiveVisualAttachmentFrame } from './types';
import { voiceFetch } from '~/components/Voice/authFetch';
import { DiyaTurnError } from '~/components/Voice/api';

function codeForStatus(status: number): DiyaTurnErrorCode {
  if (status === 503 || status === 404) {
    return 'unavailable';
  }
  if (status === 401 || status === 403) {
    return 'denied';
  }
  if (status >= 400 && status < 500) {
    return 'invalid';
  }
  return 'upstream';
}

/**
 * Sends one spoken turn with attached camera/screen frames to the vision
 * endpoint. Model identities stay on the server; failures reuse the Diya turn
 * error vocabulary so the voice hook can surface a localized message.
 */
export async function requestVisualTurn(
  text: string,
  history: DiyaHistoryTurn[],
  signal: AbortSignal,
  token: string | undefined,
  language: string | undefined,
  frames: LiveVisualAttachmentFrame[],
): Promise<string> {
  let response: Response;
  try {
    response = await voiceFetch('/api/voice/live/turn', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        text,
        history,
        ...(language ? { language } : {}),
        frames: frames.map((frame) => ({
          image: frame.image,
          mimeType: frame.mimeType,
          source: frame.source,
        })),
      }),
      signal,
    });
  } catch (caught) {
    if (caught instanceof DOMException && caught.name === 'AbortError') {
      throw caught;
    }
    throw new DiyaTurnError('upstream');
  }
  if (!response.ok) {
    throw new DiyaTurnError(codeForStatus(response.status));
  }
  let reply: unknown;
  try {
    const data = (await response.json()) as { reply?: unknown };
    reply = data?.reply;
  } catch {
    throw new DiyaTurnError('upstream');
  }
  if (typeof reply !== 'string' || reply.trim() === '') {
    throw new DiyaTurnError('upstream');
  }
  return reply.trim();
}
