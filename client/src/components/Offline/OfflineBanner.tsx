import { useAtomValue } from 'jotai';
import { Gauge, RefreshCw, WifiOff } from 'lucide-react';
import { getOfflineActionQueue, useOfflineActionSummary } from '~/hooks/useOfflineQueue';
import { isSlowNetwork, useNetworkStatus } from '~/hooks/useNetworkStatus';
import { localizeOrFallback } from '~/components/ChatFirst/utils';
import { offlinePendingSendsAtom } from '~/utils/offline';
import useLocalize from '~/hooks/useLocalize';
import { useLowDataMode } from './lowData';
import cn from '~/utils/cn';

/**
 * App-level connectivity strip: offline notice with queued count, a 2G/Save-Data
 * prompt for low-data mode, and a sync/retry row for queued feature actions.
 * Polite live region so screen readers hear connectivity changes.
 */
export default function OfflineBanner({ className }: { className?: string }) {
  const localize = useLocalize();
  const copy = (key: string, fallback: string): string =>
    localizeOrFallback(localize, key, fallback);
  const network = useNetworkStatus();
  const pendingSends = useAtomValue(offlinePendingSendsAtom);
  const { pendingCount: pendingActions, failedCount: failedActions } = useOfflineActionSummary();
  const lowData = useLowDataMode();

  const queuedSends = pendingSends.filter((item) => item.status !== 'failed').length;
  const failedSends = pendingSends.filter((item) => item.status === 'failed').length;
  const queued = queuedSends + pendingActions;
  const failed = failedSends + failedActions;
  const slow = network.online && isSlowNetwork(network) && !lowData.active;

  if (network.online && !slow && queued === 0 && failed === 0) {
    return null;
  }

  const syncActions = (): void => {
    getOfflineActionQueue().clearErrors();
    void getOfflineActionQueue().flush();
  };

  const buttonClass = cn(
    'inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-border-light px-2.5',
    'font-medium text-text-primary transition-colors hover:bg-surface-hover',
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary',
  );

  return (
    <div
      data-testid="offline-banner"
      role="status"
      aria-live="polite"
      className={cn(
        'flex flex-wrap items-center gap-2 border-b border-border-light bg-surface-secondary px-3 py-2 text-xs text-text-secondary',
        className,
      )}
    >
      {!network.online && (
        <span className="inline-flex flex-wrap items-center gap-1.5">
          <WifiOff className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="font-medium text-text-primary">{copy('com_ui_offline', 'Offline')}</span>
          <span>
            {copy(
              'com_ui_offline_banner_body',
              'Cached notes and drafts are available. Messages and actions will sync when you reconnect.',
            )}
          </span>
          {queued > 0 && (
            <span data-testid="offline-banner-queued">
              {copy(
                'com_ui_offline_banner_queued',
                '{{count}} item(s) saved to send later.',
              ).replace('{{count}}', String(queued))}
            </span>
          )}
        </span>
      )}

      {slow && (
        <span className="inline-flex flex-wrap items-center gap-2">
          <Gauge className="size-3.5 shrink-0" aria-hidden="true" />
          <span data-testid="offline-banner-slow">
            {copy(
              'com_ui_offline_banner_slow',
              'Slow connection ({{type}}). Low-data mode skips heavy images and autoplay.',
            ).replace('{{type}}', network.effectiveType ?? '2G')}
          </span>
          <button
            type="button"
            data-testid="offline-banner-low-data"
            onClick={() => lowData.setEnabled(true)}
            className={buttonClass}
          >
            {copy('com_ui_enable_low_data', 'Turn on low-data mode')}
          </button>
        </span>
      )}

      {network.online && !slow && failed > 0 && (
        <span className="inline-flex flex-wrap items-center gap-2">
          <span data-testid="offline-banner-failed">
            {copy('com_ui_offline_banner_failed', "Couldn't sync {{count}} saved item(s).").replace(
              '{{count}}',
              String(failed),
            )}
          </span>
          <button
            type="button"
            data-testid="offline-banner-retry"
            onClick={syncActions}
            className={buttonClass}
          >
            <RefreshCw className="size-3.5 shrink-0" aria-hidden="true" />
            {copy('com_ui_retry', 'Retry')}
          </button>
        </span>
      )}

      {network.online && !slow && failed === 0 && queued > 0 && (
        <span className="inline-flex flex-wrap items-center gap-2">
          <span data-testid="offline-banner-queued">
            {copy(
              'com_ui_offline_banner_syncing',
              '{{count}} saved item(s) waiting to sync.',
            ).replace('{{count}}', String(queued))}
          </span>
          {pendingActions > 0 && (
            <button
              type="button"
              data-testid="offline-banner-sync"
              onClick={syncActions}
              className={buttonClass}
            >
              <RefreshCw className="size-3.5 shrink-0" aria-hidden="true" />
              {copy('com_ui_sync_now', 'Sync now')}
            </button>
          )}
        </span>
      )}
    </div>
  );
}
