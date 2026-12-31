import { ContentTypes } from 'librechat-data-provider';
import type { Agents, TMessage } from 'librechat-data-provider';
import type { VoiceTranscript } from '~/components/Voice/types';
import {
  buildPendingActionPrompt,
  buildSpokenLanguageHint,
  buildVoiceSessionSummary,
  collectToolProgress,
  condenseSpokenReply,
  createDiyaChatEventWriter,
  createDiyaTextStream,
  createStreamingSpeechBuffer,
  extractMessageText,
  parseSpokenApproval,
  resolveVoiceFeatureHandoff,
  selectFinalReply,
} from '../diyaChatBridge';

const baseMessage = (overrides: Partial<TMessage>): TMessage =>
  ({
    messageId: 'm1',
    conversationId: 'c1',
    isCreatedByUser: false,
    unfinished: false,
    error: false,
    text: '',
    ...overrides,
  }) as TMessage;

const textPart = (text: string, phase?: 'commentary' | 'final_answer') => ({
  type: ContentTypes.TEXT,
  text,
  ...(phase ? { phase } : {}),
});

describe('diyaChatBridge final reply selection', () => {
  it('skips tool, reasoning and commentary parts and returns the final answer', () => {
    const messages = [
      baseMessage({ messageId: 'u1', isCreatedByUser: true, text: 'weather?' }),
      baseMessage({
        messageId: 'a1',
        content: [
          { type: ContentTypes.THINK, think: 'thinking' },
          {
            type: ContentTypes.TOOL_CALL,
            tool_call: { name: 'weather_lookup', args: {}, output: '{}' },
          },
          textPart('Let me check.', 'commentary'),
        ] as TMessage['content'],
      }),
      baseMessage({
        messageId: 'a2',
        content: [textPart('It is sunny.', 'final_answer')] as TMessage['content'],
      }),
    ];

    const selected = selectFinalReply(messages);
    expect(selected?.message.messageId).toBe('a2');
    expect(selected?.text).toBe('It is sunny.');
  });

  it('skips unfinished placeholders and tool-only messages', () => {
    const messages = [
      baseMessage({
        messageId: 'a1',
        unfinished: true,
        content: [textPart('partial', 'final_answer')] as TMessage['content'],
      }),
      baseMessage({
        messageId: 'a2',
        content: [
          {
            type: ContentTypes.TOOL_CALL,
            tool_call: { name: 'search', args: {} },
          },
        ] as TMessage['content'],
      }),
    ];
    expect(selectFinalReply(messages)).toBeNull();
  });

  it('ignores messages that existed before the turn', () => {
    const messages = [
      baseMessage({
        messageId: 'old',
        content: [textPart('old reply', 'final_answer')] as TMessage['content'],
      }),
    ];
    expect(selectFinalReply(messages, new Set(['old']))).toBeNull();
  });

  it('collects tool progress states for streaming tool calls', () => {
    const messages = [
      baseMessage({
        messageId: 'a1',
        content: [
          {
            type: ContentTypes.TOOL_CALL,
            tool_call: { id: 't1', name: 'search', args: {} },
          },
          {
            type: ContentTypes.TOOL_CALL,
            tool_call: { id: 't2', name: 'read', args: {}, output: 'done' },
          },
        ] as TMessage['content'],
      }),
    ];
    expect(collectToolProgress(messages)).toEqual([
      { toolCallId: 't1', name: 'search', status: 'running' },
      { toolCallId: 't2', name: 'read', status: 'completed' },
    ]);
  });
});

describe('diyaChatBridge spoken reply', () => {
  it('strips markdown and condenses long replies at a sentence boundary', () => {
    const text =
      '# Heading\n\n**First** sentence is here. Second sentence adds detail. Third sentence is extra.';
    expect(extractMessageText(baseMessage({ text: 'plain' }))).toBe('plain');
    expect(condenseSpokenReply(text, 45)).toBe('Heading First sentence is here.…');
  });

  it('returns short replies unchanged', () => {
    expect(condenseSpokenReply('Short reply.', 600)).toBe('Short reply.');
  });
});

describe('diyaChatBridge approval parsing', () => {
  it.each([
    ['yes', 'approve'],
    ['go ahead', 'approve'],
    ['no', 'reject'],
    ["don't do it", 'reject'],
    ['हाँ', 'approve'],
    ['नहीं', 'reject'],
    ['ஆம்', 'approve'],
    ['வேண்டாம்', 'reject'],
    ['ہاں', 'approve'],
    ['نہیں', 'reject'],
    ['হ্যাঁ', 'approve'],
    ['না', 'reject'],
  ])('maps %s to %s', (utterance, expected) => {
    expect(parseSpokenApproval(utterance)).toBe(expected);
  });

  it('returns null for ambiguous or unrelated speech', () => {
    expect(parseSpokenApproval('yes no maybe')).toBeNull();
    expect(parseSpokenApproval('what is the weather')).toBeNull();
    expect(parseSpokenApproval('')).toBeNull();
  });
});

const toolAction: Agents.PendingAction = {
  actionId: 'act-1',
  streamId: 'stream-1',
  createdAt: 1,
  payload: {
    type: 'tool_approval',
    action_requests: [{ name: 'send_email', arguments: {}, tool_call_id: 'call-1' }],
    review_configs: [
      {
        action_name: 'send_email',
        tool_call_id: 'call-1',
        allowed_decisions: ['approve', 'reject'],
      },
    ],
  },
};

describe('diyaChatBridge pending action prompts', () => {
  const askAction: Agents.PendingAction = {
    actionId: 'ask-1',
    streamId: 'stream-1',
    createdAt: 1,
    payload: {
      type: 'ask_user_question',
      question: { question: 'Which city?' },
    },
  };

  it.each([
    ['en', /Allow send_email/],
    ['hi', /अनुमति/],
    ['ta', /அனுமதிக்கவா/],
    ['ur', /اجازت/],
    ['bn', /অনুমতি/],
  ])('localizes tool approval prompt for %s', (lang, pattern) => {
    expect(buildPendingActionPrompt(toolAction, lang)).toMatch(pattern);
  });

  it.each([
    ['en', /Which city\?/],
    ['hi', /कृपया जवाब दें/],
    ['ta', /தயவுசெய்து பதில்/],
    ['ur', /براہ کرم جواب/],
    ['bn', /অনুগ্রহ করে উত্তর/],
  ])('localizes ask-user prompt for %s', (lang, pattern) => {
    expect(buildPendingActionPrompt(askAction, lang)).toMatch(pattern);
  });
});

describe('diyaChatBridge feature reach and handoff', () => {
  it('routes chat-tool features through chat-first tools', () => {
    expect(resolveVoiceFeatureHandoff('start deep research on climate')).toMatchObject({
      feature: 'deep-research',
      mode: 'tool',
      toolId: 'deep-research',
    });
    expect(resolveVoiceFeatureHandoff('open a canvas draft')).toMatchObject({
      feature: 'canvas',
      mode: 'tool',
    });
    expect(resolveVoiceFeatureHandoff('build a workflow')).toMatchObject({
      feature: 'workflows',
      mode: 'tool',
    });
    expect(resolveVoiceFeatureHandoff('list my mcp servers')).toMatchObject({
      feature: 'mcp',
      mode: 'tool',
    });
  });

  it('returns explicit handoffs for non-tool features', () => {
    expect(resolveVoiceFeatureHandoff('attach a file', 'hi')).toMatchObject({
      feature: 'attachments',
      mode: 'handoff',
      route: '/c',
    });
    expect(resolveVoiceFeatureHandoff('open artifacts')).toMatchObject({
      feature: 'artifacts',
      mode: 'handoff',
      route: '/canvas',
    });
    expect(resolveVoiceFeatureHandoff('enable skill')).toMatchObject({
      feature: 'skills',
      mode: 'handoff',
      route: '/skills',
    });
    expect(resolveVoiceFeatureHandoff('what is the weather')).toBeNull();
  });
});

describe('diyaChatBridge language and session summary', () => {
  it('builds language hints for hi/ta/ur/bn', () => {
    expect(buildSpokenLanguageHint('hi')).toContain('Hindi');
    expect(buildSpokenLanguageHint('ta-IN')).toContain('Tamil');
    expect(buildSpokenLanguageHint('ur')).toContain('Urdu');
    expect(buildSpokenLanguageHint('bn')).toContain('Bengali');
    expect(buildSpokenLanguageHint('en')).toBe('');
  });

  it.each([
    ['en', /Voice session: 2 exchanges/],
    ['hi', /वॉइस सत्र/],
    ['ta', /குரல் அமர்வு/],
    ['ur', /صوتی سیشن/],
    ['bn', /ভয়েস সেশন/],
  ])('localizes the session summary for %s', (language, pattern) => {
    const summary = buildVoiceSessionSummary(
      [
        { role: 'user', text: 'remind me to call home' },
        { role: 'assistant', text: 'Sure.' },
      ],
      { language, conversationId: 'c1', actions: ['task_create'] },
    );
    expect(summary.summary).toMatch(pattern);
    expect(summary.actionItems).toEqual(['task_create']);
    expect(summary.conversationId).toBe('c1');
  });

  it('falls back to the last user requests as action items', () => {
    const summary = buildVoiceSessionSummary(
      [
        { role: 'user', text: 'book a cab' },
        { role: 'assistant', text: 'Done.' },
        { role: 'user', text: 'and set an alarm' },
      ],
      { language: 'en' },
    );
    expect(summary.actionItems).toEqual(['book a cab', 'and set an alarm']);
  });
});

describe('createDiyaChatEventWriter', () => {
  function setup() {
    let lines: VoiceTranscript[] = [];
    let clock = 1000;
    const writer = createDiyaChatEventWriter({
      getTranscripts: () => lines,
      setTranscripts: (next) => {
        lines = next;
      },
      now: () => ++clock,
    });
    return { writer, getLines: () => lines };
  }

  it('shows streaming assistant deltas and replaces them with the final reply', () => {
    const { writer, getLines } = setup();
    writer({ type: 'user', text: 'weather?' });
    writer({ type: 'assistant-delta', text: 'Let me ' });
    writer({ type: 'assistant-delta', text: 'check.' });
    expect(getLines()).toEqual([
      expect.objectContaining({ role: 'user', text: 'weather?', final: true }),
      expect.objectContaining({ role: 'assistant', text: 'Let me check.', final: false }),
    ]);

    writer({ type: 'final', text: 'It is sunny.' });
    const lines = getLines();
    expect(lines.filter((line) => line.role === 'assistant')).toHaveLength(1);
    expect(lines.find((line) => line.role === 'assistant')).toMatchObject({
      text: 'It is sunny.',
      final: true,
    });
  });

  it('does not duplicate the user line already written by useDiyaVoice', () => {
    const { writer, getLines } = setup();
    const existing: VoiceTranscript[] = [
      { id: 'u-1', role: 'user', text: 'hello', final: true, at: 1 },
    ];
    const store = {
      lines: existing,
      getTranscripts: () => store.lines,
      setTranscripts: (next: VoiceTranscript[]) => {
        store.lines = next;
      },
    };
    const writer2 = createDiyaChatEventWriter(store);
    writer2({ type: 'user', text: 'hello' });
    expect(store.lines).toHaveLength(1);
    writer({ type: 'user', text: 'fresh' });
    expect(getLines().filter((line) => line.role === 'user')).toHaveLength(1);
  });

  it('renders tool progress as a separate transcript line', () => {
    const { writer, getLines } = setup();
    writer({ type: 'user', text: 'search' });
    writer({ type: 'tool', name: 'web_search', status: 'running', toolCallId: 't1' });
    writer({ type: 'tool', name: 'web_search', status: 'completed', toolCallId: 't1' });
    const toolLines = getLines().filter((line) => line.id.startsWith('chat-tool-'));
    expect(toolLines).toHaveLength(1);
    expect(toolLines[0]).toMatchObject({
      role: 'assistant',
      text: 'Tool: web_search (done)',
      final: true,
    });
    expect(getLines().some((line) => line.text.includes('web_search'))).toBe(true);
  });

  it('uses the pending/handoff prompt as the assistant line', () => {
    const { writer, getLines } = setup();
    const pendingAction: Agents.PendingAction = {
      actionId: 'act-1',
      streamId: 'stream-1',
      createdAt: 1,
      payload: {
        type: 'tool_approval',
        action_requests: [{ name: 'send_email', arguments: {}, tool_call_id: 'call-1' }],
        review_configs: [
          {
            action_name: 'send_email',
            tool_call_id: 'call-1',
            allowed_decisions: ['approve', 'reject'],
          },
        ],
      },
    };
    writer({ type: 'user', text: 'send it' });
    writer({ type: 'pending-action', action: pendingAction, prompt: 'Allow send_email?' });
    expect(getLines().find((line) => line.role === 'assistant')).toMatchObject({
      text: 'Allow send_email?',
      final: true,
    });
    writer({ type: 'user', text: 'attach a file' });
    writer({
      type: 'handoff',
      feature: 'attachments',
      route: '/c',
      label: 'attachments',
      prompt: 'Open chat to use attachments.',
    });
    expect(getLines().filter((line) => line.role === 'assistant')).toHaveLength(2);
  });

  it('removes an unfinished streaming line when the turn aborts', () => {
    const { writer, getLines } = setup();
    writer({ type: 'user', text: 'long task' });
    writer({ type: 'assistant-delta', text: 'Working...' });
    expect(getLines().some((line) => line.final === false)).toBe(true);
    writer({ type: 'aborted' });
    expect(getLines().some((line) => line.final === false)).toBe(false);
    expect(getLines().filter((line) => line.role === 'user')).toHaveLength(1);
  });

  it('routes only assistant deltas to the speech stream, never tool or prompt events', () => {
    const deltas: string[] = [];
    let lines: VoiceTranscript[] = [];
    const writer = createDiyaChatEventWriter({
      getTranscripts: () => lines,
      setTranscripts: (next) => {
        lines = next;
      },
      onAssistantDelta: (delta) => deltas.push(delta),
      now: () => 1,
    });
    writer({ type: 'user', text: 'weather?' });
    writer({ type: 'tool', name: 'search', status: 'running', toolCallId: 't1' });
    writer({ type: 'assistant-delta', text: 'It is ' });
    writer({ type: 'assistant-delta', text: 'sunny.' });
    writer({ type: 'pending-action', action: toolAction, prompt: 'Allow search?' });
    writer({ type: 'final', text: 'It is sunny.' });
    expect(deltas).toEqual(['It is ', 'sunny.']);
  });
});

describe('createDiyaTextStream', () => {
  it('delivers deltas to subscribers and stops after unsubscribe', () => {
    const stream = createDiyaTextStream();
    const seen: string[] = [];
    const unsubscribe = stream.subscribe((delta) => seen.push(delta));
    stream.push('Hello. ');
    unsubscribe();
    stream.push('Ignored.');
    expect(seen).toEqual(['Hello. ']);
  });
});

describe('createStreamingSpeechBuffer', () => {
  it('emits complete sentences as deltas arrive and holds the partial tail', () => {
    const buffer = createStreamingSpeechBuffer();
    expect(buffer.push('First sentence. Sec')).toEqual(['First sentence.']);
    expect(buffer.push('ond sentence. Third')).toEqual(['Second sentence.']);
    expect(buffer.finish('First sentence. Second sentence. Third one.')).toEqual(['Third one.']);
  });

  it('does not repeat the final reply when everything was already spoken', () => {
    const buffer = createStreamingSpeechBuffer();
    expect(buffer.push('Only sentence. ')).toEqual(['Only sentence.']);
    expect(buffer.finish('Only sentence.')).toEqual([]);
  });

  it('reconciles a rewritten final reply without replaying spoken text', () => {
    const buffer = createStreamingSpeechBuffer();
    expect(buffer.push('The weather is sunny. ')).toEqual(['The weather is sunny.']);
    expect(buffer.finish('The weather is sunny and warm.')).toEqual(['and warm.']);
  });

  it('flushes an early first clause for low latency', () => {
    const buffer = createStreamingSpeechBuffer({ firstClauseMinChars: 10 });
    expect(buffer.push('Here is a quick summary, with more')).toEqual(['Here is a quick summary,']);
    expect(buffer.push(' detail to follow. ')).toEqual(['with more detail to follow.']);
  });

  it('never speaks fenced code, even across deltas', () => {
    const buffer = createStreamingSpeechBuffer();
    expect(buffer.push('First. ```js\nconst x = 1. ')).toEqual(['First.']);
    expect(buffer.push('\n```\nSecond. ')).toEqual(['Second.']);
  });

  it('respects the spoken character cap and strips markdown', () => {
    const buffer = createStreamingSpeechBuffer({ maxChars: 40 });
    expect(buffer.push('**Intro** sentence. ')).toEqual(['Intro sentence.']);
    expect(buffer.push('More text that exceeds the cap. ')).toEqual([]);
    expect(buffer.finish('Intro sentence.…')).toEqual([]);
  });
});
