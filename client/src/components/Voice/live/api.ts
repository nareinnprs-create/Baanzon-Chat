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
  if (status === 429) {
    return 'quota';
  }
  if (status >= 400 && status < 500) {
    return 'invalid';
  }
  return 'upstream';
}

export interface VisualTurnResult {
  reply: string;
  conversationId?: string;
  language?: string;
}

/**
 * Sends one spoken turn with attached camera/screen frames to the vision
 * endpoint and returns the persisted conversation metadata. Model identities
 * stay on the server; failures reuse the Diya turn error vocabulary so the
 * voice hook can surface a localized message.
 */
export async function requestVisualTurnDetailed(
  text: string,
  history: DiyaHistoryTurn[],
  signal: AbortSignal,
  token: string | undefined,
  language: string | undefined,
  frames: LiveVisualAttachmentFrame[],
  conversationId?: string | null,
): Promise<VisualTurnResult> {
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
        ...(conversationId ? { conversationId } : {}),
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
  let responseConversationId: unknown;
  let responseLanguage: unknown;
  try {
    const data = (await response.json()) as {
      reply?: unknown;
      conversationId?: unknown;
      language?: unknown;
    };
    reply = data?.reply;
    responseConversationId = data?.conversationId;
    responseLanguage = data?.language;
  } catch {
    throw new DiyaTurnError('upstream');
  }
  if (typeof reply !== 'string' || reply.trim() === '') {
    throw new DiyaTurnError('upstream');
  }
  return {
    reply: reply.trim(),
    ...(typeof responseConversationId === 'string' && responseConversationId
      ? { conversationId: responseConversationId }
      : {}),
    ...(typeof responseLanguage === 'string' && responseLanguage
      ? { language: responseLanguage }
      : {}),
  };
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
  conversationId?: string | null,
): Promise<string> {
  const result = await requestVisualTurnDetailed(
    text,
    history,
    signal,
    token,
    language,
    frames,
    conversationId,
  );
  return result.reply;
}
