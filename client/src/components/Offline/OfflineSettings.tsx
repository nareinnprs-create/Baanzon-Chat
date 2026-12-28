import { useCallback, useState } from 'react';
import { useAtomValue } from 'jotai';
import { Database, RefreshCw, Trash2, Wifi, WifiOff } from 'lucide-react';
import { getOfflineActionQueue, useOfflineActionSummary } from '~/hooks/useOfflineQueue';
import { localizeOrFallback } from '~/components/ChatFirst/utils';
import { useNetworkStatus } from '~/hooks/useNetworkStatus';
import { offlinePendingSendsAtom } from '~/utils/offline';
import { getOfflineCache } from '~/utils/offlineCache';
import useLocalize from '~/hooks/useLocalize';
import { useLowDataMode } from './lowData';
import cn from '~/utils/cn';

type CacheSummary = { key: string; updatedAt: number; stale: boolean };

const listCacheEntries = (): CacheSummary[] => {
  const cache = getOfflineCache();
  return cache
    .keys()
    .map((key) => {
      const entry = cache.read(key);
      return entry == null ? null : { key, updatedAt: entry.updatedAt, stale: entry.stale };
    })
    .filter((entry): entry is CacheSummary => entry != null);
};

export const formatAge = (
  updatedAt: number,
  copy: (key: string, fallback: string) => string,
  now: number = Date.now(),
): string => {
  const minutes = Math.floor(Math.max(0, now - updatedAt) / 60_000);
  if (minutes < 1) return copy('com_ui_offline_cache_age_just_now', 'just now');
  if (minutes < 60) {
    return copy('com_ui_offline_cache_age_minutes', '{{count}}m ago').replace(
      '{{count}}',
      String(minutes),
    );
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return copy('com_ui_offline_cache_age_hours', '{{count}}h ago').replace(
      '{{count}}',
      String(hours),
    );
  }
  return copy('com_ui_offline_cache_age_days', '{{count}}d ago').replace(
    '{{count}}',
    String(Math.floor(hours / 24)),
  );
};

const buttonClass = cn(
  'inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-border-light px-2.5',
  'text-xs font-medium text-text-primary transition-colors hover:bg-surface-hover',
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary',
);

/**
 * Settings panel for offline & low-data behaviour: network summary, persisted
 * low-data toggle, queue sync/retry controls, and offline cache management.
 */
export default function OfflineSettings({ className }: { className?: string }) {
  const localize = useLocalize();
  const copy = (key: string, fallback: string): string =>
    localizeOrFallback(localize, key, fallback);
  const network = useNetworkStatus();
  const lowData = useLowDataMode();
  const pendingSends = useAtomValue(offlinePendingSendsAtom);
  const { pendingCount: pendingActions, failedCount: failedActions } = useOfflineActionSummary();
  const [cacheEntries, setCacheEntries] = useState<CacheSummary[]>(listCacheEntries);
  const [status, setStatus] = useState<string | null>(null);

  const refreshCache = useCallback(() => setCacheEntries(listCacheEntries()), []);

  const pendingMessages = pendingSends.filter((item) => item.status !== 'failed').length;
  const failedMessages = pendingSends.filter((item) => item.status === 'failed').length;
  const queuedTotal = pendingMessages + pendingActions;
  const failedTotal = failedMessages + failedActions;

  const syncNow = (): void => {
    getOfflineActionQueue().clearErrors();
    void getOfflineActionQueue()
      .flush()
      .then((result) => {
        setStatus(
          copy(
            'com_ui_offline_settings_synced',
            'Synced {{sent}} item(s), {{remaining}} still queued.',
          )
            .replace('{{sent}}', String(result.sent.length))
            .replace('{{remaining}}', String(result.remaining.length)),
        );
      })
      .catch(() => {
        setStatus(copy('com_ui_offline_settings_sync_failed', 'Sync failed. Will retry later.'));
      });
  };

  const clearFailed = (): void => {
    const cleared = getOfflineActionQueue().clearErrors();
    setStatus(
      copy(
        'com_ui_offline_settings_cleared',
        'Cleared {{count}} error(s); queued for retry.',
      ).replace('{{count}}', String(cleared)),
    );
  };

  const clearCache = (): void => {
    getOfflineCache().clear();
    refreshCache();
    setStatus(copy('com_ui_offline_cache_cleared', 'Cached workspace data cleared.'));
  };

  return (
    <section
      data-testid="offline-settings"
      aria-label={copy('com_ui_offline_settings', 'Offline and low-data')}
      className={cn(
        'flex flex-col gap-4 rounded-xl border border-border-light bg-surface-primary p-4 text-sm text-text-primary',
        className,
      )}
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">
          {copy('com_ui_offline_settings_title', 'Offline & low-data')}
        </h2>
        <span
          data-testid="offline-settings-network"
          className="inline-flex items-center gap-1.5 text-xs text-text-secondary"
        >
          {network.online ? (
            <Wifi className="size-3.5" aria-hidden="true" />
          ) : (
            <WifiOff className="size-3.5" aria-hidden="true" />
          )}
          {network.online ? copy('com_ui_online', 'Online') : copy('com_ui_offline', 'Offline')}
          {network.effectiveType != null && ` · ${network.effectiveType}`}
          {network.saveData && ` · ${copy('com_ui_save_data', 'Save-Data')}`}
        </span>
      </header>

      <label className="flex items-start justify-between gap-3">
        <span>
          <span className="block font-medium">{copy('com_ui_low_data_mode', 'Low-data mode')}</span>
          <span className="block text-xs text-text-secondary">
            {copy(
              'com_ui_low_data_mode_description',
              'Skips heavy images and autoplay, keeps text first, and suits 2G connections.',
            )}
          </span>
        </span>
        <input
          data-testid="low-data-toggle"
          type="checkbox"
          role="switch"
          aria-checked={lowData.active}
          checked={lowData.active}
          onChange={(event) => lowData.setEnabled(event.target.checked)}
          className="mt-0.5 size-5 shrink-0 accent-black"
        />
      </label>
      {network.saveData && (
        <p data-testid="low-data-savedata-note" className="text-xs text-text-secondary">
          {copy(
            'com_ui_low_data_savedata_note',
            'Browser Save-Data is on, so low-data mode stays active.',
          )}
        </p>
      )}

      <div className="flex flex-col gap-2 border-t border-border-light pt-3">
        <p data-testid="offline-settings-queue" className="text-xs text-text-secondary">
          {copy(
            'com_ui_offline_settings_queue',
            '{{total}} saved item(s) waiting ({{actions}} action(s), {{messages}} message(s)); {{failed}} failed.',
          )
            .replace('{{total}}', String(queuedTotal))
            .replace('{{actions}}', String(pendingActions))
            .replace('{{messages}}', String(pendingMessages))
            .replace('{{failed}}', String(failedTotal))}
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            data-testid="offline-settings-sync"
            onClick={syncNow}
            className={buttonClass}
          >
            <RefreshCw className="size-3.5" aria-hidden="true" />
            {copy('com_ui_sync_now', 'Sync now')}
          </button>
          {failedActions > 0 && (
            <button
              type="button"
              data-testid="offline-settings-clear-failed"
              onClick={clearFailed}
              className={buttonClass}
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
              {copy('com_ui_clear_failed', 'Clear failed')}
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-2 border-t border-border-light pt-3">
        <span className="inline-flex items-center gap-1.5 font-medium">
          <Database className="size-3.5" aria-hidden="true" />
          {copy('com_ui_offline_cache', 'Offline cache')}
        </span>
        {cacheEntries.length === 0 ? (
          <p data-testid="offline-cache-empty" className="text-xs text-text-secondary">
            {copy('com_ui_offline_cache_empty', 'No cached workspace data yet.')}
          </p>
        ) : (
          <ul data-testid="offline-cache-list" className="flex flex-col gap-1 text-xs">
            {cacheEntries.map((entry) => (
              <li key={entry.key} data-testid={`offline-cache-${entry.key}`}>
                {entry.key} · {formatAge(entry.updatedAt, copy)}
                {entry.stale && ` · ${copy('com_ui_offline_cache_stale', 'stale')}`}
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            data-testid="offline-cache-clear"
            onClick={clearCache}
            className={buttonClass}
          >
            <Trash2 className="size-3.5" aria-hidden="true" />
            {copy('com_ui_clear_cache', 'Clear cached data')}
          </button>
        </div>
      </div>

      {status != null && (
        <p
          data-testid="offline-settings-status"
          role="status"
          className="text-xs text-text-secondary"
        >
          {status}
        </p>
      )}
    </section>
  );
}
