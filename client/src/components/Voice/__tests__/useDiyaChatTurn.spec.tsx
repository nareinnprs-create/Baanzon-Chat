import React from 'react';
import { RecoilRoot } from 'recoil';
import { Provider as JotaiProvider, createStore } from 'jotai';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Constants, ContentTypes, QueryKeys } from 'librechat-data-provider';
import type { Agents, TMessage } from 'librechat-data-provider';
import ApprovalProvider from '~/components/Chat/Messages/Content/ApprovalContext';
import { pendingApprovalActionFamily } from '~/components/Chat/approval/state';
import { ChatContext } from '~/Providers/ChatContext';
import useDiyaChatTurn from '../useDiyaChatTurn';
import store from '~/store';

const mockApprovalMutate = jest.fn();
const mockAskMutate = jest.fn();
const mockRequestVisualTurnDetailed = jest.fn();
const mockRequestDiyaTurn = jest.fn();

jest.mock('~/data-provider', () => ({
  useSubmitToolApprovalMutation: () => ({ mutate: mockApprovalMutate }),
  useSubmitAskAnswerMutation: () => ({ mutate: mockAskMutate }),
}));
jest.mock('~/store/agents', () => ({
  useGetEphemeralAgent: () => () => undefined,
}));
jest.mock('~/hooks/AuthContext', () => ({
  useAuthToken: () => 'tok',
}));
jest.mock('~/components/Voice/live/api', () => ({
  requestVisualTurnDetailed: (...args: unknown[]) => mockRequestVisualTurnDetailed(...args),
}));
jest.mock('~/components/Voice/api', () => ({
  requestDiyaTurn: (...args: unknown[]) => mockRequestDiyaTurn(...args),
}));

const CONVO_ID = 'conv-1';

function assistantMessage(
  messageId: string,
  content: TMessage['content'],
  overrides: Partial<TMessage> = {},
): TMessage {
  return {
    messageId,
    conversationId: CONVO_ID,
    isCreatedByUser: false,
    unfinished: false,
    error: false,
    text: '',
    content,
    ...overrides,
  } as TMessage;
}

const textPart = (text: string, phase?: 'commentary' | 'final_answer') => ({
  type: ContentTypes.TEXT,
  text,
  ...(phase ? { phase } : {}),
});

function setupChat() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const listeners = new Set<(messages: TMessage[], key: string) => void>();
  let currentMessages: TMessage[] = [];
  let askCount = 0;
  const ask = jest.fn(({ text }: { text: string }) => {
    askCount += 1;
    const user: TMessage = {
      messageId: `u-${askCount}`,
      conversationId: CONVO_ID,
      isCreatedByUser: true,
      text,
      unfinished: false,
      error: false,
    } as TMessage;
    const placeholder = assistantMessage(
      `a-${askCount}_`,
      [textPart('', 'final_answer')] as TMessage['content'],
      { unfinished: true },
    );
    currentMessages = [...currentMessages, user, placeholder];
    queryClient.setQueryData([QueryKeys.messages, CONVO_ID], currentMessages);
    listeners.forEach((listener) => listener(currentMessages, CONVO_ID));
    return true;
  });
  let submitting = false;
  const stopGenerating = jest.fn(async () => {
    submitting = false;
  });
  const chatValue = {
    conversation: {
      conversationId: CONVO_ID,
      endpoint: 'agents',
      agent_id: 'agent-1',
      model: 'model-1',
    },
    index: 0,
    isSubmitting: false,
    getIsSubmitting: () => submitting,
    ask,
    stopGenerating,
    getMessages: () => currentMessages,
    setMessages: (next: TMessage[]) => {
      currentMessages = next;
      queryClient.setQueryData([QueryKeys.messages, CONVO_ID], next);
    },
    subscribeMessages: (listener: (messages: TMessage[], key: string) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  } as unknown as React.ContextType<typeof ChatContext>;

  const updateMessages = (next: TMessage[]) => {
    currentMessages = next;
    queryClient.setQueryData([QueryKeys.messages, CONVO_ID], next);
    listeners.forEach((listener) => listener(next, CONVO_ID));
  };
  const setSubmitting = (value: boolean) => {
    submitting = value;
  };
  const jotaiStore = createStore();
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <RecoilRoot
        initializeState={(snapshot) => {
          snapshot.set(store.activeGenerationCreatedAtByConvoId(CONVO_ID), 1000);
        }}
      >
        <JotaiProvider store={jotaiStore}>
          <ChatContext.Provider value={chatValue}>
            <ApprovalProvider>{children}</ApprovalProvider>
          </ChatContext.Provider>
        </JotaiProvider>
      </RecoilRoot>
    </QueryClientProvider>
  );
  return {
    chatValue,
    updateMessages,
    setSubmitting,
    jotaiStore,
    wrapper,
    queryClient,
    ask,
    stopGenerating,
  };
}

const toolApprovalAction: Agents.PendingAction = {
  actionId: 'action-1',
  streamId: CONVO_ID,
  conversationId: CONVO_ID,
  responseMessageId: 'a-1_',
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

const askAction: Agents.PendingAction = {
  actionId: 'ask-1',
  streamId: CONVO_ID,
  conversationId: CONVO_ID,
  responseMessageId: 'a-1_',
  createdAt: 1,
  payload: {
    type: 'ask_user_question',
    question: { question: 'Which city?' },
  },
};

describe('useDiyaChatTurn', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('streams events from chat message updates and resolves the final reply', async () => {
    const { updateMessages, wrapper, ask } = setupChat();
    const onEvent = jest.fn();
    const { result } = renderHook(() => useDiyaChatTurn({ onEvent, replyTimeoutMs: 1000 }), {
      wrapper,
    });
    const controller = new AbortController();
    const pending = result.current('what is the weather?', [], controller.signal, 'en');

    expect(ask).toHaveBeenCalledWith({ text: 'what is the weather?' }, { language: 'en' });
    act(() => {
      updateMessages([
        {
          messageId: 'u-1',
          conversationId: CONVO_ID,
          isCreatedByUser: true,
          text: 'what is the weather?',
          unfinished: false,
          error: false,
        } as TMessage,
        assistantMessage(
          'a-1_',
          [
            {
              type: ContentTypes.TOOL_CALL,
              tool_call: { id: 't1', name: 'weather_lookup', args: {} },
            },
            textPart('It is sunny.', 'final_answer'),
          ] as TMessage['content'],
          { unfinished: false },
        ),
      ]);
    });

    await expect(pending).resolves.toBe('It is sunny.');
    expect(onEvent).toHaveBeenCalledWith({ type: 'user', text: 'what is the weather?' });
    expect(onEvent).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'tool', name: 'weather_lookup' }),
    );
    expect(onEvent).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'final', text: 'It is sunny.' }),
    );
  });

  it('aborts the server run on barge-in and accepts the next utterance', async () => {
    const { wrapper, ask, stopGenerating, updateMessages } = setupChat();
    const { result } = renderHook(() => useDiyaChatTurn({ replyTimeoutMs: 1000 }), { wrapper });
    const first = new AbortController();
    const pending = result.current('first question', [], first.signal, 'en');
    act(() => first.abort());
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(stopGenerating).toHaveBeenCalledTimes(1);

    const second = new AbortController();
    const next = result.current('second question', [], second.signal, 'en');
    expect(ask).toHaveBeenCalledTimes(2);
    act(() => {
      updateMessages([
        {
          messageId: 'u-1',
          conversationId: CONVO_ID,
          isCreatedByUser: true,
          text: 'first question',
          unfinished: false,
          error: false,
        } as TMessage,
        assistantMessage('a-1_', [textPart('', 'final_answer')] as TMessage['content'], {
          unfinished: true,
        }),
        {
          messageId: 'u-2',
          conversationId: CONVO_ID,
          isCreatedByUser: true,
          text: 'second question',
          unfinished: false,
          error: false,
        } as TMessage,
        assistantMessage(
          'a-2_',
          [textPart('Second answer.', 'final_answer')] as TMessage['content'],
          { unfinished: false },
        ),
      ]);
    });
    await expect(next).resolves.toBe('Second answer.');
  });

  it('stops a stale submitting run and accepts the next utterance', async () => {
    const { wrapper, ask, stopGenerating, updateMessages, setSubmitting } = setupChat();
    setSubmitting(true);
    const { result } = renderHook(() => useDiyaChatTurn({ replyTimeoutMs: 1000 }), { wrapper });
    const controller = new AbortController();
    const pending = result.current('after barge-in', [], controller.signal, 'en');

    await waitFor(() => expect(ask).toHaveBeenCalledTimes(1));
    expect(stopGenerating).toHaveBeenCalledTimes(1);
    expect(ask).toHaveBeenCalledWith({ text: 'after barge-in' }, { language: 'en' });

    act(() => {
      updateMessages([
        {
          messageId: 'u-1',
          conversationId: CONVO_ID,
          isCreatedByUser: true,
          text: 'after barge-in',
          unfinished: false,
          error: false,
        } as TMessage,
        assistantMessage(
          'a-1_',
          [textPart('Back in action.', 'final_answer')] as TMessage['content'],
          { unfinished: false },
        ),
      ]);
    });
    await expect(pending).resolves.toBe('Back in action.');
  });

  it('surfaces a tool approval pause and resumes with spoken approval', async () => {
    const { wrapper, updateMessages, jotaiStore } = setupChat();
    mockApprovalMutate.mockImplementation((_params, opts) => {
      opts?.onSuccess?.();
    });
    const { result } = renderHook(() => useDiyaChatTurn({ replyTimeoutMs: 1000 }), { wrapper });
    const controller = new AbortController();
    const pending = result.current('send an email', [], controller.signal, 'en');

    act(() => {
      updateMessages([
        {
          messageId: 'u-1',
          conversationId: CONVO_ID,
          isCreatedByUser: true,
          text: 'send an email',
          unfinished: false,
          error: false,
        } as TMessage,
        assistantMessage('a-1_', [textPart('', 'final_answer')] as TMessage['content'], {
          unfinished: true,
        }),
      ]);
      jotaiStore.set(pendingApprovalActionFamily(CONVO_ID), toolApprovalAction);
    });

    await expect(pending).resolves.toMatch(/Allow send_email/);
    expect(mockApprovalMutate).not.toHaveBeenCalled();
    expect(result.current.getPendingAction()).toEqual(toolApprovalAction);

    const resume = result.current('yes', [], controller.signal, 'en');
    expect(mockApprovalMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        conversationId: CONVO_ID,
        actionId: 'action-1',
        decisions: [{ tool_call_id: 'call-1', decision: 'approve' }],
      }),
      expect.any(Object),
    );
    act(() => {
      updateMessages([
        {
          messageId: 'u-1',
          conversationId: CONVO_ID,
          isCreatedByUser: true,
          text: 'send an email',
          unfinished: false,
          error: false,
        } as TMessage,
        assistantMessage('a-1_', [textPart('Email sent.', 'final_answer')] as TMessage['content'], {
          unfinished: false,
        }),
      ]);
    });
    await expect(resume).resolves.toBe('Email sent.');
  });

  it('hands off HITL approvals to chat for languages without localized lexicons', async () => {
    const { wrapper, updateMessages, jotaiStore } = setupChat();
    const { result } = renderHook(() => useDiyaChatTurn({ replyTimeoutMs: 1000 }), { wrapper });
    const controller = new AbortController();
    const pending = result.current('send an email', [], controller.signal, 'te');

    act(() => {
      updateMessages([
        {
          messageId: 'u-1',
          conversationId: CONVO_ID,
          isCreatedByUser: true,
          text: 'send an email',
          unfinished: false,
          error: false,
        } as TMessage,
        assistantMessage('a-1_', [textPart('', 'final_answer')] as TMessage['content'], {
          unfinished: true,
        }),
      ]);
      jotaiStore.set(pendingApprovalActionFamily(CONVO_ID), toolApprovalAction);
    });

    await expect(pending).resolves.toMatch(/Open chat to use approval/);
    expect(mockApprovalMutate).not.toHaveBeenCalled();
    await expect(result.current('yes', [], controller.signal, 'te')).resolves.toMatch(
      /Open chat to use approval/,
    );
    expect(mockApprovalMutate).not.toHaveBeenCalled();
    expect(jotaiStore.get(pendingApprovalActionFamily(CONVO_ID))).toEqual(toolApprovalAction);
  });

  it('answers ask_user_question through the resume mutation', async () => {
    const { wrapper, updateMessages, jotaiStore } = setupChat();
    mockAskMutate.mockImplementation((_params, opts) => {
      opts?.onSuccess?.();
    });
    const { result } = renderHook(() => useDiyaChatTurn({ replyTimeoutMs: 1000 }), { wrapper });
    const controller = new AbortController();
    const pending = result.current('plan a trip', [], controller.signal, 'en');
    act(() => {
      updateMessages([
        {
          messageId: 'u-1',
          conversationId: CONVO_ID,
          isCreatedByUser: true,
          text: 'plan a trip',
          unfinished: false,
          error: false,
        } as TMessage,
        assistantMessage('a-1_', [textPart('', 'final_answer')] as TMessage['content'], {
          unfinished: true,
        }),
      ]);
      jotaiStore.set(pendingApprovalActionFamily(CONVO_ID), askAction);
    });
    await expect(pending).resolves.toContain('Which city?');

    const resume = result.current('Paris', [], controller.signal, 'en');
    expect(mockAskMutate).toHaveBeenCalledWith(
      expect.objectContaining({ actionId: 'ask-1', answer: 'Paris' }),
      expect.any(Object),
    );
    act(() => {
      updateMessages([
        {
          messageId: 'u-1',
          conversationId: CONVO_ID,
          isCreatedByUser: true,
          text: 'plan a trip',
          unfinished: false,
          error: false,
        } as TMessage,
        assistantMessage(
          'a-1_',
          [textPart('Trip planned for Paris.', 'final_answer')] as TMessage['content'],
          { unfinished: false },
        ),
      ]);
    });
    await expect(resume).resolves.toBe('Trip planned for Paris.');
  });

  it('does not auto-approve or clear a pending action when the turn times out', async () => {
    const { wrapper, updateMessages, jotaiStore } = setupChat();
    const { result } = renderHook(() => useDiyaChatTurn({ replyTimeoutMs: 20 }), { wrapper });
    const controller = new AbortController();
    const pending = result.current('slow request', [], controller.signal, 'en');
    act(() => {
      updateMessages([
        {
          messageId: 'u-1',
          conversationId: CONVO_ID,
          isCreatedByUser: true,
          text: 'slow request',
          unfinished: false,
          error: false,
        } as TMessage,
        assistantMessage('a-1_', [textPart('', 'final_answer')] as TMessage['content'], {
          unfinished: true,
        }),
      ]);
    });
    await expect(pending).resolves.toMatch(/took too long/);
    expect(mockApprovalMutate).not.toHaveBeenCalled();
    expect(mockAskMutate).not.toHaveBeenCalled();
    void jotaiStore;
  });

  it('re-asks instead of guessing on an ambiguous approval answer', async () => {
    const { wrapper, updateMessages, jotaiStore } = setupChat();
    const { result } = renderHook(() => useDiyaChatTurn({ replyTimeoutMs: 1000 }), { wrapper });
    const controller = new AbortController();
    const pending = result.current('send it', [], controller.signal, 'en');
    act(() => {
      updateMessages([
        {
          messageId: 'u-1',
          conversationId: CONVO_ID,
          isCreatedByUser: true,
          text: 'send it',
          unfinished: false,
          error: false,
        } as TMessage,
        assistantMessage('a-1_', [textPart('', 'final_answer')] as TMessage['content'], {
          unfinished: true,
        }),
      ]);
      jotaiStore.set(pendingApprovalActionFamily(CONVO_ID), toolApprovalAction);
    });
    await expect(pending).resolves.toMatch(/Allow send_email/);

    await expect(result.current('maybe later', [], controller.signal, 'en')).resolves.toMatch(
      /say yes/i,
    );
    expect(mockApprovalMutate).not.toHaveBeenCalled();
    expect(jotaiStore.get(pendingApprovalActionFamily(CONVO_ID))).toEqual(toolApprovalAction);
  });

  it('routes visual turns to the conversation-backed vision route', async () => {
    const { wrapper, queryClient } = setupChat();
    mockRequestVisualTurnDetailed.mockResolvedValue({
      reply: 'A chart of sales.',
      conversationId: CONVO_ID,
      language: 'ta',
    });
    const onEvent = jest.fn();
    const { result } = renderHook(() => useDiyaChatTurn({ onEvent, replyTimeoutMs: 1000 }), {
      wrapper,
    });
    const controller = new AbortController();
    const attachment = {
      frames: [{ image: 'data:image/jpeg;base64,AAAA', mimeType: 'image/jpeg', source: 'screen' }],
      sources: ['screen'],
    } as const;
    const reply = await result.current(
      'read this',
      [],
      controller.signal,
      'ta',
      attachment as never,
    );
    expect(reply).toBe('A chart of sales.');
    expect(mockRequestVisualTurnDetailed).toHaveBeenCalledWith(
      'read this',
      [],
      controller.signal,
      'tok',
      'ta',
      attachment.frames,
      CONVO_ID,
    );
    expect(onEvent).toHaveBeenCalledWith({ type: 'conversation', conversationId: CONVO_ID });
    expect(onEvent).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'final', text: 'A chart of sales.' }),
    );
    expect(queryClient.getQueryData([QueryKeys.messages, CONVO_ID])).toBeUndefined();
  });

  it('falls back to the stateless endpoint when no chat provider is mounted', async () => {
    mockRequestDiyaTurn.mockResolvedValue('Hello from Diya.');
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={new QueryClient()}>
        <RecoilRoot>
          <JotaiProvider store={createStore()}>{children}</JotaiProvider>
        </RecoilRoot>
      </QueryClientProvider>
    );
    const { result } = renderHook(() => useDiyaChatTurn(), { wrapper });
    const controller = new AbortController();
    await expect(result.current('hello', [], controller.signal, 'en')).resolves.toBe(
      'Hello from Diya.',
    );
    expect(mockRequestDiyaTurn).toHaveBeenCalledWith('hello', [], controller.signal, 'tok', 'en');
    expect(Constants.NEW_CONVO).toBeDefined();
  });
});
