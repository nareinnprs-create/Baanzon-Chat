import { useCallback, useRef, useState } from 'react';
import { useAtom, useSetAtom } from 'jotai';
import { useNavigate } from 'react-router-dom';
import {
  CHAT_FIRST_ROLE_IDS,
  isChatFirstRoleId,
  parseChatFirstSlashCommand,
} from 'librechat-data-provider';
import type { ChatFirstToolId } from 'librechat-data-provider';
import type {
  ChatFirstClientAction,
  ChatFirstExecuteResult,
  ChatFirstSlashState,
  ChatFirstSlashStep,
} from './types';
import {
  applyLowDataMode,
  getLowDataPreference,
  setLowDataPreference,
} from '~/components/Offline/lowData';
import { chatFirstRoleAtom, chatFirstSlashStateAtom, completeRoleOnboardingAtom } from './state';
import { isApprovalPendingResult, printMarkdownDocument } from './utils';
import { clearOfflineData } from '~/components/Offline/offlineCache';
import { voiceRealtimeOpenAtom } from '~/components/Voice/atoms';
import { useNetworkStatus } from '~/hooks/useNetworkStatus';
import { OFFLINE_CACHE_PREFIX } from '~/utils/offlineCache';
import { useAuthContext } from '~/hooks/AuthContext';

export interface ChatFirstSlashOutcome {
  handled: boolean;
  error?: string;
}

export interface ChatFirstSlashOptions {
  /**
   * Lets the host (ChatForm) take over client actions. Return `true` when the
   * action was handled; anything else falls through to the built-in handling.
   */
  onClientAction?: (
    action: ChatFirstClientAction,
    result: ChatFirstExecuteResult,
  ) => boolean | void | Promise<boolean | void>;
}

interface ParsedSlash {
  command: string;
  prompt: string;
  toolId: ChatFirstToolId;
  raw: string;
}

const LOCAL_SLASH_PATTERN = /^\/(role|offline|low-data|clear-cache)(?:\s+([\s\S]*))?$/i;

type ApprovalRequest = NonNullable<ChatFirstSlashState['approvalRequest']>;

function buildApprovalRequest(
  slash: Pick<ParsedSlash, 'command' | 'prompt'>,
  result: ChatFirstExecuteResult,
): ApprovalRequest {
  return {
    command: slash.command,
    prompt: slash.prompt,
    ...(typeof result.approvalToken === 'string' && result.approvalToken !== ''
      ? { approvalToken: result.approvalToken }
      : {}),
    ...(result.approvalExpiresAt != null ? { approvalExpiresAt: result.approvalExpiresAt } : {}),
  };
}

/**
 * Accepts only same-origin absolute paths. Protocol-relative (`//host`),
 * backslash and control-character paths are rejected so a server/client action
 * can never navigate off-origin.
 */
export function safeClientPath(raw: unknown): string | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const value = raw.trim();
  if (!value.startsWith('/') || value.startsWith('//')) {
    return null;
  }
  // eslint-disable-next-line no-control-regex -- reject control characters in client paths
  if (/[\\\u0000-\u001f]/.test(value)) {
    return null;
  }
  try {
    const parsed = new URL(value, 'http://local.invalid');
    if (parsed.origin !== 'http://local.invalid') {
      return null;
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return null;
  }
}

/** Appends the `/agent ... <prompt>` prompt and auto-submit flag to the chat URL. */
export function buildAgentRunPath(basePath: string, prompt: string | undefined): string {
  const safeBase = safeClientPath(basePath) ?? '/c/new';
  const trimmed = typeof prompt === 'string' ? prompt.trim() : '';
  if (!trimmed) {
    return safeBase;
  }
  try {
    const parsed = new URL(safeBase, 'http://local.invalid');
    parsed.searchParams.set('prompt', trimmed);
    parsed.searchParams.set('submit', 'true');
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return safeBase;
  }
}

/** Splits `/cmd ... && /cmd2 ...` when every segment starts with `/`. */
export function splitSlashWorkflow(text: string): string[] | null {
  const segments = text
    .split(/\s+&&\s+/)
    .map((segment) => segment.trim())
    .filter(Boolean);
  if (segments.length < 2) {
    return null;
  }
  if (!segments.every((segment) => segment.startsWith('/'))) {
    return null;
  }
  return segments;
}

export function resolveChatFirstSlash(text: string): ParsedSlash | null {
  const parsed = parseChatFirstSlashCommand(text);
  if (parsed) {
    return {
      command: parsed.command,
      prompt: parsed.prompt,
      toolId: parsed.toolId,
      raw: parsed.raw,
    };
  }
  const trimmed = (text ?? '').trim();
  const match = LOCAL_SLASH_PATTERN.exec(trimmed);
  if (!match) {
    return null;
  }
  const command = match[1].toLowerCase();
  return {
    command,
    prompt: (match[2] ?? '').trim(),
    toolId: command === 'role' ? 'role' : 'offline',
    raw: trimmed,
  };
}

/** True when composer text should go through deterministic chat-first execution. */
export function isChatFirstSlashInput(text: string): boolean {
  const trimmed = (text ?? '').trim();
  if (!trimmed) {
    return false;
  }
  if (resolveChatFirstSlash(trimmed)) {
    return true;
  }
  const segments = splitSlashWorkflow(trimmed);
  return segments != null && segments.some((segment) => resolveChatFirstSlash(segment) != null);
}

/** Removes offline cache keys from localStorage and returns how many were removed. */
export function clearOfflineCacheKeys(): number {
  let cleared = 0;
  try {
    const keys: string[] = [];
    for (let index = 0; index < localStorage.length; index++) {
      const key = localStorage.key(index);
      if (
        key != null &&
        (key.startsWith('baanzon.offline.') ||
          key.startsWith(OFFLINE_CACHE_PREFIX) ||
          key.toLowerCase().includes('offlinecache'))
      ) {
        keys.push(key);
      }
    }
    for (const key of keys) {
      localStorage.removeItem(key);
      cleared += 1;
    }
  } catch {
    // Storage blocked: nothing to clear.
  }
  return cleared;
}

/**
 * Deterministic slash execution: recognised `/command`s either run locally
 * (role switch, offline/low-data, cache clear) or post straight to
 * `/api/chat-first/execute` and render structured results inline. Transport
 * failures on the first step return `{ handled: false }` so the caller can
 * fall back to the existing model-routed chat path.
 */
export default function useChatFirstSlash(
  conversationId?: string | null,
  options?: ChatFirstSlashOptions,
) {
  const { token } = useAuthContext();
  const navigate = useNavigate();
  const network = useNetworkStatus();
  const [role, setRole] = useAtom(chatFirstRoleAtom);
  const completeRoleOnboarding = useSetAtom(completeRoleOnboardingAtom);
  const setVoiceRealtimeOpen = useSetAtom(voiceRealtimeOpenAtom);
  const [states, setStates] = useAtom(chatFirstSlashStateAtom);
  const [pending, setPending] = useState(false);
  const key = conversationId ?? 'new';
  const onClientActionRef = useRef(options?.onClientAction);
  onClientActionRef.current = options?.onClientAction;

  const publish = useCallback(
    (state: ChatFirstSlashState | null) => {
      setStates((previous) => ({ ...previous, [key]: state }));
    },
    [key, setStates],
  );

  const postExecute = useCallback(
    async (
      command: string,
      prompt: string,
      approved?: boolean,
      approvalToken?: string,
    ): Promise<
      { ok: true; result: ChatFirstExecuteResult } | { ok: false; error?: string; code?: string }
    > => {
      try {
        const response = await fetch('/api/chat-first/execute', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            command,
            prompt,
            ...(conversationId && conversationId !== 'new' ? { conversationId } : {}),
            ...(role ? { role } : {}),
            ...(approved ? { approved: true } : {}),
            ...(approved && approvalToken ? { approvalToken } : {}),
          }),
        });
        const payload: unknown = await response.json().catch(() => null);
        const result =
          payload != null && typeof payload === 'object' && !Array.isArray(payload)
            ? (payload as ChatFirstExecuteResult)
            : null;
        if (!response.ok || result == null || typeof result.toolId !== 'string') {
          return {
            ok: false,
            error: result != null && typeof result.error === 'string' ? result.error : undefined,
            code: result != null && typeof result.code === 'string' ? result.code : undefined,
          };
        }
        return { ok: true, result };
      } catch {
        return { ok: false };
      }
    },
    [conversationId, role, token],
  );

  const runLocal = useCallback(
    async (slash: ParsedSlash): Promise<ChatFirstExecuteResult | null> => {
      if (slash.toolId === 'role') {
        const requested = slash.prompt.trim().toLowerCase();
        if (!isChatFirstRoleId(requested)) {
          const summary = requested
            ? `Unknown role "${slash.prompt.trim()}". Valid roles: ${CHAT_FIRST_ROLE_IDS.join(', ')}.`
            : `Choose a role: ${CHAT_FIRST_ROLE_IDS.join(', ')}.`;
          return {
            ok: false,
            toolId: 'role',
            title: 'Role not changed',
            summary,
            error: summary,
            code: 'VALIDATION',
            data: { role: requested || null },
            url: '/tools',
          };
        }
        setRole(requested);
        completeRoleOnboarding({ role: requested });
        return {
          ok: true,
          toolId: 'role',
          title: 'Role switched',
          summary: `Switched role to ${requested}.`,
          data: { role: requested },
          url: '/tools',
        };
      }
      if (slash.toolId !== 'offline') {
        return null;
      }
      const online =
        network.online && (typeof navigator === 'undefined' || navigator.onLine !== false);
      if (slash.command === 'low-data') {
        const raw = slash.prompt.trim().toLowerCase();
        let enabled: boolean | null = null;
        if (['on', 'true', '1', 'enable', 'enabled'].includes(raw)) {
          enabled = true;
        } else if (['off', 'false', '0', 'disable', 'disabled'].includes(raw)) {
          enabled = false;
        }
        if (enabled == null) {
          const summary = 'Usage: /low-data on or /low-data off.';
          return {
            ok: false,
            toolId: 'offline',
            title: 'Low-data mode',
            summary,
            error: summary,
            code: 'VALIDATION',
            url: '/offline',
          };
        }
        setLowDataPreference(enabled);
        applyLowDataMode(enabled);
        return {
          ok: true,
          toolId: 'offline',
          title: 'Low-data mode',
          summary: `Low-data mode ${enabled ? 'enabled' : 'disabled'}.`,
          data: { lowData: enabled, online },
          url: '/offline',
        };
      }
      if (slash.command === 'clear-cache') {
        const result = await clearOfflineData();
        const cleared = result.cleared;
        return {
          ok: true,
          toolId: 'offline',
          title: 'Offline cache cleared',
          summary:
            cleared === 0
              ? 'No offline cache entries were found.'
              : `Cleared ${cleared} offline cache ${cleared === 1 ? 'entry' : 'entries'}, including the app precache. Reload while online to download it again.`,
          data: {
            cleared,
            localStorageKeys: result.localStorageKeys,
            cacheNames: result.cacheNames,
            indexedDbNames: result.indexedDbNames,
          },
          url: '/offline',
        };
      }
      const lowData = getLowDataPreference();
      return {
        ok: true,
        toolId: 'offline',
        title: 'Offline status',
        summary: `${online ? 'Online' : 'Offline'}. Low-data mode is ${lowData ? 'on' : 'off'}.`,
        data: {
          online,
          lowData,
          saveData: network.saveData,
          ...(network.effectiveType ? { effectiveType: network.effectiveType } : {}),
        },
        url: '/offline',
      };
    },
    [network.effectiveType, network.online, network.saveData, setRole, completeRoleOnboarding],
  );

  const applyClientAction = useCallback(
    async (result: ChatFirstExecuteResult) => {
      const action = result.clientAction;
      if (!action || typeof action.type !== 'string') {
        return;
      }
      try {
        const handled = await onClientActionRef.current?.(action, result);
        if (handled === true) {
          return;
        }
      } catch {
        // Host handler failed; fall through to the built-in handling.
      }
      switch (action.type) {
        case 'setRole': {
          if (isChatFirstRoleId(action.role)) {
            setRole(action.role);
            completeRoleOnboarding({ role: action.role });
          }
          break;
        }
        case 'setLowData': {
          const enabled =
            action.enabled === true || action.enabled === 'on' || action.enabled === '1';
          setLowDataPreference(enabled);
          applyLowDataMode(enabled);
          break;
        }
        case 'clearCache': {
          await clearOfflineData();
          break;
        }
        case 'openVoice': {
          setVoiceRealtimeOpen(true);
          break;
        }
        case 'runAgent': {
          const agentId = typeof action.agentId === 'string' ? action.agentId : undefined;
          let prompt: string | undefined;
          if (typeof action.prompt === 'string') {
            prompt = action.prompt;
          } else if (typeof result.data?.prompt === 'string') {
            prompt = result.data.prompt;
          }
          const basePath =
            safeClientPath(result.url) ??
            (agentId ? `/c/new?agent_id=${encodeURIComponent(agentId)}` : null);
          if (basePath) {
            const target = buildAgentRunPath(basePath, prompt);
            if (typeof prompt === 'string' && prompt.trim() !== '') {
              navigate(target, { state: { prompt: prompt.trim(), submit: true } });
            } else {
              navigate(target);
            }
          }
          break;
        }
        case 'open_mcp': {
          const target = safeClientPath(action.url) ?? safeClientPath(result.url) ?? '/mcp';
          navigate(target);
          break;
        }
        case 'attachFile': {
          navigate(safeClientPath(result.url) ?? '/files');
          break;
        }
        case 'printConversation': {
          const data = result.data ?? {};
          let markdown = result.summary ?? '';
          if (typeof data.markdown === 'string') {
            markdown = data.markdown;
          } else if (typeof data.content === 'string') {
            markdown = data.content;
          }
          printMarkdownDocument(result.title ?? 'Conversation', markdown);
          break;
        }
        default:
          break;
      }
    },
    [navigate, setRole, completeRoleOnboarding, setVoiceRealtimeOpen],
  );

  const execute = useCallback(
    async (text: string): Promise<ChatFirstSlashOutcome> => {
      const trimmed = (text ?? '').trim();
      if (!trimmed) {
        return { handled: false };
      }
      const segments = splitSlashWorkflow(trimmed) ?? [trimmed];
      const slashes: ParsedSlash[] = [];
      for (const segment of segments) {
        const slash = resolveChatFirstSlash(segment);
        if (!slash) {
          return { handled: false };
        }
        slashes.push(slash);
      }
      const multi = slashes.length > 1;
      const first = slashes[0];
      setPending(true);
      if (multi) {
        publish({
          status: 'pending',
          toolId: first.toolId,
          steps: slashes.map((slash) => ({ toolId: slash.toolId })),
        });
      } else {
        publish({ status: 'pending', toolId: first.toolId });
      }
      const steps: ChatFirstSlashStep[] = [];
      const buildMultiState = (
        status: ChatFirstSlashState['status'],
        extra?: Partial<ChatFirstSlashState>,
      ): ChatFirstSlashState => ({
        status,
        toolId: steps[0]?.toolId ?? first.toolId,
        toolName: steps[0]?.toolName,
        result: steps[0]?.result,
        steps: steps.map((step) => ({ ...step })),
        ...extra,
      });
      try {
        for (let index = 0; index < slashes.length; index++) {
          const slash = slashes[index];
          let result: ChatFirstExecuteResult | null = await runLocal(slash);
          if (result == null) {
            const posted = await postExecute(slash.command, slash.prompt);
            if (!posted.ok) {
              if (steps.length === 0) {
                publish(null);
                return posted.error != null
                  ? { handled: false, error: posted.error }
                  : { handled: false };
              }
              const failed: ChatFirstExecuteResult = {
                ok: false,
                toolId: slash.toolId,
                title: 'Step failed',
                summary: posted.error ?? 'The step could not be completed.',
                ...(posted.error != null ? { error: posted.error } : {}),
                code: 'ERROR',
              };
              steps.push({ toolId: slash.toolId, result: failed });
              publish(buildMultiState('done'));
              return { handled: true };
            }
            result = posted.result;
            await applyClientAction(result);
          }
          steps.push({
            toolId: result.toolId ?? slash.toolId,
            toolName: result.toolName,
            result,
          });
          const remaining = slashes.slice(index + 1);
          if (isApprovalPendingResult(result)) {
            const approvalRequest = buildApprovalRequest(slash, result);
            if (multi) {
              publish(
                buildMultiState('awaiting_approval', {
                  approvalRequest,
                  remainingCommands: remaining.map((item) => item.raw),
                }),
              );
            } else {
              publish({
                status: 'awaiting_approval',
                toolId: result.toolId ?? slash.toolId,
                toolName: result.toolName,
                result,
                approvalRequest,
              });
            }
            return { handled: true };
          }
          const status: ChatFirstSlashState['status'] =
            index === slashes.length - 1 ? 'done' : 'pending';
          if (multi) {
            publish(buildMultiState(status));
          } else {
            publish({
              status,
              toolId: result.toolId ?? slash.toolId,
              toolName: result.toolName,
              result,
            });
          }
        }
        return { handled: true };
      } catch {
        if (steps.length > 0) {
          publish(
            multi
              ? buildMultiState('done')
              : {
                  status: 'done',
                  toolId: steps[0].toolId,
                  toolName: steps[0].toolName,
                  result: steps[0].result,
                },
          );
          return { handled: true };
        }
        publish(null);
        return { handled: false };
      } finally {
        setPending(false);
      }
    },
    [applyClientAction, postExecute, publish, runLocal],
  );

  const approve = useCallback(async () => {
    const current = states[key];
    if (!current || current.status !== 'awaiting_approval' || !current.approvalRequest) {
      return;
    }
    const { command, prompt, approvalToken } = current.approvalRequest;
    const multi = current.steps != null;
    const baseSteps: ChatFirstSlashStep[] = multi
      ? (current.steps ?? []).map((step) => ({ ...step }))
      : [];
    const pendingIndex = baseSteps.findIndex((step) => isApprovalPendingResult(step.result));
    const pendingStep = pendingIndex >= 0 ? baseSteps[pendingIndex] : undefined;
    const toolId = pendingStep?.toolId ?? current.toolId;
    const toolName = pendingStep?.toolName ?? current.toolName;
    setPending(true);
    setStates((previous) => {
      const latest = previous[key];
      if (!latest) {
        return previous;
      }
      return { ...previous, [key]: { ...latest, status: 'pending' } };
    });
    try {
      const posted = await postExecute(command, prompt, true, approvalToken);
      if (!posted.ok) {
        // Invalid/expired approvals drop the pending state so a fresh request must be started.
        const approvalTokenError =
          posted.code === 'APPROVAL_EXPIRED' || posted.code === 'APPROVAL_INVALID';
        let fallbackSummary = 'The action could not be completed.';
        if (posted.code === 'APPROVAL_EXPIRED') {
          fallbackSummary = 'Approval expired. Run the command again to request new approval.';
        } else if (posted.code === 'APPROVAL_INVALID') {
          fallbackSummary =
            'Approval could not be verified. Run the command again to request new approval.';
        }
        const summary = posted.error ?? fallbackSummary;
        let title = 'Action failed';
        if (approvalTokenError) {
          title = posted.code === 'APPROVAL_EXPIRED' ? 'Approval expired' : 'Approval invalid';
        }
        const failed: ChatFirstExecuteResult = {
          ok: false,
          toolId,
          ...(toolName ? { toolName } : {}),
          title,
          summary,
          ...(posted.error != null ? { error: posted.error } : {}),
          code: posted.code ?? 'ERROR',
        };
        if (multi) {
          const nextSteps = baseSteps.map((step, index) =>
            index === pendingIndex ? { ...step, result: failed } : step,
          );
          setStates((previous) => ({
            ...previous,
            [key]: {
              status: 'done',
              toolId: nextSteps[0]?.toolId ?? toolId,
              toolName: nextSteps[0]?.toolName,
              result: nextSteps[0]?.result,
              steps: nextSteps,
            },
          }));
        } else {
          setStates((previous) => ({
            ...previous,
            [key]: { status: 'done', toolId, toolName, result: failed },
          }));
        }
        return;
      }
      const result = posted.result;
      await applyClientAction(result);
      if (!multi) {
        setStates((previous) => ({
          ...previous,
          [key]: {
            status: 'done',
            toolId: result.toolId ?? toolId,
            toolName: result.toolName ?? toolName,
            result,
          },
        }));
        return;
      }
      if (pendingIndex >= 0) {
        baseSteps[pendingIndex] = {
          toolId: result.toolId ?? toolId,
          toolName: result.toolName ?? toolName,
          result,
        };
      } else {
        baseSteps.push({
          toolId: result.toolId ?? toolId,
          toolName: result.toolName ?? toolName,
          result,
        });
      }
      const remaining = current.remainingCommands ?? [];
      const publishSteps = (
        status: ChatFirstSlashState['status'],
        extra?: Partial<ChatFirstSlashState>,
      ) => {
        const next: ChatFirstSlashState = {
          status,
          toolId: baseSteps[0]?.toolId ?? toolId,
          toolName: baseSteps[0]?.toolName,
          result: baseSteps[0]?.result,
          steps: baseSteps.map((step) => ({ ...step })),
          ...extra,
        };
        setStates((previous) => ({ ...previous, [key]: next }));
      };
      publishSteps(remaining.length > 0 ? 'pending' : 'done');
      for (let index = 0; index < remaining.length; index++) {
        const slash = resolveChatFirstSlash(remaining[index]);
        if (!slash) {
          continue;
        }
        let stepResult: ChatFirstExecuteResult | null = await runLocal(slash);
        if (stepResult == null) {
          const postedStep = await postExecute(slash.command, slash.prompt);
          if (!postedStep.ok) {
            const failed: ChatFirstExecuteResult = {
              ok: false,
              toolId: slash.toolId,
              title: 'Step failed',
              summary: postedStep.error ?? 'The step could not be completed.',
              ...(postedStep.error != null ? { error: postedStep.error } : {}),
              code: 'ERROR',
            };
            baseSteps.push({ toolId: slash.toolId, result: failed });
            publishSteps('done');
            return;
          }
          stepResult = postedStep.result;
          await applyClientAction(stepResult);
        }
        baseSteps.push({
          toolId: stepResult.toolId ?? slash.toolId,
          toolName: stepResult.toolName,
          result: stepResult,
        });
        if (isApprovalPendingResult(stepResult)) {
          publishSteps('awaiting_approval', {
            approvalRequest: buildApprovalRequest(slash, stepResult),
            remainingCommands: remaining.slice(index + 1),
          });
          return;
        }
        publishSteps(index === remaining.length - 1 ? 'done' : 'pending');
      }
    } finally {
      setPending(false);
    }
  }, [applyClientAction, key, postExecute, runLocal, setStates, states]);

  const reject = useCallback(() => {
    publish(null);
  }, [publish]);

  return { execute, approve, reject, pending };
}
