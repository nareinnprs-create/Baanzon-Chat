/* eslint-disable no-nested-ternary */
import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Spinner } from '@librechat/client';
import type { PersistedWorkflowRun, WorkflowManagementApi } from './managementApi';
import { createWorkflowManagementApi } from './managementApi';
import { WORKFLOW_LABELS as L, formatLabel } from './labels';
import { cn } from '~/utils';

export interface WorkflowRunsHistoryProps {
  api?: WorkflowManagementApi;
  className?: string;
  limit?: number;
  onSelectRun?: (run: PersistedWorkflowRun) => void;
}

const STATUS_LABELS: Record<PersistedWorkflowRun['status'], string> = {
  pending: L.runStatusQueued,
  running: L.runStatusRunning,
  paused: L.runStatusPaused,
  succeeded: L.runStatusCompleted,
  failed: L.runStatusFailed,
  cancelled: L.runStatusCancelled,
};

/** Persisted run history for the authenticated user, newest first. */
export default function WorkflowRunsHistory({
  api: apiProp,
  className,
  limit,
  onSelectRun,
}: WorkflowRunsHistoryProps) {
  const [api] = useState<WorkflowManagementApi>(() => apiProp ?? createWorkflowManagementApi());
  const [runs, setRuns] = useState<PersistedWorkflowRun[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setRuns(await api.listRuns(limit != null ? { limit } : undefined));
    } catch {
      setError(L.runsHistoryError);
    } finally {
      setLoading(false);
    }
  }, [api, limit]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <section
      aria-label={L.runsHistoryHeading}
      data-testid="workflow-runs-history"
      className={cn('flex min-w-0 flex-col gap-3', className)}
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-text-primary">{L.runsHistoryHeading}</h2>
        <Button type="button" size="sm" variant="outline" onClick={() => void load()}>
          {L.runsHistoryRefresh}
        </Button>
      </header>
      {error != null ? <Alert variant="error">{error}</Alert> : null}
      {loading ? (
        <div role="status" className="flex items-center gap-2 text-sm text-text-secondary">
          <Spinner className="size-4" aria-hidden="true" />
        </div>
      ) : runs.length === 0 ? (
        <p className="text-sm text-text-secondary">{L.runsHistoryEmpty}</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {runs.map((run) => (
            <li key={run.runId} data-testid={`workflow-history-run-${run.runId}`}>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-auto w-full flex-col items-start justify-start gap-0.5 py-2 text-left"
                aria-label={formatLabel(L.runsHistorySelect, { run: run.runId })}
                onClick={() => onSelectRun?.(run)}
              >
                <span className="flex w-full items-center justify-between gap-2">
                  <span className="truncate font-mono text-text-primary">{run.runId}</span>
                  <span className="shrink-0 text-xs text-text-secondary">
                    {STATUS_LABELS[run.status]}
                  </span>
                </span>
                {run.startedAt ? (
                  <span className="text-xs text-text-secondary">
                    {formatLabel(L.runsHistoryStarted, { at: run.startedAt })}
                  </span>
                ) : null}
                {run.finishedAt ? (
                  <span className="text-xs text-text-secondary">
                    {formatLabel(L.runsHistoryFinished, { at: run.finishedAt })}
                  </span>
                ) : null}
                {run.error ? <span className="text-xs text-status-error">{run.error}</span> : null}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
