import { History, RefreshCw } from 'lucide-react';
import { Button, Spinner } from '@librechat/client';
import type { BrowserRunRecord } from './types';
import { RUN_STATUS_LABEL_KEYS, localizeBrowserAgent, localizeBrowserAgentKey } from './labels';
import useLocalize from '~/hooks/useLocalize';
import { cn } from '~/utils';

export interface RunHistoryProps {
  runs: BrowserRunRecord[];
  loading: boolean;
  activeRunId: string | null;
  onSelect: (run: BrowserRunRecord) => void;
  onRefresh: () => void;
}

const RUN_STATUS_CLASSES: Record<string, string> = {
  pending_approval: 'border-status-warning-border bg-status-warning-subtle text-status-warning',
  approved: 'border-status-info-border bg-status-info-subtle text-status-info',
  running: 'border-status-info-border bg-status-info-subtle text-status-info',
  completed: 'border-status-success-border bg-status-success-subtle text-status-success',
  failed: 'border-status-error-border bg-status-error-subtle text-status-error',
  cancelled: 'border-status-neutral-border bg-status-neutral-subtle text-status-neutral',
  rejected: 'border-status-neutral-border bg-status-neutral-subtle text-status-neutral',
};

function formatDate(value: BrowserRunRecord['createdAt']): string {
  if (!value) {
    return '';
  }
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return date.toLocaleString();
}

export default function RunHistory({
  runs,
  loading,
  activeRunId,
  onSelect,
  onRefresh,
}: RunHistoryProps) {
  const localize = useLocalize();

  return (
    <section className="flex flex-col gap-3" data-testid="browser-agent-history">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-text-primary">
          <History className="size-4" aria-hidden="true" />
          {localizeBrowserAgent(localize, 'historyHeading')}
        </h2>
        <Button type="button" size="sm" variant="outline" disabled={loading} onClick={onRefresh}>
          <RefreshCw className={cn('size-3.5', loading && 'animate-spin')} aria-hidden="true" />
          {localizeBrowserAgent(localize, 'historyRefresh')}
        </Button>
      </div>

      {loading && runs.length === 0 ? (
        <div role="status" className="flex items-center gap-2 text-xs text-text-secondary">
          <Spinner className="size-4" aria-hidden="true" />
          {localizeBrowserAgent(localize, 'historyLoading')}
        </div>
      ) : null}

      {!loading && runs.length === 0 ? (
        <p className="text-xs text-text-secondary">
          {localizeBrowserAgent(localize, 'historyEmpty')}
        </p>
      ) : null}

      {runs.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {runs.map((run) => {
            const runId = run.id ?? String(run._id ?? '');
            const active = activeRunId != null && runId === activeRunId;
            const created = formatDate(run.createdAt);
            return (
              <li key={runId}>
                <button
                  type="button"
                  data-testid={`browser-agent-history-run-${runId}`}
                  aria-current={active ? 'true' : undefined}
                  onClick={() => onSelect(run)}
                  className={cn(
                    'flex w-full flex-col gap-1.5 rounded-xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary',
                    active
                      ? 'border-border-heavy bg-surface-tertiary'
                      : 'border-border-light bg-surface-primary hover:bg-surface-hover',
                  )}
                >
                  <span className="line-clamp-2 text-sm font-medium text-text-primary">
                    {run.goal}
                  </span>
                  <span className="flex flex-wrap items-center gap-2 text-xs text-text-secondary">
                    <span
                      className={cn(
                        'inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium',
                        RUN_STATUS_CLASSES[run.status] ??
                          'border-status-neutral-border bg-status-neutral-subtle text-status-neutral',
                      )}
                    >
                      {localizeBrowserAgentKey(localize, RUN_STATUS_LABEL_KEYS[run.status])}
                    </span>
                    <span>
                      {localizeBrowserAgent(localize, 'historySteps', {
                        count: run.steps.length,
                      })}
                    </span>
                    {created ? <span>{created}</span> : null}
                  </span>
                  <span className="text-xs font-medium text-text-secondary">
                    {localizeBrowserAgent(localize, 'historyOpen')}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}
