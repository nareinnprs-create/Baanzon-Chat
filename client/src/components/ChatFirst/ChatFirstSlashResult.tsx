import { useAtom } from 'jotai';
import { X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { isApprovalPendingResult, localizeOrFallback } from './utils';
import ChatFirstToolCard from './ChatFirstToolCard';
import { chatFirstSlashStateAtom } from './state';
import { useLocalize } from '~/hooks';

/** Inline result cards for deterministic `/command` execution in chat. */
export default function ChatFirstSlashResult({
  conversationId,
  onApprove,
  onReject,
}: {
  conversationId?: string | null;
  onApprove?: () => void;
  onReject?: () => void;
}) {
  const localize = useLocalize();
  const [states, setStates] = useAtom(chatFirstSlashStateAtom);
  const key = conversationId ?? 'new';
  const state = states[key];
  if (!state) {
    return null;
  }

  const dismiss = () => setStates((previous) => ({ ...previous, [key]: null }));
  const awaiting = state.status === 'awaiting_approval';
  const cards =
    state.steps != null && state.steps.length > 0
      ? state.steps
      : [{ toolId: state.toolId, toolName: state.toolName, result: state.result }];

  return (
    <div
      data-testid="chat-first-slash-result"
      className="relative mx-auto mb-2 w-full md:max-w-3xl xl:max-w-4xl"
    >
      {cards.map((step, index) => (
        <ChatFirstToolCard
          key={`${step.toolId}-${index}`}
          name={step.toolName ?? step.result?.toolName ?? ''}
          toolId={step.toolId}
          approval={step.result?.approval ?? null}
          output={step.result != null ? JSON.stringify(step.result) : undefined}
          isSubmitting={state.status === 'pending' && step.result == null}
          approvalPending={awaiting && isApprovalPendingResult(step.result)}
          onApprove={onApprove}
          onReject={onReject}
        />
      ))}
      <div className="flex justify-end">
        <Link
          to="/chat-first/audit"
          data-testid="chat-first-view-activity"
          className="rounded-md px-1.5 py-0.5 text-xs font-medium text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
        >
          {localizeOrFallback(localize, 'com_ui_view_activity', 'View activity')}
        </Link>
      </div>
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
