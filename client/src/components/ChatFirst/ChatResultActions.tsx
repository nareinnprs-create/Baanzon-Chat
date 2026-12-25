import { useCallback, useContext, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useRecoilValue, useSetRecoilState } from 'recoil';
import {
  FileText,
  Headphones,
  GraduationCap,
  LayoutTemplate,
  ListChecks,
  Wrench,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { ChatContext, useOptionalChatFormContext } from '~/Providers';
import { localizeOrFallback } from './utils';
import { mainTextareaId } from '~/common';
import { useLocalize } from '~/hooks';
import store from '~/store';

type TurnIntoAction = {
  id: string;
  labelKey: string;
  fallbackLabel: string;
  icon: LucideIcon;
  prompt: string;
};

const EXCERPT_LIMIT = 600;

/**
 * Contextual "Turn into..." actions under a settled assistant answer. Uses the
 * same slash-command path as the composer so the next turn routes to the
 * matching chat-first tool without inventing a second submission path.
 */
export default function ChatResultActions({
  text,
  messageId,
}: {
  text: string;
  messageId?: string;
}) {
  const localize = useLocalize();
  const navigate = useNavigate();
  const chat = useContext(ChatContext);
  const form = useOptionalChatFormContext();
  const autoSendPrompts = useRecoilValue(store.autoSendPrompts);
  const setActivePrompt = useSetRecoilState(store.activePromptByIndex(chat?.index ?? 0));
  const excerpt = useMemo(() => text.trim().slice(0, EXCERPT_LIMIT), [text]);

  const actions = useMemo<TurnIntoAction[]>(
    () => [
      {
        id: 'study',
        labelKey: 'com_ui_turn_into_study',
        fallbackLabel: 'Study set',
        icon: GraduationCap,
        prompt: `/study ${excerpt}`,
      },
      {
        id: 'audio',
        labelKey: 'com_ui_turn_into_audio',
        fallbackLabel: 'Audio overview',
        icon: Headphones,
        prompt: `/audio ${excerpt}`,
      },
      {
        id: 'slides',
        labelKey: 'com_ui_turn_into_slides',
        fallbackLabel: 'Slides',
        icon: FileText,
        prompt: `/slides ${excerpt}`,
      },
      {
        id: 'task',
        labelKey: 'com_ui_turn_into_task',
        fallbackLabel: 'Task',
        icon: ListChecks,
        prompt: `/task ${excerpt.slice(0, 160)}`,
      },
      {
        id: 'template',
        labelKey: 'com_ui_turn_into_template',
        fallbackLabel: 'Save to templates',
        icon: LayoutTemplate,
        prompt: `/template-save Chat result ${excerpt}`,
      },
    ],
    [excerpt],
  );

  const handleSelect = useCallback(
    (prompt: string) => {
      if (autoSendPrompts && chat?.ask) {
        const submitted = chat.ask({ text: prompt });
        if (submitted !== false) {
          form?.reset();
        }
        return;
      }
      setActivePrompt(prompt);
      requestAnimationFrame(() => {
        document.getElementById(mainTextareaId)?.focus();
      });
    },
    [autoSendPrompts, chat, form, setActivePrompt],
  );

  if (!excerpt) {
    return null;
  }

  const groupLabel = localizeOrFallback(localize, 'com_ui_turn_into', 'Turn into');

  return (
    <div
      role="group"
      aria-label={groupLabel}
      data-testid="chat-result-actions"
      data-message-id={messageId}
      className="mt-2 flex flex-wrap items-center gap-2"
    >
      <span className="text-xs font-medium text-text-tertiary">{groupLabel}</span>
      {actions.map((action) => {
        const Icon = action.icon;
        return (
          <button
            key={action.id}
            type="button"
            data-testid={`chat-result-action-${action.id}`}
            onClick={() => handleSelect(action.prompt)}
            className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-border-light bg-surface-secondary px-3 py-1.5 text-xs font-medium text-text-secondary transition-colors hover:border-border-medium hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-text-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface-primary [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:px-4"
          >
            <Icon className="size-3.5" aria-hidden="true" />
            {localizeOrFallback(localize, action.labelKey, action.fallbackLabel)}
          </button>
        );
      })}
      <button
        type="button"
        onClick={() => navigate('/tools')}
        className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-transparent px-2.5 py-1.5 text-xs font-medium text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-text-primary"
      >
        <Wrench className="size-3.5" aria-hidden="true" />
        {localizeOrFallback(localize, 'com_ui_tools', 'Tools')}
      </button>
    </div>
  );
}
