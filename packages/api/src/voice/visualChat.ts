/**
 * Conversation-backed visual voice turns.
 *
 * The browser sends camera/screen frames with a conversationId; this module
 * verifies ownership/tenant, loads persisted history plus chat memory and
 * personalization (respecting temporary-chat memory exclusion), and persists
 * the user and assistant messages back into the conversation.
 *
 * Storage is injected by the API route so this package stays free of
 * data-schemas imports.
 */
import { logger, isMemoryAgentEnabled } from '@librechat/data-schemas';
import { VOICE_ASSISTANT_SENDER, VOICE_CONVERSATION_MODEL } from './types';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface VisualConversationRecord {
  conversationId: string;
  user?: string | null;
  tenantId?: string | null;
  isTemporary?: boolean;
}

export interface VisualStoredMessage {
  messageId?: string;
  text?: string;
  isCreatedByUser?: boolean;
  sender?: string;
  unfinished?: boolean;
  error?: boolean;
  createdAt?: string | Date;
}

export interface VisualChatDb {
  getConvo: (
    userId: string,
    conversationId: string,
  ) => Promise<VisualConversationRecord | null | undefined>;
  saveConvo: (
    ctx: { userId: string; isTemporary?: boolean; interfaceConfig?: unknown },
    convo: Record<string, unknown>,
    meta?: Record<string, unknown>,
  ) => Promise<unknown>;
  getMessages: (
    filter: { user: string; conversationId: string },
    select?: string,
    options?: { sort?: Record<string, number>; limit?: number },
  ) => Promise<VisualStoredMessage[] | null | undefined>;
  saveMessage: (
    ctx: { userId: string; isTemporary?: boolean; interfaceConfig?: unknown },
    message: Record<string, unknown>,
    meta?: { context?: string },
  ) => Promise<unknown>;
  getFormattedMemories?: (params: {
    userId: string;
  }) => Promise<{ withKeys?: string; withoutKeys?: string } | null | undefined>;
  listIndiaRecords?: (
    userId: string,
    kind: string,
    options?: { limit?: number; sort?: 'asc' | 'desc' },
  ) => Promise<Array<{ id?: string; data?: Record<string, unknown> }> | null | undefined>;
}

export type VisualConversationResult =
  | {
      ok: true;
      conversationId: string;
      isTemporary: boolean;
      parentMessageId: string | null;
      history: Array<{ role: 'user' | 'assistant'; content: string }>;
    }
  | { ok: false; status: number; error: string; message: string };

export async function resolveVisualConversation(params: {
  conversationId?: unknown;
  userId: string;
  tenantId?: string | null;
  isTemporary?: boolean;
  interfaceConfig?: unknown;
  db: VisualChatDb;
  newId: () => string;
}): Promise<VisualConversationResult> {
  const { db, userId, tenantId, interfaceConfig } = params;
  const requested =
    typeof params.conversationId === 'string' ? params.conversationId.trim() : undefined;
  if (params.conversationId != null && typeof params.conversationId !== 'string') {
    return {
      ok: false,
      status: 400,
      error: 'invalid_conversation',
      message: 'conversationId must be a string.',
    };
  }
  if (requested != null && requested !== '') {
    if (!UUID_RE.test(requested)) {
      return {
        ok: false,
        status: 400,
        error: 'invalid_conversation',
        message: 'conversationId is not a valid id.',
      };
    }
    let convo: VisualConversationRecord | null | undefined;
    try {
      convo = await db.getConvo(userId, requested);
    } catch (error) {
      logger.warn(`[voice-live] conversation lookup failed: ${(error as Error).message}`);
      return {
        ok: false,
        status: 500,
        error: 'conversation_unavailable',
        message: 'Could not load that conversation.',
      };
    }
    if (convo == null) {
      return {
        ok: false,
        status: 404,
        error: 'conversation_not_found',
        message: 'Conversation not found.',
      };
    }
    if (convo.user != null && String(convo.user) !== userId) {
      return {
        ok: false,
        status: 404,
        error: 'conversation_not_found',
        message: 'Conversation not found.',
      };
    }
    if (
      tenantId != null &&
      tenantId !== '' &&
      convo.tenantId != null &&
      convo.tenantId !== tenantId
    ) {
      return {
        ok: false,
        status: 404,
        error: 'conversation_not_found',
        message: 'Conversation not found.',
      };
    }
    const isTemporary = convo.isTemporary === true || params.isTemporary === true;
    const { history, lastMessageId } = await loadVisualConversationHistory({
      db,
      userId,
      conversationId: requested,
    });
    return {
      ok: true,
      conversationId: requested,
      isTemporary,
      parentMessageId: lastMessageId,
      history,
    };
  }

  const conversationId = params.newId();
  const isTemporary = params.isTemporary === true;
  try {
    await db.saveConvo(
      { userId, isTemporary, interfaceConfig },
      {
        conversationId,
        endpoint: 'agents',
        model: VOICE_CONVERSATION_MODEL,
        title: 'Voice chat',
      },
      { context: 'voice-live - new visual conversation' },
    );
  } catch (error) {
    logger.warn(`[voice-live] conversation create failed: ${(error as Error).message}`);
    return {
      ok: false,
      status: 500,
      error: 'conversation_unavailable',
      message: 'Could not start a conversation for this turn.',
    };
  }
  return {
    ok: true,
    conversationId,
    isTemporary,
    parentMessageId: null,
    history: [],
  };
}

export async function loadVisualConversationHistory(params: {
  db: VisualChatDb;
  userId: string;
  conversationId: string;
  limit?: number;
}): Promise<{
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  lastMessageId: string | null;
}> {
  const limit = Math.min(Math.max(params.limit ?? 12, 1), 16);
  let docs: VisualStoredMessage[] | null | undefined;
  try {
    docs = await params.db.getMessages(
      { user: params.userId, conversationId: params.conversationId },
      'messageId sender text isCreatedByUser unfinished error createdAt',
      { sort: { createdAt: -1 }, limit },
    );
  } catch (error) {
    logger.warn(`[voice-live] history load failed: ${(error as Error).message}`);
    return { history: [], lastMessageId: null };
  }
  const recent = Array.isArray(docs) ? [...docs].reverse() : [];
  const lastMessageId =
    recent.length > 0 && typeof recent[recent.length - 1]?.messageId === 'string'
      ? (recent[recent.length - 1].messageId as string)
      : null;
  const history: Array<{ role: 'user' | 'assistant'; content: string }> = [];
  for (const message of recent) {
    if (message?.error === true || message?.unfinished === true) {
      continue;
    }
    const text = typeof message?.text === 'string' ? message.text.trim() : '';
    if (text === '') {
      continue;
    }
    const role =
      message.isCreatedByUser === true || message.sender === 'User' ? 'user' : 'assistant';
    history.push({ role, content: text.slice(0, 4000) });
  }
  return { history, lastMessageId };
}

/**
 * Chat memory + personalization instructions for a visual turn. Temporary
 * chats keep the same memory exclusion as normal chat via getRequestMemories.
 */
export async function buildVisualContextInstructions(params: {
  req: Record<string, unknown>;
  userId: string;
  isTemporary: boolean;
  db: VisualChatDb;
}): Promise<string> {
  const sections: string[] = [];
  try {
    // Lazy-load chat memory/personalization modules: importing them at package
    // load pulls in the agent runtime and keeps short-lived CLIs alive.
    const { buildUserPersonalizationInstructions } = await import('../personalization/prompt');
    const personalization = buildUserPersonalizationInstructions(
      (params.req as { user?: Parameters<typeof buildUserPersonalizationInstructions>[0] }).user,
    );
    if (personalization) {
      sections.push(personalization);
    }
  } catch (error) {
    logger.warn(`[voice-live] personalization load failed: ${(error as Error).message}`);
  }

  const config = (params.req as { config?: { memory?: unknown } }).config;
  const memoryEnabled = isMemoryAgentEnabled(
    config?.memory as Parameters<typeof isMemoryAgentEnabled>[0],
  );
  if (memoryEnabled && typeof params.db.getFormattedMemories === 'function') {
    try {
      const { getRequestMemories } = await import('../agents/memory');
      const requestLike = {
        resolvedConversation: { isTemporary: params.isTemporary },
        body: { isTemporary: params.isTemporary },
      };
      const memories = await getRequestMemories({
        req: requestLike,
        userId: params.userId,
        getFormattedMemories: params.db.getFormattedMemories as unknown as Parameters<
          typeof getRequestMemories
        >[0]['getFormattedMemories'],
        listIndiaRecords: params.db.listIndiaRecords,
      });
      if (memories.withKeys) {
        sections.push(`# Existing memory about the user\n${memories.withKeys}`);
      }
    } catch (error) {
      logger.warn(`[voice-live] memory load failed: ${(error as Error).message}`);
    }
  }
  return sections.join('\n\n');
}

export async function persistVisualTurn(params: {
  db: VisualChatDb;
  userId: string;
  conversationId: string;
  parentMessageId: string | null;
  userText: string;
  reply: string;
  isTemporary: boolean;
  interfaceConfig?: unknown;
  sources?: readonly string[];
  newId: () => string;
}): Promise<{ userMessageId: string; assistantMessageId: string; persisted: boolean }> {
  const userMessageId = params.newId();
  const assistantMessageId = params.newId();
  const ctx = {
    userId: params.userId,
    isTemporary: params.isTemporary,
    interfaceConfig: params.interfaceConfig,
  };
  try {
    const userSaved = await params.db.saveMessage(
      ctx,
      {
        messageId: userMessageId,
        conversationId: params.conversationId,
        parentMessageId: params.parentMessageId,
        sender: 'User',
        isCreatedByUser: true,
        text: params.userText,
        error: false,
        unfinished: false,
        user: params.userId,
      },
      { context: 'voice-live - user visual message' },
    );
    if (!userSaved) {
      return { userMessageId, assistantMessageId, persisted: false };
    }
    const assistantSaved = await params.db.saveMessage(
      ctx,
      {
        messageId: assistantMessageId,
        conversationId: params.conversationId,
        parentMessageId: userMessageId,
        sender: VOICE_ASSISTANT_SENDER,
        isCreatedByUser: false,
        text: params.reply,
        error: false,
        unfinished: false,
        user: params.userId,
      },
      { context: 'voice-live - assistant visual message' },
    );
    if (!assistantSaved) {
      return { userMessageId, assistantMessageId, persisted: false };
    }
    await params.db.saveConvo(
      ctx,
      { conversationId: params.conversationId },
      { context: 'voice-live - persist visual turn' },
    );
    return { userMessageId, assistantMessageId, persisted: true };
  } catch (error) {
    logger.warn(`[voice-live] persistence failed: ${(error as Error).message}`);
    return { userMessageId, assistantMessageId, persisted: false };
  }
}

export function visualChatRateLimitKey(userId: string, tenantId?: string | null): string {
  return `${tenantId != null && tenantId !== '' ? tenantId : 'global'}:${userId}`;
}
