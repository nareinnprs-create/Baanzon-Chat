import { useCallback, useState } from 'react';
import { useAtom, useAtomValue } from 'jotai';
import { parseChatFirstSlashCommand } from 'librechat-data-provider';
import type { ChatFirstExecuteResult } from './types';
import { chatFirstRoleAtom, chatFirstSlashStateAtom } from './state';
import { useAuthContext } from '~/hooks/AuthContext';

export interface ChatFirstSlashOutcome {
  handled: boolean;
  error?: string;
}

/**
 * Deterministic slash execution: a recognised `/command` posts straight to
 * `/api/chat-first/execute` and renders the structured result inline. Any
 * transport/HTTP failure returns `{ handled: false }` so the caller can fall
 * back to the existing model-routed chat path.
 */
export default function useChatFirstSlash(conversationId?: string | null) {
  const { token } = useAuthContext();
  const role = useAtomValue(chatFirstRoleAtom);
  const [, setStates] = useAtom(chatFirstSlashStateAtom);
  const [pending, setPending] = useState(false);
  const key = conversationId ?? 'new';

  const execute = useCallback(
    async (text: string): Promise<ChatFirstSlashOutcome> => {
      const slash = parseChatFirstSlashCommand(text);
      if (!slash) {
        return { handled: false };
      }
      setPending(true);
      setStates((previous) => ({
        ...previous,
        [key]: { status: 'pending', toolId: slash.toolId },
      }));
      try {
        const response = await fetch('/api/chat-first/execute', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            command: slash.command,
            prompt: slash.prompt,
            ...(conversationId && conversationId !== 'new' ? { conversationId } : {}),
            ...(role ? { role } : {}),
          }),
        });
        const payload: unknown = await response.json().catch(() => null);
        const result =
          payload != null && typeof payload === 'object' && !Array.isArray(payload)
            ? (payload as ChatFirstExecuteResult)
            : null;
        if (!response.ok || result == null || typeof result.toolId !== 'string') {
          setStates((previous) => ({ ...previous, [key]: null }));
          return {
            handled: false,
            error: result != null && typeof result.error === 'string' ? result.error : undefined,
          };
        }
        setStates((previous) => ({
          ...previous,
          [key]: {
            status: 'done',
            toolId: result.toolId,
            toolName: result.toolName,
            result,
          },
        }));
        return { handled: true };
      } catch {
        setStates((previous) => ({ ...previous, [key]: null }));
        return { handled: false };
      } finally {
        setPending(false);
      }
    },
    [conversationId, key, role, setStates, token],
  );

  return { execute, pending };
}
