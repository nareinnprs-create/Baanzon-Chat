/* eslint-disable no-nested-ternary */
import { useCallback, useEffect, useState } from 'react';
import { Button, Spinner } from '@librechat/client';
import { Download, History, RefreshCw, Trash2 } from 'lucide-react';
import type { DeepResearchHistoryApi, SavedRunRecord, SavedRunSummary } from './history';
import { downloadReportFile, reportToJson, reportToMarkdown } from './exportDocument';
import { useLocalize } from '~/hooks';

interface DeepResearchHistoryProps {
  api: DeepResearchHistoryApi;
  /** Initial run to open (e.g. from a chat-first deep_research_create link). */
  initialRunId?: string | null;
  onClose?: () => void;
  /** Restores a saved run's plan/step cursor into the workspace for resume. */
  onResume?: (run: SavedRunRecord) => void;
}

function formatWhen(value?: string): string {
  if (!value) {
    return '';
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString();
}

/**
 * Saved Deep Research run history: list, detail (plan/report), server export
 * (Markdown/JSON) and delete. The run store is the backend's durable record;
 * this panel is a thin client over `DeepResearchHistoryApi`.
 */
export default function DeepResearchHistory({
  api,
  initialRunId,
  onClose,
  onResume,
}: DeepResearchHistoryProps) {
  const localize = useLocalize();
  const [runs, setRuns] = useState<SavedRunSummary[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<SavedRunRecord | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const label = (key: string, fallback: string): string => {
    const value = (localize as unknown as (phraseKey: string) => string)(key);
    return value === key ? fallback : value;
  };

  const loadList = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const next = await api.list();
      setRuns(next);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not load research history');
    } finally {
      setIsLoading(false);
    }
  }, [api]);

  const openRun = useCallback(
    async (id: string) => {
      setDetailLoading(true);
      setActionError(null);
      try {
        const run = await api.get(id);
        setSelected(run);
      } catch (caught) {
        setActionError(caught instanceof Error ? caught.message : 'Could not load run');
      } finally {
        setDetailLoading(false);
      }
    },
    [api],
  );

  useEffect(() => {
    void loadList();
  }, [loadList]);

  useEffect(() => {
    if (initialRunId) {
      void openRun(initialRunId);
    }
  }, [initialRunId, openRun]);

  const handleExport = async (run: SavedRunRecord, format: 'markdown' | 'json') => {
    setActionError(null);
    try {
      const content = await api.exportRun(run.id, format);
      const filename = `research-${run.id}.${format === 'json' ? 'json' : 'md'}`;
      downloadReportFile(
        filename,
        content,
        format === 'json' ? 'application/json' : 'text/markdown',
      );
    } catch (caught) {
      // Server export unavailable: fall back to the local renderer when the report is loaded.
      if (run.report) {
        const content = format === 'json' ? reportToJson(run.report) : reportToMarkdown(run.report);
        downloadReportFile(
          `research-${run.id}.${format === 'json' ? 'json' : 'md'}`,
          content,
          format === 'json' ? 'application/json' : 'text/markdown',
        );
        return;
      }
      setActionError(caught instanceof Error ? caught.message : 'Export failed');
    }
  };

  const handleDelete = async (id: string) => {
    setActionError(null);
    try {
      await api.remove(id);
      setRuns((current) => current.filter((run) => run.id !== id));
      if (selected?.id === id) {
        setSelected(null);
      }
    } catch (caught) {
      setActionError(caught instanceof Error ? caught.message : 'Could not delete run');
    }
  };

  return (
    <section
      aria-label={label('com_ui_deep_research_history', 'Research history')}
      data-testid="deep-research-history"
      className="flex flex-col gap-3 rounded-xl border border-border-light bg-surface-secondary p-4"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold text-text-primary">
          <History className="size-4" aria-hidden="true" />
          {label('com_ui_deep_research_history', 'Research history')}
        </h2>
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => void loadList()}
            disabled={isLoading}
            aria-label={label('com_ui_refresh', 'Refresh')}
            data-testid="deep-research-history-refresh"
          >
            <RefreshCw className="size-3.5" aria-hidden="true" />
          </Button>
          {onClose ? (
            <Button type="button" variant="ghost" size="sm" onClick={onClose}>
              {label('com_ui_close', 'Close')}
            </Button>
          ) : null}
        </div>
      </div>

      {isLoading ? (
        <div className="flex items-center gap-2 text-xs text-text-secondary">
          <Spinner className="size-3.5" />
          {label('com_ui_loading', 'Loading…')}
        </div>
      ) : null}
      {error ? (
        <p
          role="alert"
          className="text-destructive text-xs"
          data-testid="deep-research-history-error"
        >
          {error}
        </p>
      ) : null}
      {!isLoading && !error && runs.length === 0 ? (
        <p className="text-xs text-text-secondary" data-testid="deep-research-history-empty">
          {label('com_ui_deep_research_no_history', 'No saved research runs yet.')}
        </p>
      ) : null}

      {runs.length > 0 ? (
        <ul
          className="flex max-h-64 flex-col gap-1 overflow-auto"
          data-testid="deep-research-history-list"
        >
          {runs.map((run) => (
            <li key={run.id} className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void openRun(run.id)}
                className="flex min-w-0 flex-1 flex-col rounded-lg px-2 py-1.5 text-left hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
                aria-current={selected?.id === run.id ? 'true' : undefined}
              >
                <span className="truncate text-sm font-medium text-text-primary">
                  {run.topic || run.id}
                </span>
                <span className="truncate text-xs text-text-secondary">
                  {run.status}
                  {run.createdAt ? ` · ${formatWhen(run.createdAt)}` : ''}
                </span>
              </button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="hover:text-destructive size-8 shrink-0 text-text-secondary"
                aria-label={`${label('com_ui_delete', 'Delete')} ${run.topic || run.id}`}
                onClick={() => void handleDelete(run.id)}
                data-testid={`deep-research-history-delete-${run.id}`}
              >
                <Trash2 className="size-3.5" aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      ) : null}

      {detailLoading ? (
        <div className="flex items-center gap-2 text-xs text-text-secondary">
          <Spinner className="size-3.5" />
          {label('com_ui_loading', 'Loading…')}
        </div>
      ) : null}
      {actionError ? (
        <p role="alert" className="text-destructive text-xs">
          {actionError}
        </p>
      ) : null}

      {selected ? (
        <div
          data-testid="deep-research-history-detail"
          className="flex flex-col gap-2 rounded-lg border border-border-light bg-surface-primary p-3"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-sm font-semibold text-text-primary">{selected.topic}</h3>
            <span className="text-xs text-text-secondary">
              {selected.status}
              {selected.createdAt ? ` · ${formatWhen(selected.createdAt)}` : ''}
            </span>
          </div>
          {selected.report ? (
            <>
              <p className="text-xs font-medium text-text-primary">{selected.report.title}</p>
              {selected.report.summary ? (
                <p className="text-xs leading-relaxed text-text-secondary">
                  {selected.report.summary}
                </p>
              ) : null}
              <ul className="flex flex-col gap-1">
                {selected.report.sections.map((section) => (
                  <li key={section.id} className="text-xs text-text-secondary">
                    <span className="font-medium text-text-primary">{section.heading}</span>
                    {section.body ? ` — ${section.body.slice(0, 160)}` : ''}
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void handleExport(selected, 'markdown')}
                  data-testid="deep-research-history-export-md"
                >
                  <Download className="mr-1 size-3.5" aria-hidden="true" />
                  {label('com_ui_deep_research_export_markdown', 'Export Markdown')}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void handleExport(selected, 'json')}
                  data-testid="deep-research-history-export-json"
                >
                  <Download className="mr-1 size-3.5" aria-hidden="true" />
                  {label('com_ui_deep_research_export_json', 'Export JSON')}
                </Button>
              </div>
            </>
          ) : selected.plan ? (
            <>
              <ul className="flex flex-col gap-1">
                {selected.plan.steps.map((step) => (
                  <li key={step.id} className="text-xs text-text-secondary">
                    <span className="font-medium text-text-primary">{step.title}</span>
                    {step.query ? ` - ${step.query}` : ''}
                  </li>
                ))}
              </ul>
              {onResume ? (
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="default"
                    size="sm"
                    onClick={() => onResume(selected)}
                    data-testid="deep-research-history-resume"
                  >
                    {label('com_ui_deep_research_resume_run', 'Resume run')}
                  </Button>
                </div>
              ) : null}
            </>
          ) : (
            <p className="text-xs text-text-secondary">
              {label(
                'com_ui_deep_research_run_plan_only',
                'This run has a plan but no report yet.',
              )}
            </p>
          )}
        </div>
      ) : null}
    </section>
  );
}
