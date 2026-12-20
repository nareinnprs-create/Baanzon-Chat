import { useAtomValue } from 'jotai';
import { AlertCircle, RefreshCw, WifiOff } from 'lucide-react';
import { getOfflineQueue, offlineOnlineAtom, offlinePendingSendsAtom } from '~/utils/offline';
import useComposerCopy from './composerCopy';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

/**
 * Composer status strip: offline state, queued messages, and a retry for
 * failed offline sends. Rendered as a polite live region so screen readers
 * hear connectivity changes without interrupting typing.
 */
export default function ComposerStatus({ conversationId }: { conversationId?: string | null }) {
  const localize = useLocalize();
  const copy = useComposerCopy();
  const isOnline = useAtomValue(offlineOnlineAtom);
  const allPending = useAtomValue(offlinePendingSendsAtom);
  const pending = allPending.filter(
    (item) => conversationId === undefined || item.conversationId === conversationId,
  );
  const failed = pending.filter((item) => item.status === 'failed');
  const queued = pending.filter((item) => item.status !== 'failed');

  if (isOnline && pending.length === 0) {
    return null;
  }

  const retry = () => {
    void getOfflineQueue().flush({ conversationId: conversationId ?? null });
  };

  return (
    <div
      data-testid="composer-status"
      role="status"
      aria-live="polite"
      className="flex flex-wrap items-center gap-2 border-t border-border-light px-3 py-1.5 text-xs text-text-secondary"
    >
      {!isOnline && (
        <span className="inline-flex items-center gap-1.5">
          <WifiOff className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="font-medium text-text-primary">{localize('com_ui_offline')}</span>
          <span>
            {copy('com_ui_composer_offline_hint', "Messages will send when you're back online.")}
          </span>
        </span>
      )}
      {isOnline && failed.length > 0 && (
        <>
          <span className="inline-flex items-center gap-1.5 text-status-error">
            <AlertCircle className="size-3.5 shrink-0" aria-hidden="true" />
            {localize('com_ui_offline_send_failed')}
          </span>
          <button
            type="button"
            data-testid="composer-status-retry"
            onClick={retry}
            className={cn(
              'inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-border-light px-2.5',
              'font-medium text-text-primary transition-colors hover:bg-surface-hover',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary',
            )}
          >
            <RefreshCw className="size-3.5 shrink-0" aria-hidden="true" />
            {localize('com_ui_retry')}
          </button>
        </>
      )}
      {isOnline && failed.length === 0 && queued.length > 0 && (
        <span>{localize('com_ui_offline_send_queued')}</span>
      )}
    </div>
  );
}
