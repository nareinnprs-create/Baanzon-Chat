import { useAtom } from 'jotai';
import { X } from 'lucide-react';
import ChatFirstToolCard from './ChatFirstToolCard';
import { chatFirstSlashStateAtom } from './state';
import { useLocalize } from '~/hooks';

/** Inline result card for a deterministic `/command` execution in chat. */
export default function ChatFirstSlashResult({
  conversationId,
}: {
  conversationId?: string | null;
}) {
  const localize = useLocalize();
  const [states, setStates] = useAtom(chatFirstSlashStateAtom);
  const key = conversationId ?? 'new';
  const state = states[key];
  if (!state) {
    return null;
  }

  const dismiss = () => setStates((previous) => ({ ...previous, [key]: null }));

  return (
    <div
      data-testid="chat-first-slash-result"
      className="relative mx-auto mb-2 w-full md:max-w-3xl xl:max-w-4xl"
    >
      <ChatFirstToolCard
        name={state.toolName ?? state.result?.toolName ?? ''}
        toolId={state.toolId}
        approval={state.result?.approval ?? null}
        output={state.result != null ? JSON.stringify(state.result) : undefined}
        isSubmitting={state.status === 'pending'}
      />
      <button
        type="button"
        onClick={dismiss}
        aria-label={localize('com_ui_close')}
        data-testid="chat-first-slash-result-dismiss"
        className="absolute right-5 top-5 inline-flex size-7 items-center justify-center rounded-md text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
      >
        <X className="size-3.5" aria-hidden="true" />
      </button>
    </div>
  );
}
