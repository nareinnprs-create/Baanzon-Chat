import { Share2, Trash2 } from 'lucide-react';
import { Alert, Button, Spinner } from '@librechat/client';
import type { DataLabDashboardSummary, DataLabShareMode } from 'librechat-data-provider';
import { DATA_LAB_LABELS } from './labels';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

export interface SavedViewsPanelProps {
  dashboards: DataLabDashboardSummary[];
  loading?: boolean;
  error?: string | null;
  activeId?: string | null;
  showHeading?: boolean;
  onOpen: (id: string) => void | Promise<void>;
  onDelete: (id: string) => void | Promise<void>;
  onShare?: (id: string) => void | Promise<void>;
  /** New share links default to live; snapshot freezes the view at share time. */
  shareMode?: DataLabShareMode;
  onShareModeChange?: (mode: DataLabShareMode) => void;
  onRetry: () => void;
  className?: string;
}

/** Saved-view list shared by the desktop sidebar and the mobile drawer. */
export default function SavedViewsPanel({
  dashboards,
  loading = false,
  error,
  activeId,
  showHeading = true,
  onOpen,
  onDelete,
  onShare,
  shareMode = 'live',
  onShareModeChange,
  onRetry,
  className,
}: SavedViewsPanelProps) {
  const localize = useLocalize();

  let content;
  if (loading && dashboards.length === 0) {
    content = (
      <p role="status" className="flex items-center gap-2 px-1 py-2 text-xs text-text-secondary">
        <Spinner className="size-3.5" aria-hidden="true" />
        {localize(DATA_LAB_LABELS.savedViewsLoading)}
      </p>
    );
  } else if (error != null && error !== '') {
    content = (
      <Alert variant="error" className="text-xs">
        <div className="flex flex-col items-start gap-2">
          <span>{error}</span>
          <Button type="button" variant="outline" size="sm" onClick={onRetry}>
            {localize(DATA_LAB_LABELS.retry)}
          </Button>
        </div>
      </Alert>
    );
  } else if (dashboards.length === 0) {
    content = (
      <div className="flex flex-col gap-1 px-1 py-2 text-xs text-text-secondary">
        <p className="font-medium text-text-primary">{localize(DATA_LAB_LABELS.noSavedViews)}</p>
        <p>{localize(DATA_LAB_LABELS.savedViewsEmptyHint)}</p>
      </div>
    );
  } else {
    content = (
      <ul className="flex flex-col gap-1" data-testid="datalab-dashboard-list">
        {dashboards.map((item) => (
          <li
            key={item.id}
            className={cn(
              'flex items-center gap-2 rounded-md px-2 py-1.5',
              activeId === item.id ? 'bg-surface-active-alt' : 'hover:bg-surface-hover',
            )}
          >
            <button
              type="button"
              onClick={() => void onOpen(item.id)}
              className="min-w-0 flex-1 truncate rounded text-left text-sm text-text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
            >
              {item.name}
            </button>
            <span className="shrink-0 text-[11px] tabular-nums text-text-muted">
              {localize(DATA_LAB_LABELS.summaryRows, {
                0: item.rowCount,
                1: item.columnCount,
              })}
            </span>
            {onShare ? (
              <button
                type="button"
                onClick={() => void onShare(item.id)}
                aria-label={`${localize(DATA_LAB_LABELS.shareView)}: ${item.name}`}
                title={localize(DATA_LAB_LABELS.shareView)}
                className="shrink-0 rounded p-1 text-text-secondary hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
              >
                <Share2 className="size-3.5" aria-hidden="true" />
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => void onDelete(item.id)}
              aria-label={`${localize(DATA_LAB_LABELS.deleteView)}: ${item.name}`}
              title={localize(DATA_LAB_LABELS.deleteView)}
              className="shrink-0 rounded p-1 text-text-secondary hover:bg-surface-hover hover:text-text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <div className={cn('flex flex-col gap-2', className)} data-testid="datalab-saved-views-panel">
      {showHeading ? (
        <h2 className="px-1 text-xs font-semibold uppercase tracking-wide text-text-secondary">
          {localize(DATA_LAB_LABELS.savedViews)}
        </h2>
      ) : null}
      {onShare && onShareModeChange ? (
        <label
          className="flex items-center gap-2 px-1 text-xs text-text-secondary"
          title={localize(DATA_LAB_LABELS.liveShareHint)}
        >
          <input
            type="checkbox"
            checked={shareMode === 'live'}
            onChange={(event) => onShareModeChange(event.target.checked ? 'live' : 'snapshot')}
            data-testid="datalab-live-share-toggle"
            className="size-3.5 accent-text-primary"
          />
          {localize(DATA_LAB_LABELS.liveShare)}
        </label>
      ) : null}
      {content}
    </div>
  );
}
