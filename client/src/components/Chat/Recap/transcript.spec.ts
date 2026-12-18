import type { TMessage } from 'librechat-data-provider';
import {
  RECAP_MAX_TRANSCRIPT_LENGTH,
  buildRecapTranscript,
  extractRecapMessageText,
  getRecapBranchKeys,
} from './transcript';

const msg = (overrides: Partial<TMessage> & Record<string, unknown>): TMessage =>
  ({
    messageId: 'm1',
    conversationId: 'convo-1',
    parentMessageId: null,
    isCreatedByUser: false,
    text: '',
    ...overrides,
  }) as TMessage;

describe('extractRecapMessageText', () => {
  it('reads message.text', () => {
    expect(extractRecapMessageText(msg({ text: 'plain text' }))).toBe('plain text');
  });

  it('reads text and think parts from array content, ignoring tool calls', () => {
    const message = msg({
      content: [
        { type: 'text', text: 'hello ' },
        { type: 'think', think: { value: 'pondering' } },
        { type: 'text', text: { value: 'world' } },
        { type: 'tool_call', tool_call: { id: 'call-1' } },
      ] as TMessage['content'],
    });
    expect(extractRecapMessageText(message)).toBe('hello ponderingworld');
  });

  it('falls back to message.text when content has no text', () => {
    const message = msg({
      text: 'fallback',
      content: [{ type: 'tool_call', tool_call: { id: 'call-1' } }] as TMessage['content'],
    });
    expect(extractRecapMessageText(message)).toBe('fallback');
  });
});

describe('buildRecapTranscript', () => {
  it('includes only the active branch, oldest first', () => {
    const messages = [
      msg({ messageId: 'U1', parentMessageId: null, isCreatedByUser: true, text: 'hello' }),
      msg({ messageId: 'R1', parentMessageId: 'U1', text: 'answer one' }),
      msg({ messageId: 'U2', parentMessageId: null, isCreatedByUser: true, text: 'regen hello' }),
      msg({ messageId: 'R2', parentMessageId: 'U2', text: 'answer two' }),
      msg({ messageId: 'R1b', parentMessageId: 'U1', text: 'answer one alt' }),
    ];

    expect(buildRecapTranscript(messages, 'convo-1')).toBe(
      'User: regen hello\nAssistant: answer two',
    );
    expect(buildRecapTranscript(messages, 'convo-1', (key) => (key === 'convo-1' ? 1 : 0))).toBe(
      'User: hello\nAssistant: answer one alt',
    );
    expect(
      buildRecapTranscript(messages, 'convo-1', (key) => {
        if (key === 'convo-1') return 1;
        if (key === 'U1') return 1;
        return 0;
      }),
    ).toBe('User: hello\nAssistant: answer one');
  });

  it('excludes system, tool, and empty messages', () => {
    const messages = [
      msg({ messageId: 'U1', isCreatedByUser: true, text: 'hi' }),
      msg({ messageId: 'S1', parentMessageId: 'U1', sender: 'System', text: 'system note' }),
      msg({ messageId: 'T1', parentMessageId: 'U1', sender: 'Tool', text: 'tool output' }),
      msg({
        messageId: 'R1',
        parentMessageId: 'U1',
        content: [{ type: 'text', text: 'reply' }] as TMessage['content'],
      }),
      msg({ messageId: 'E1', parentMessageId: 'R1', text: '   ' }),
    ];

    expect(buildRecapTranscript(messages, 'convo-1')).toBe('User: hi\nAssistant: reply');
  });

  it('caps the transcript at the route limit', () => {
    const messages = [
      msg({
        messageId: 'U1',
        isCreatedByUser: true,
        text: 'a'.repeat(RECAP_MAX_TRANSCRIPT_LENGTH),
      }),
    ];
    expect(buildRecapTranscript(messages, 'convo-1')).toHaveLength(RECAP_MAX_TRANSCRIPT_LENGTH);
  });

  it('returns an empty transcript for empty input', () => {
    expect(buildRecapTranscript(undefined, 'convo-1')).toBe('');
    expect(buildRecapTranscript([], 'convo-1')).toBe('');
  });
});

describe('getRecapBranchKeys', () => {
  it('maps the root branch key to the conversation root key', () => {
    const messages = [
      msg({ messageId: 'U1', isCreatedByUser: true, text: 'hello' }),
      msg({ messageId: 'U2', isCreatedByUser: true, text: 'hello again' }),
      msg({ messageId: 'R1', parentMessageId: 'U1', text: 'a' }),
      msg({ messageId: 'R1b', parentMessageId: 'U1', text: 'b' }),
    ];
    expect(getRecapBranchKeys(messages, 'convo-1').sort()).toEqual(['U1', 'convo-1']);
  });
});
