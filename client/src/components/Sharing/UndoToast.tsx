import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useLocalize } from '~/hooks';

/**
 * Fixed-position toast with an Undo action. Callers own the commit timer so a
 * destructive request can be deferred until the undo window closes.
 */
export default function UndoToast({
  message,
  undoLabel,
  onUndo,
  onDismiss,
  testId = 'undo-toast',
}: {
  message: string;
  undoLabel: string;
  onUndo: () => void;
  onDismiss?: () => void;
  testId?: string;
}) {
  const localize = useLocalize();
  if (typeof document === 'undefined') {
    return null;
  }
  return createPortal(
    <div
      role="status"
      aria-live="polite"
      data-testid={testId}
      className="fixed bottom-4 left-1/2 z-[210] flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-3 rounded-xl border border-border-light bg-surface-dialog px-4 py-2.5 text-sm text-text-primary shadow-[var(--shadow-popover)]"
    >
      <span className="min-w-0 truncate">{message}</span>
      <button
        type="button"
        onClick={onUndo}
        data-testid={`${testId}-undo`}
        className="shrink-0 rounded-full bg-surface-submit px-3 py-1 text-xs font-medium text-text-inverted transition-colors hover:bg-surface-submit-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
      >
        {undoLabel}
      </button>
      {onDismiss != null && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label={localize('com_ui_close')}
          className="inline-flex size-7 shrink-0 items-center justify-center rounded-full text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
        >
          <X className="size-3.5" aria-hidden="true" />
        </button>
      )}
    </div>,
    document.body,
  );
}
