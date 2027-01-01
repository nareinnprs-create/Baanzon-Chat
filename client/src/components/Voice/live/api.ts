import type { DiyaHistoryTurn } from '~/components/Voice/api';
import type { LiveVisualAttachmentFrame } from './types';
import { DiyaTurnError, codeForResponse, setOrbContextToken } from '~/components/Voice/api';
import { voiceFetch } from '~/components/Voice/authFetch';

export interface VisualTurnResult {
  reply: string;
  conversationId?: string;
  language?: string;
  voiceContextToken?: string;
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
    throw new DiyaTurnError(await codeForResponse(response));
  }
  let reply: unknown;
  let responseConversationId: unknown;
  let responseLanguage: unknown;
  let voiceContextToken: unknown;
  try {
    const data = (await response.json()) as {
      reply?: unknown;
      conversationId?: unknown;
      language?: unknown;
      voiceContextToken?: unknown;
    };
    reply = data?.reply;
    responseConversationId = data?.conversationId;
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
    ...(typeof responseConversationId === 'string' && responseConversationId
      ? { conversationId: responseConversationId }
      : {}),
    ...(typeof responseLanguage === 'string' && responseLanguage
      ? { language: responseLanguage }
      : {}),
    ...(typeof voiceContextToken === 'string' && voiceContextToken ? { voiceContextToken } : {}),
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
