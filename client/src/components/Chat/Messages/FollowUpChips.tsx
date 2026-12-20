import { useCallback, useContext, useMemo } from 'react';
import { useRecoilValue, useSetRecoilState } from 'recoil';
import { ChatContext, useOptionalChatFormContext } from '~/Providers';
import { useLocalize, type TranslationKeys } from '~/hooks';
import { mainTextareaId } from '~/common';
import store from '~/store';

type FollowUp = {
  key: string;
  labelKey: TranslationKeys;
  fallbackLabel: string;
  prompt: string;
};

/** Follow-up suggestions offered after a settled assistant response. Labels
 *  and prompts are deliberately short so a chip can be sent verbatim when
 *  auto-send is on, or dropped into the composer otherwise. */
const FOLLOW_UPS: FollowUp[] = [
  {
    key: 'summarize',
    labelKey: 'com_ui_follow_up_summarize' as TranslationKeys,
    fallbackLabel: 'Summarize',
    prompt: 'Summarize the key points of your previous response.',
  },
  {
    key: 'simplify',
    labelKey: 'com_ui_follow_up_explain_simpler' as TranslationKeys,
    fallbackLabel: 'Explain simpler',
    prompt: 'Explain that more simply.',
  },
  {
    key: 'next-steps',
    labelKey: 'com_ui_follow_up_next_steps' as TranslationKeys,
    fallbackLabel: 'Next steps',
    prompt: 'What are the next steps?',
  },
];

/** Translation keys for the follow-up UI are not yet in the locale bundle, so
 *  fall back to the English label instead of rendering the raw key. */
export function localizeWithFallback(
  localize: ReturnType<typeof useLocalize>,
  key: TranslationKeys,
  fallback: string,
): string {
  const value = localize(key);
  return value === key ? fallback : value;
}

export default function FollowUpChips({ messageId }: { messageId?: string }) {
  const localize = useLocalize();
  const chat = useContext(ChatContext);
  const form = useOptionalChatFormContext();
  const autoSendPrompts = useRecoilValue(store.autoSendPrompts);
  const setActivePrompt = useSetRecoilState(store.activePromptByIndex(chat?.index ?? 0));

  const label = useMemo(
    () =>
      localizeWithFallback(
        localize,
        'com_ui_follow_up_suggestions' as TranslationKeys,
        'Suggested follow-ups',
      ),
    [localize],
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

  return (
    <div
      role="group"
      aria-label={label}
      data-testid="follow-up-chips"
      data-message-id={messageId}
      className="mt-2 flex flex-wrap items-center gap-2"
    >
      {FOLLOW_UPS.map((item) => (
        <button
          key={item.key}
          type="button"
          onClick={() => handleSelect(item.prompt)}
          className="inline-flex min-h-8 items-center rounded-full border border-border-light bg-surface-secondary px-3 py-1.5 text-xs font-medium text-text-secondary transition-colors hover:border-border-medium hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-text-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface-primary [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:px-4"
        >
          {localizeWithFallback(localize, item.labelKey, item.fallbackLabel)}
        </button>
      ))}
    </div>
  );
}
