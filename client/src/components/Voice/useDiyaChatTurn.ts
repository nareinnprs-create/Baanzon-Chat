import { useCallback, useContext, useRef } from 'react';
import { useStore } from 'jotai';
import { useRecoilValue } from 'recoil';
import { useQueryClient } from '@tanstack/react-query';
import { Constants, QueryKeys } from 'librechat-data-provider';
import type { Agents, TMessage } from 'librechat-data-provider';
import type {
  DiyaChatTurnEvent,
  VoiceSessionSummary,
  VoiceSessionTurn,
} from '~/hooks/Chat/diyaChatBridge';
import type { VoiceTurnFn } from '~/components/Voice/types';
import {
  DIYA_CHAT_REPLY_TIMEOUT_MS,
  DIYA_FALLBACK_POLL_MS,
  DIYA_SPOKEN_MAX_CHARS,
  buildPendingActionPrompt,
  buildVoiceSessionSummary,
  cannotDecidePrompt,
  collectToolProgress,
  condenseSpokenReply,
  findFailedMessage,
  handoffPrompt,
  latestAssistantDraft,
  parseSpokenApproval,
  repromptApproval,
  resolveSpokenLanguage,
  resolveVoiceFeatureHandoff,
  selectFinalReply,
  sendFailedPrompt,
  timeoutPrompt,
} from '~/hooks/Chat/diyaChatBridge';
import {
  useApprovalContext,
  useResumeSubmit,
} from '~/components/Chat/Messages/Content/ApprovalContext';
import { pendingApprovalActionFamily } from '~/components/Chat/approval/state';
import { requestVisualTurnDetailed } from '~/components/Voice/live/api';
import { requestDiyaTurn } from '~/components/Voice/api';
import { ChatContext } from '~/Providers/ChatContext';
import { useAuthToken } from '~/hooks/AuthContext';
import store from '~/store';

export interface DiyaChatTurnOptions {
  /** Streaming/interim events for the orb transcript and tool indicator. */
  onEvent?: (event: DiyaChatTurnEvent) => void;
  /** Max wait for a chat reply; defaults to `diya.replyTimeoutMs` (180s). */
  replyTimeoutMs?: number;
  /** Spoken-summary cap; defaults to `diya.maxSpokenChars` (600 chars). */
  maxSpokenChars?: number;
}

export type DiyaChatTurnFn = VoiceTurnFn & {
  /** Latest concrete conversation id this bridge has seen. */
  getConversationId: () => string | null;
  /** Pending HITL action still awaiting an answer/approval. */
  getPendingAction: () => Agents.PendingAction | null;
  /** Localized session-end summary/action list for handoff back to chat. */
  getSessionSummary: (turns: readonly VoiceSessionTurn[], language?: string) => VoiceSessionSummary;
};

type WaitResult =
  | { kind: 'final'; text: string; messageId?: string; conversationId?: string }
  | { kind: 'pending'; text: string; action: Agents.PendingAction }
  | { kind: 'error'; text: string }
  | { kind: 'timeout'; text: string }
  | { kind: 'aborted' };

type PendingRef = { action: Agents.PendingAction; conversationKey: string } | null;

const NEW_CONVO_KEY = String(Constants.NEW_CONVO);

/** Languages with localized HITL approval prompts and spoken yes/no lexicons. */
const HITL_LANGUAGES = new Set(['en', 'hi', 'ta', 'ur', 'bn']);

function hitlLanguageSupported(language?: string | null): boolean {
  const code = resolveSpokenLanguage(language);
  return code == null || HITL_LANGUAGES.has(code);
}

const isConcreteConversationId = (value?: string | null): value is string =>
  typeof value === 'string' && value.length > 0 && value !== NEW_CONVO_KEY;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Routes a Diya turn through the REAL chat pipeline when one is mounted.
 *
 * - Event-driven: subscribes to chat message cache updates (SSE step/delta/
 *   final writes) and the pending-action atom instead of polling, with a
 *   polling fallback when no subscription exists.
 * - Barge-in: an abort with no live HITL pause calls chat stop/abort.
 * - HITL: a paused tool approval or ask_user_question is spoken back; the next
 *   utterance approves/denies/answers through the existing resume mutations.
 * - Visual turns: camera/screen frames go to the conversation-backed vision
 *   route with the current conversationId.
 *
 * Outside a chat provider (bare route mount, tests) it falls back to the
 * stateless Diya endpoint instead of throwing.
 */
export default function useDiyaChatTurn(options: DiyaChatTurnOptions = {}): DiyaChatTurnFn {
  const chat = useContext(ChatContext);
  const approval = useApprovalContext();
  const resume = useResumeSubmit();
  const jotaiStore = useStore();
  const queryClient = useQueryClient();
  const token = useAuthToken();
  const isSubmittingState = useRecoilValue(store.isSubmittingFamily(chat?.index ?? 0));

  const onEventRef = useRef(options.onEvent);
  onEventRef.current = options.onEvent;
  const replyTimeoutRef = useRef(options.replyTimeoutMs ?? DIYA_CHAT_REPLY_TIMEOUT_MS);
  replyTimeoutRef.current = options.replyTimeoutMs ?? DIYA_CHAT_REPLY_TIMEOUT_MS;
  const maxSpokenCharsRef = useRef(options.maxSpokenChars ?? DIYA_SPOKEN_MAX_CHARS);
  maxSpokenCharsRef.current = options.maxSpokenChars ?? DIYA_SPOKEN_MAX_CHARS;

  const conversationIdRef = useRef<string | null>(null);
  const pendingRef = useRef<PendingRef>(null);
  const handledActionIdsRef = useRef<Set<string>>(new Set());
  const askAnswersRef = useRef<{
    actionId: string;
    answers: Record<string, string>;
    index: number;
  } | null>(null);
  const lastConversationEventRef = useRef<string | null>(null);
  const lastDeltaRef = useRef('');
  const toolProgressRef = useRef<Map<string, string>>(new Map());
  const lastActionsRef = useRef<string[]>([]);

  const chatConversationId = chat?.conversation?.conversationId;
  if (isConcreteConversationId(chatConversationId)) {
    conversationIdRef.current = chatConversationId;
  }

  const emit = useCallback((event: DiyaChatTurnEvent) => {
    try {
      onEventRef.current?.(event);
    } catch {
      /* listener errors must not break a voice turn */
    }
  }, []);

  const currentConversationId = useCallback((): string | null => {
    const cid = chat?.conversation?.conversationId;
    if (isConcreteConversationId(cid)) {
      return cid;
    }
    return conversationIdRef.current;
  }, [chat?.conversation?.conversationId]);

  const rememberConversation = useCallback(
    (conversationId?: string | null) => {
      if (!isConcreteConversationId(conversationId)) {
        return;
      }
      conversationIdRef.current = conversationId;
      if (lastConversationEventRef.current !== conversationId) {
        lastConversationEventRef.current = conversationId;
        emit({ type: 'conversation', conversationId });
      }
    },
    [emit],
  );

  const readPendingAction = useCallback((): {
    action: Agents.PendingAction;
    conversationKey: string;
  } | null => {
    const keys = new Set<string>([NEW_CONVO_KEY]);
    const cid = currentConversationId();
    if (cid) {
      keys.add(cid);
    }
    const current = pendingRef.current;
    if (current) {
      keys.add(current.conversationKey);
      if (current.action.conversationId) {
        keys.add(current.action.conversationId);
      }
    }
    for (const key of keys) {
      const action = jotaiStore.get(pendingApprovalActionFamily(key));
      if (action != null) {
        return { action, conversationKey: key };
      }
    }
    return null;
  }, [currentConversationId, jotaiStore]);

  const getIsSubmitting = useCallback(
    () => chat?.getIsSubmitting?.() ?? isSubmittingState,
    [chat, isSubmittingState],
  );

  const waitForIdle = useCallback(
    async (maxMs = 3000) => {
      const startedAt = Date.now();
      while (getIsSubmitting() && Date.now() - startedAt < maxMs) {
        await sleep(50);
      }
    },
    [getIsSubmitting],
  );

  const waitForTurn = useCallback(
    ({
      beforeIds,
      expectUserText,
      resumingAction,
      language,
      signal,
    }: {
      beforeIds: Set<string>;
      expectUserText?: string;
      resumingAction?: Agents.PendingAction;
      language?: string;
      signal: AbortSignal;
    }): Promise<WaitResult> => {
      return new Promise<WaitResult>((resolve) => {
        let settled = false;
        let stoppedForAbort = false;
        let lastDraft = lastDeltaRef.current;
        const pendingUnsubs = new Map<string, () => void>();
        let unsubscribeMessages: (() => void) | null = null;
        let pollTimer: ReturnType<typeof setInterval> | null = null;
        let timeoutTimer: ReturnType<typeof setTimeout> | null = null;
        const cleanup = () => {
          if (unsubscribeMessages) {
            unsubscribeMessages();
            unsubscribeMessages = null;
          }
          for (const unsubscribe of pendingUnsubs.values()) {
            unsubscribe();
          }
          pendingUnsubs.clear();
          if (pollTimer != null) {
            clearInterval(pollTimer);
            pollTimer = null;
          }
          if (timeoutTimer != null) {
            clearTimeout(timeoutTimer);
            timeoutTimer = null;
          }
          signal.removeEventListener('abort', onAbort);
        };

        const finish = (result: WaitResult) => {
          if (settled) {
            return;
          }
          settled = true;
          cleanup();
          resolve(result);
        };

        const hasLiveHandoff = () => {
          if (pendingRef.current != null) {
            return true;
          }
          const live = readPendingAction();
          return live != null && !handledActionIdsRef.current.has(live.action.actionId);
        };

        const onAbort = () => {
          if (settled) {
            return;
          }
          const handoff = hasLiveHandoff();
          if (!handoff && !stoppedForAbort) {
            stoppedForAbort = true;
            try {
              void Promise.resolve(chat?.stopGenerating?.()).catch(() => undefined);
            } catch {
              /* abort endpoint failure must not wedge barge-in */
            }
          }
          finish({ kind: 'aborted' });
        };

        if (signal.aborted) {
          onAbort();
          return;
        }
        signal.addEventListener('abort', onAbort, { once: true });

        let latestMessages: TMessage[] = chat?.getMessages?.() ?? [];

        const subscribePendingKey = (key: string) => {
          if (pendingUnsubs.has(key)) {
            return;
          }
          const unsubscribe = jotaiStore.sub(pendingApprovalActionFamily(key), () => {
            processSnapshot(latestMessages, key);
          });
          pendingUnsubs.set(key, unsubscribe);
        };

        const processSnapshot = (messages: TMessage[], conversationKey: string) => {
          if (settled) {
            return;
          }
          latestMessages = messages;
          if (isConcreteConversationId(conversationKey)) {
            rememberConversation(conversationKey);
            subscribePendingKey(conversationKey);
          }
          if (expectUserText != null) {
            const sawUser = messages.some(
              (message) =>
                message.isCreatedByUser === true &&
                typeof message.text === 'string' &&
                message.text.trim() === expectUserText.trim(),
            );
            if (!sawUser) {
              return;
            }
          }

          // Stream assistant deltas as they arrive.
          const draft = latestAssistantDraft(messages, beforeIds);
          if (draft != null) {
            const nextText = draft.text;
            if (nextText !== lastDraft) {
              const delta = nextText.startsWith(lastDraft)
                ? nextText.slice(lastDraft.length)
                : nextText;
              lastDraft = nextText;
              lastDeltaRef.current = nextText;
              if (delta !== '') {
                emit({ type: 'assistant-delta', text: delta, messageId: draft.message.messageId });
              }
            }
          }

          // Tool progress events.
          for (const tool of collectToolProgress(messages, beforeIds)) {
            const key = `${tool.toolCallId}:${tool.name}`;
            if (toolProgressRef.current.get(key) === tool.status) {
              continue;
            }
            toolProgressRef.current.set(key, tool.status);
            if (!lastActionsRef.current.includes(tool.name)) {
              lastActionsRef.current.push(tool.name);
            }
            emit({
              type: 'tool',
              name: tool.name,
              status: tool.status,
              toolCallId: tool.toolCallId,
            });
          }

          // Live HITL pause: surface it, never auto-approve.
          const live = readPendingAction();
          if (live != null) {
            subscribePendingKey(live.conversationKey);
            if (!handledActionIdsRef.current.has(live.action.actionId)) {
              if (!hitlLanguageSupported(language)) {
                // No localized approval prompt/lexicon for this language:
                // hand the pending action off to chat instead of guessing.
                const prompt = handoffPrompt('approval', language);
                emit({ type: 'pending-action', action: live.action, prompt });
                finish({ kind: 'pending', text: prompt, action: live.action });
                return;
              }
              if (pendingRef.current?.action.actionId !== live.action.actionId) {
                pendingRef.current = live;
                const prompt = buildPendingActionPrompt(live.action, language);
                emit({ type: 'pending-action', action: live.action, prompt });
                finish({ kind: 'pending', text: prompt, action: live.action });
                return;
              }
              if (resumingAction == null) {
                const prompt = buildPendingActionPrompt(live.action, language);
                finish({ kind: 'pending', text: prompt, action: live.action });
                return;
              }
            }
          } else if (pendingRef.current != null) {
            // Pending atom cleared: drop the stale ref if it was the action we waited on.
            const stored = jotaiStore.get(
              pendingApprovalActionFamily(pendingRef.current.conversationKey),
            );
            if (stored == null) {
              pendingRef.current = null;
            }
          }

          const failed = findFailedMessage(messages, beforeIds);
          if (failed != null) {
            const text =
              typeof failed.text === 'string' && failed.text.trim() !== ''
                ? failed.text.trim()
                : sendFailedPrompt(language);
            finish({ kind: 'error', text });
            return;
          }

          const final = selectFinalReply(messages, beforeIds);
          if (final != null) {
            const spoken = condenseSpokenReply(final.text, maxSpokenCharsRef.current);
            emit({
              type: 'final',
              text: spoken,
              messageId: final.message.messageId,
              conversationId: currentConversationId() ?? undefined,
            });
            finish({
              kind: 'final',
              text: spoken,
              messageId: final.message.messageId,
              conversationId: currentConversationId() ?? undefined,
            });
          }
        };

        timeoutTimer = setTimeout(() => {
          if (settled) {
            return;
          }
          // Timeout leaves any pending HITL action in chat for handoff; no auto-approve.
          finish({ kind: 'timeout', text: timeoutPrompt(language) });
        }, replyTimeoutRef.current);

        subscribePendingKey(NEW_CONVO_KEY);
        const cid = currentConversationId();
        if (cid) {
          subscribePendingKey(cid);
        }

        if (typeof chat?.subscribeMessages === 'function') {
          unsubscribeMessages = chat.subscribeMessages((messages, key) => {
            processSnapshot(messages, key);
          });
        } else {
          // Fallback for older chat providers without an event subscription.
          pollTimer = setInterval(() => {
            processSnapshot(chat?.getMessages?.() ?? [], currentConversationId() ?? '');
          }, DIYA_FALLBACK_POLL_MS);
        }

        // Process the current snapshot once so an already-applied pause is not missed.
        processSnapshot(chat?.getMessages?.() ?? [], currentConversationId() ?? '');
      });
    },
    [chat, currentConversationId, emit, jotaiStore, readPendingAction, rememberConversation],
  );

  const resolveWaitResult = useCallback(
    (result: WaitResult, language: string | undefined, signal: AbortSignal): string => {
      void language;
      if (result.kind === 'aborted' || signal.aborted) {
        emit({ type: 'aborted' });
        throw new DOMException('aborted', 'AbortError');
      }
      return result.text;
    },
    [emit],
  );

  const resumeBeforeIds = useCallback(
    (action: Agents.PendingAction): Set<string> => {
      const messages = chat?.getMessages?.() ?? [];
      let targetId = action.responseMessageId;
      if (targetId == null) {
        for (let i = messages.length - 1; i >= 0; i -= 1) {
          if (messages[i]?.isCreatedByUser !== true) {
            targetId = messages[i].messageId;
            break;
          }
        }
      }
      return new Set(
        messages
          .filter((message) => message.messageId !== targetId)
          .map((message) => message.messageId),
      );
    },
    [chat],
  );

  const submitPendingAnswer = useCallback(
    async (
      action: Agents.PendingAction,
      conversationKey: string,
      utterance: string,
      language: string | undefined,
      signal: AbortSignal,
    ): Promise<string> => {
      if (!hitlLanguageSupported(language)) {
        const prompt = handoffPrompt('approval', language);
        emit({ type: 'pending-action', action, prompt });
        return prompt;
      }
      pendingRef.current = { action, conversationKey };
      const actionId = action.actionId;

      if (action.payload.type === 'tool_approval') {
        const decision = parseSpokenApproval(utterance);
        if (decision == null) {
          const prompt = repromptApproval(language);
          emit({ type: 'pending-action', action, prompt });
          return prompt;
        }
        const reviewByCall = new Map(
          action.payload.review_configs.map((config) => [config.tool_call_id, config]),
        );
        for (const request of action.payload.action_requests) {
          const allowed = reviewByCall.get(request.tool_call_id)?.allowed_decisions ?? [
            'approve',
            'reject',
          ];
          if (!allowed.includes(decision)) {
            const prompt = cannotDecidePrompt(language);
            emit({ type: 'pending-action', action, prompt });
            return prompt;
          }
        }
        if (approval.getRegisteredCount(actionId) === 0) {
          for (const request of action.payload.action_requests) {
            approval.registerToolCall(actionId, request.tool_call_id);
          }
        }
        for (const request of action.payload.action_requests) {
          approval.setDecision(actionId, request.tool_call_id, {
            tool_call_id: request.tool_call_id,
            decision,
          });
        }
        const started = resume.submitToolApproval(actionId);
        if (!started) {
          const prompt = handoffPrompt('approval', language);
          emit({ type: 'pending-action', action, prompt });
          return prompt;
        }
        handledActionIdsRef.current.add(actionId);
        pendingRef.current = null;
        emit({ type: 'tool', name: `approval:${decision}`, status: 'completed' });
        lastActionsRef.current.push(`approval:${decision}`);
        const result = await waitForTurn({
          beforeIds: resumeBeforeIds(action),
          resumingAction: action,
          language,
          signal,
        });
        return resolveWaitResult(result, language, signal);
      }

      // ask_user_question (single or batched)
      const items =
        action.payload.questions != null && action.payload.questions.length > 0
          ? action.payload.questions
          : [
              {
                id: action.payload.tool_call_id ?? 'default',
                question: action.payload.question.question,
                options: action.payload.question.options,
                description: action.payload.question.description,
                multiSelect: action.payload.question.multiSelect,
              },
            ];
      if (askAnswersRef.current?.actionId !== actionId) {
        askAnswersRef.current = { actionId, answers: {}, index: 0 };
      }
      const state = askAnswersRef.current;
      const currentItem = items[state.index];
      const answer = utterance.trim();
      if (currentItem != null && answer !== '') {
        state.answers[currentItem.id] = answer;
        state.index += 1;
      }
      const nextItem = items[state.index];
      if (nextItem != null) {
        const prompt = buildPendingActionPrompt(action, language, {
          question: nextItem.question,
        });
        emit({ type: 'pending-action', action, prompt });
        return prompt;
      }
      const resolution = items.length > 1 ? state.answers : (state.answers[items[0].id] ?? answer);
      const started = resume.submitAskAnswer(actionId, resolution);
      if (!started) {
        const prompt = handoffPrompt('answer', language);
        emit({ type: 'pending-action', action, prompt });
        return prompt;
      }
      askAnswersRef.current = null;
      handledActionIdsRef.current.add(actionId);
      pendingRef.current = null;
      const result = await waitForTurn({
        beforeIds: resumeBeforeIds(action),
        resumingAction: action,
        language,
        signal,
      });
      return resolveWaitResult(result, language, signal);
    },
    [approval, emit, resolveWaitResult, resume, resumeBeforeIds, waitForTurn],
  );

  const turn = useCallback<VoiceTurnFn>(
    async (text, history, signal, language, attachment) => {
      if (signal.aborted) {
        emit({ type: 'aborted' });
        throw new DOMException('aborted', 'AbortError');
      }
      if (attachment != null && attachment.frames.length > 0) {
        emit({ type: 'user', text });
        let result: Awaited<ReturnType<typeof requestVisualTurnDetailed>>;
        try {
          result = await requestVisualTurnDetailed(
            text,
            history,
            signal,
            token ?? undefined,
            language,
            attachment.frames,
            currentConversationId(),
          );
        } catch (caught) {
          if (signal.aborted || (caught instanceof DOMException && caught.name === 'AbortError')) {
            emit({ type: 'aborted' });
          }
          throw caught;
        }
        if (signal.aborted) {
          emit({ type: 'aborted' });
          throw new DOMException('aborted', 'AbortError');
        }
        if (result.conversationId != null) {
          rememberConversation(result.conversationId);
          void queryClient.invalidateQueries({
            queryKey: [QueryKeys.messages, result.conversationId],
          });
          void queryClient.invalidateQueries({
            queryKey: [QueryKeys.conversation, result.conversationId],
          });
        }
        const spoken = condenseSpokenReply(result.reply, maxSpokenCharsRef.current);
        emit({
          type: 'final',
          text: spoken,
          conversationId: result.conversationId ?? currentConversationId() ?? undefined,
        });
        return spoken;
      }

      if (!chat?.ask || !chat?.getMessages) {
        return requestDiyaTurn(text, history, signal, token ?? undefined, language);
      }

      const livePending = readPendingAction();
      if (livePending != null && !handledActionIdsRef.current.has(livePending.action.actionId)) {
        if (!hitlLanguageSupported(language)) {
          return handoffPrompt('approval', language);
        }
        return submitPendingAnswer(
          livePending.action,
          livePending.conversationKey,
          text,
          language,
          signal,
        );
      }
      if (pendingRef.current != null) {
        const stored = jotaiStore.get(
          pendingApprovalActionFamily(pendingRef.current.conversationKey),
        );
        if (stored != null) {
          return submitPendingAnswer(
            pendingRef.current.action,
            pendingRef.current.conversationKey,
            text,
            language,
            signal,
          );
        }
        pendingRef.current = null;
      }

      const handoff = resolveVoiceFeatureHandoff(text, language);
      if (handoff != null) {
        emit({
          type: 'handoff',
          feature: handoff.feature,
          route: handoff.route,
          label: handoff.label,
          prompt: handoff.prompt,
        });
        if (handoff.mode === 'handoff') {
          lastActionsRef.current.push(`handoff:${handoff.feature}`);
          emit({ type: 'user', text });
          return handoff.prompt;
        }
      }

      emit({ type: 'user', text });
      lastDeltaRef.current = '';
      toolProgressRef.current.clear();

      if (getIsSubmitting()) {
        try {
          await Promise.resolve(chat.stopGenerating?.());
        } catch {
          /* the next ask retry below handles a still-busy composer */
        }
        await waitForIdle();
      }

      const beforeIds = new Set((chat.getMessages() ?? []).map((message) => message.messageId));
      let accepted = chat.ask({ text }, language ? { language } : undefined);
      if (accepted === false && getIsSubmitting()) {
        try {
          await Promise.resolve(chat.stopGenerating?.());
        } catch {
          /* best-effort cancel of a stale run before retrying the utterance */
        }
        await waitForIdle();
        accepted = chat.ask({ text }, language ? { language } : undefined);
      }
      if (accepted === false) {
        return sendFailedPrompt(language);
      }

      const result = await waitForTurn({
        beforeIds,
        expectUserText: text,
        language,
        signal,
      });
      return resolveWaitResult(result, language, signal);
    },
    [
      chat,
      currentConversationId,
      emit,
      getIsSubmitting,
      jotaiStore,
      queryClient,
      readPendingAction,
      rememberConversation,
      resolveWaitResult,
      submitPendingAnswer,
      token,
      waitForIdle,
      waitForTurn,
    ],
  );

  const getConversationId = useCallback(
    () => currentConversationId() ?? conversationIdRef.current,
    [currentConversationId],
  );

  const getPendingAction = useCallback((): Agents.PendingAction | null => {
    if (pendingRef.current != null) {
      const stored = jotaiStore.get(
        pendingApprovalActionFamily(pendingRef.current.conversationKey),
      );
      if (stored != null) {
        return stored;
      }
    }
    return readPendingAction()?.action ?? null;
  }, [jotaiStore, readPendingAction]);

  const getSessionSummary = useCallback(
    (turns: readonly VoiceSessionTurn[], language?: string) =>
      buildVoiceSessionSummary(turns, {
        conversationId: currentConversationId() ?? conversationIdRef.current,
        language,
        actions: lastActionsRef.current,
      }),
    [currentConversationId],
  );

  return Object.assign(turn, {
    getConversationId,
    getPendingAction,
    getSessionSummary,
  });
}
