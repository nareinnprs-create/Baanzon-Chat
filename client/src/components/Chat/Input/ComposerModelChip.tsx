import { Cpu } from 'lucide-react';
import type { TConversation } from 'librechat-data-provider';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

/**
 * Compact model/mode chip inside the composer. It reads the conversation's
 * current model and delegates to the existing header selector, so there is a
 * single model picker and no duplicate accessible name with the shell agent.
 */
export default function ComposerModelChip({
  conversation,
  disabled = false,
}: {
  conversation: TConversation | null;
  disabled?: boolean;
}) {
  const localize = useLocalize();
  const model = conversation?.model?.trim();
  const endpoint = (conversation?.endpointType ?? conversation?.endpoint ?? '').trim();
  const label = model || endpoint;

  if (!label) {
    return null;
  }

  const openModelSelector = () => {
    const trigger = document.querySelector<HTMLElement>('[data-testid="model-selector-button"]');
    trigger?.click();
  };

  return (
    <button
      type="button"
      data-testid="composer-model-chip"
      aria-label={`${localize('com_ui_model')}: ${label}`}
      aria-haspopup="menu"
      title={localize('com_ui_select_model')}
      disabled={disabled}
      onClick={openModelSelector}
      className={cn(
        'inline-flex min-h-11 max-w-[11rem] shrink-0 items-center gap-1.5 rounded-xl border border-border-light px-2.5',
        'text-xs font-medium text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary',
        'disabled:cursor-not-allowed disabled:opacity-50',
      )}
    >
      <Cpu className="size-3.5 shrink-0" aria-hidden="true" />
      <span className="truncate">{label}</span>
    </button>
  );
}
