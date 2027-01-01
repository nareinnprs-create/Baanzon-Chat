import type { VisualChatDb } from './visualChat';
import {
  buildVisualContextInstructions,
  loadVisualConversationHistory,
  persistVisualTurn,
  resolveVisualConversation,
  visualChatRateLimitKey,
} from './visualChat';
import { buildSpokenLanguageHint, resolveReplyLanguage } from './visualContext';
import { VOICE_ASSISTANT_SENDER, VOICE_CONVERSATION_MODEL } from './types';

const USER_ID = 'user-1';
const CONVO_ID = '11111111-1111-4111-8111-111111111111';

function createDb(overrides: Partial<VisualChatDb> = {}): VisualChatDb {
  return {
    getConvo: jest.fn(async () => ({
      conversationId: CONVO_ID,
      user: USER_ID,
      tenantId: 'tenant-a',
      isTemporary: false,
    })),
    saveConvo: jest.fn(async () => ({})),
    getMessages: jest.fn(async () => []),
    saveMessage: jest.fn(async () => ({ _id: 'm' })),
    ...overrides,
  };
}

describe('resolveVisualConversation', () => {
  it('creates a conversation when none is supplied', async () => {
    const db = createDb();
    const result = await resolveVisualConversation({
      userId: USER_ID,
      tenantId: 'tenant-a',
      db,
      newId: () => CONVO_ID,
    });
    expect(result).toMatchObject({
      ok: true,
      conversationId: CONVO_ID,
      parentMessageId: null,
      history: [],
    });
    expect(db.saveConvo).toHaveBeenCalledWith(
      expect.objectContaining({ userId: USER_ID }),
      expect.objectContaining({ conversationId: CONVO_ID, endpoint: 'agents' }),
      expect.any(Object),
    );
  });

  it('rejects malformed conversation ids and missing conversations', async () => {
    const db = createDb();
    const invalid = await resolveVisualConversation({
      conversationId: 'not-a-uuid',
      userId: USER_ID,
      db,
      newId: () => CONVO_ID,
    });
    expect(invalid).toMatchObject({ ok: false, status: 400, error: 'invalid_conversation' });

    const missingDb = createDb({ getConvo: jest.fn(async () => null) });
    const missing = await resolveVisualConversation({
      conversationId: CONVO_ID,
      userId: USER_ID,
      db: missingDb,
      newId: () => CONVO_ID,
    });
    expect(missing).toMatchObject({ ok: false, status: 404, error: 'conversation_not_found' });
  });

  it('isolates conversations across users and tenants', async () => {
    const otherUser = createDb({
      getConvo: jest.fn(async () => ({ conversationId: CONVO_ID, user: 'someone-else' })),
    });
    const crossUser = await resolveVisualConversation({
      conversationId: CONVO_ID,
      userId: USER_ID,
      db: otherUser,
      newId: () => CONVO_ID,
    });
    expect(crossUser).toMatchObject({ ok: false, status: 404, error: 'conversation_not_found' });

    const otherTenant = createDb({
      getConvo: jest.fn(async () => ({
        conversationId: CONVO_ID,
        user: USER_ID,
        tenantId: 'tenant-b',
      })),
    });
    const crossTenant = await resolveVisualConversation({
      conversationId: CONVO_ID,
      userId: USER_ID,
      tenantId: 'tenant-a',
      db: otherTenant,
      newId: () => CONVO_ID,
    });
    expect(crossTenant).toMatchObject({ ok: false, status: 404, error: 'conversation_not_found' });
  });

  it('loads completed history and the parent message for an owned conversation', async () => {
    const db = createDb({
      getMessages: jest.fn(async () => [
        { messageId: 'm3', text: 'partial', isCreatedByUser: false, unfinished: true },
        { messageId: 'm2', text: 'Hi there', isCreatedByUser: false, createdAt: '2026-01-02' },
        { messageId: 'm1', text: 'Hello', isCreatedByUser: true, createdAt: '2026-01-01' },
      ]),
    });
    const result = await resolveVisualConversation({
      conversationId: CONVO_ID,
      userId: USER_ID,
      tenantId: 'tenant-a',
      db,
      newId: () => CONVO_ID,
    });
    expect(result).toMatchObject({
      ok: true,
      conversationId: CONVO_ID,
      parentMessageId: 'm3',
      history: [
        { role: 'user', content: 'Hello' },
        { role: 'assistant', content: 'Hi there' },
      ],
    });
  });
});

describe('loadVisualConversationHistory', () => {
  it('returns an empty history when the message read fails', async () => {
    const db = createDb({ getMessages: jest.fn(async () => Promise.reject(new Error('db down'))) });
    await expect(
      loadVisualConversationHistory({ db, userId: USER_ID, conversationId: CONVO_ID }),
    ).resolves.toEqual({ history: [], lastMessageId: null });
  });
});

describe('buildVisualContextInstructions', () => {
  const memoryConfig = {
    config: { memory: { agent: { enabled: true, provider: 'p', model: 'm' } } },
    user: {
      personalization: {
        applyToNewChats: true,
        responseStyle: 'default',
        customInstructions: 'Keep it brief.',
        savedInfo: [],
        pronunciation: [],
      },
    },
  };

  it('includes personalization and memory for a normal chat', async () => {
    const getFormattedMemories = jest.fn(async () => ({ withKeys: 'likes tea' }));
    const db = createDb({ getFormattedMemories, listIndiaRecords: jest.fn(async () => []) });
    const instructions = await buildVisualContextInstructions({
      req: memoryConfig,
      userId: USER_ID,
      isTemporary: false,
      db,
    });
    expect(instructions).toContain('Keep it brief.');
    expect(instructions).toContain('likes tea');
    expect(getFormattedMemories).toHaveBeenCalled();
  });

  it('excludes memory for temporary chats but keeps personalization', async () => {
    const getFormattedMemories = jest.fn(async () => ({ withKeys: 'likes tea' }));
    const db = createDb({ getFormattedMemories, listIndiaRecords: jest.fn(async () => []) });
    const instructions = await buildVisualContextInstructions({
      req: memoryConfig,
      userId: USER_ID,
      isTemporary: true,
      db,
    });
    expect(instructions).toContain('Keep it brief.');
    expect(instructions).not.toContain('likes tea');
    expect(getFormattedMemories).not.toHaveBeenCalled();
  });
});

describe('persistVisualTurn', () => {
  it('saves user + assistant messages and refreshes the conversation', async () => {
    const db = createDb();
    let counter = 0;
    const result = await persistVisualTurn({
      db,
      userId: USER_ID,
      conversationId: CONVO_ID,
      parentMessageId: 'parent-1',
      userText: 'what is this?',
      reply: 'A chart.',
      isTemporary: false,
      newId: () => `id-${++counter}`,
    });
    expect(result).toEqual({
      userMessageId: 'id-1',
      assistantMessageId: 'id-2',
      persisted: true,
    });
    expect(VOICE_ASSISTANT_SENDER).toBe(VOICE_CONVERSATION_MODEL);
    expect(db.saveMessage).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ userId: USER_ID }),
      expect.objectContaining({
        messageId: 'id-1',
        conversationId: CONVO_ID,
        parentMessageId: 'parent-1',
        isCreatedByUser: true,
        text: 'what is this?',
      }),
      expect.any(Object),
    );
    expect(db.saveMessage).toHaveBeenNthCalledWith(
      2,
      expect.any(Object),
      expect.objectContaining({
        messageId: 'id-2',
        parentMessageId: 'id-1',
        isCreatedByUser: false,
        sender: VOICE_ASSISTANT_SENDER,
        text: 'A chart.',
      }),
      expect.any(Object),
    );
    expect(db.saveConvo).toHaveBeenCalledWith(
      expect.any(Object),
      { conversationId: CONVO_ID },
      expect.any(Object),
    );
  });

  it('reports persisted=false when saving fails', async () => {
    const db = createDb({
      saveMessage: jest.fn(async () => Promise.reject(new Error('write failed'))),
    });
    const result = await persistVisualTurn({
      db,
      userId: USER_ID,
      conversationId: CONVO_ID,
      parentMessageId: null,
      userText: 'hi',
      reply: 'hello',
      isTemporary: false,
      newId: () => 'id',
    });
    expect(result.persisted).toBe(false);
  });
});

describe('shared language helpers', () => {
  it.each([
    ['hi', 'Hindi'],
    ['ta', 'Tamil'],
    ['ur', 'Urdu'],
    ['bn', 'Bengali'],
  ])('builds the %s language hint', (code, name) => {
    expect(buildSpokenLanguageHint(code)).toContain(name);
    expect(buildSpokenLanguageHint('en')).toBe('');
  });

  it('falls back to the reply script when the session language is missing', () => {
    expect(resolveReplyLanguage(null, 'வணக்கம்')).toBe('ta');
    expect(resolveReplyLanguage('hi', 'नमस्ते')).toBe('hi');
    expect(resolveReplyLanguage('ur', 'سلام')).toBe('ur');
    expect(resolveReplyLanguage('bn', 'নমস্কার।')).toBe('bn');
  });

  it('scopes the visual rate limit key by tenant and user', () => {
    expect(visualChatRateLimitKey('u1', 'tenant-a')).toBe('tenant-a:u1');
    expect(visualChatRateLimitKey('u1', null)).toBe('global:u1');
  });
});
