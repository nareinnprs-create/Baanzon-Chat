import { useCallback, useEffect, useState } from 'react';
import { Activity, Eye, RefreshCw, Trash2 } from 'lucide-react';
import { Alert, Button, Input, Label, Spinner, useToastContext } from '@librechat/client';
import type { AdminTelemetryEvent } from './adminApi';
import type { AdminColumn } from './AdminDataTable';
import { listAdminTelemetry, revealAdminTelemetry, runAdminTelemetryRetention } from './adminApi';
import { AdminEmptyState, AdminLayout, AdminToolbar, localizeKey, useIsAdmin } from './index';
import AdminDataTable from './AdminDataTable';
import { useLocalize } from '~/hooks';

const PAGE_SIZE = 25;
const LOAD_ERROR_KEY = 'com_ui_admin_console_action_error';

function formatTime(value?: string): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

export default function TelemetryPanel() {
  const localize = useLocalize();
  const isAdmin = useIsAdmin();
  const { showToast } = useToastContext();
  const [events, setEvents] = useState<AdminTelemetryEvent[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [offset, setOffset] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [userId, setUserId] = useState('');
  const [moduleName, setModuleName] = useState('');
  const [outcome, setOutcome] = useState('');
  const [appliedFilters, setAppliedFilters] = useState({ userId: '', module: '', outcome: '' });
  const [revealingId, setRevealingId] = useState<string | null>(null);
  const [revealed, setRevealed] = useState<{ id: string; content: unknown } | null>(null);
  const [revealError, setRevealError] = useState<string | null>(null);
  const [retentionBusy, setRetentionBusy] = useState(false);

  const load = useCallback(async (nextOffset: number, filters: typeof appliedFilters) => {
    setIsLoading(true);
    setError(null);
    try {
      const data = await listAdminTelemetry({
        limit: PAGE_SIZE,
        offset: nextOffset,
        ...(filters.userId.trim() ? { userId: filters.userId.trim() } : {}),
        ...(filters.module.trim() ? { module: filters.module.trim() } : {}),
        ...(filters.outcome.trim() ? { outcome: filters.outcome.trim() } : {}),
      });
      setEvents(data.events ?? []);
      setHasMore(Boolean(data.hasMore));
      setOffset(nextOffset);
    } catch (err) {
      setError(err instanceof Error ? err.message : LOAD_ERROR_KEY);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isAdmin) void load(0, appliedFilters);
    // Only refetch when the applied filters change; load is stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin, appliedFilters]);

  const applyFilters = () => {
    const next = { userId, module: moduleName, outcome };
    setRevealed(null);
    setRevealError(null);
    if (
      next.userId === appliedFilters.userId &&
      next.module === appliedFilters.module &&
      next.outcome === appliedFilters.outcome
    ) {
      void load(0, next);
    } else {
      setAppliedFilters(next);
    }
  };

  const clearFilters = () => {
    setUserId('');
    setModuleName('');
    setOutcome('');
    setRevealed(null);
    setRevealError(null);
    setAppliedFilters({ userId: '', module: '', outcome: '' });
  };

  const handleReveal = async (event: AdminTelemetryEvent) => {
    setRevealingId(event.id);
    setRevealError(null);
    try {
      const result = await revealAdminTelemetry(event.id);
      setRevealed({ id: result.id, content: result.content });
    } catch (err) {
      setRevealError(err instanceof Error ? err.message : LOAD_ERROR_KEY);
    } finally {
      setRevealingId(null);
    }
  };

  const handleRunRetention = async () => {
    setRetentionBusy(true);
    try {
      await runAdminTelemetryRetention();
      showToast({
        message: localizeKey(localize, 'com_ui_admin_telemetry_retention_done'),
        status: 'success',
      });
      await load(offset, appliedFilters);
    } catch (err) {
      showToast({
        message: err instanceof Error ? err.message : localizeKey(localize, LOAD_ERROR_KEY),
        status: 'error',
      });
    } finally {
      setRetentionBusy(false);
    }
  };

  const columns: AdminColumn<AdminTelemetryEvent>[] = [
    {
      id: 'occurredAt',
      header: localizeKey(localize, 'com_ui_enterprise_audit_column_time'),
      cell: (event) => (
        <span className="whitespace-nowrap text-xs text-text-secondary">
          {formatTime(event.occurredAt)}
        </span>
      ),
    },
    {
      id: 'userId',
      header: localizeKey(localize, 'com_ui_admin_telemetry_column_user'),
      cell: (event) => (
        <span className="max-w-[10rem] truncate font-mono text-xs text-text-primary">
          {event.userId}
        </span>
      ),
    },
    {
      id: 'module',
      header: localizeKey(localize, 'com_ui_admin_telemetry_module'),
      cell: (event) => (
        <div className="flex min-w-0 flex-col text-xs">
          <span className="font-medium text-text-primary">{event.module}</span>
          <span className="text-text-secondary">{event.action}</span>
        </div>
      ),
    },
    {
      id: 'outcome',
      header: localizeKey(localize, 'com_ui_enterprise_audit_column_outcome'),
      cell: (event) => (
        <span className="rounded-md border border-border-light px-1.5 py-0.5 text-xs text-text-secondary">
          {event.outcome}
        </span>
      ),
    },
    {
      id: 'model',
      header: localizeKey(localize, 'com_ui_admin_telemetry_column_model'),
      cell: (event) => (
        <span className="font-mono text-xs text-text-secondary">{event.model ?? '—'}</span>
      ),
      hideOnMobile: true,
    },
    {
      id: 'latencyMs',
      header: localizeKey(localize, 'com_ui_admin_telemetry_column_latency'),
      cell: (event) => (
        <span className="text-xs tabular-nums text-text-secondary">
          {event.latencyMs != null ? event.latencyMs : '—'}
        </span>
      ),
      hideOnMobile: true,
    },
    {
      id: 'actions',
      header: localizeKey(localize, 'com_ui_enterprise_actions'),
      cell: (event) => (
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={revealingId === event.id}
          onClick={() => void handleReveal(event)}
        >
          {revealingId === event.id ? (
            <Spinner className="size-3.5" aria-hidden="true" />
          ) : (
            <Eye className="size-3.5" aria-hidden="true" />
          )}
          {localizeKey(localize, 'com_ui_admin_telemetry_reveal')}
        </Button>
      ),
    },
  ];

  if (!isAdmin) {
    return null;
  }

  return (
    <AdminLayout
      title={localizeKey(localize, 'com_ui_admin_telemetry_title')}
      description={localizeKey(localize, 'com_ui_admin_telemetry_description')}
      icon={Activity}
      isLoading={isLoading && events.length === 0}
      loadingLabel={localizeKey(localize, 'com_ui_admin_telemetry_title')}
      error={error === LOAD_ERROR_KEY ? localizeKey(localize, error) : error}
      onRetry={() => void load(offset, appliedFilters)}
      isEmpty={!isLoading && error == null && events.length === 0}
      empty={
        <AdminEmptyState
          icon={Activity}
          description={localizeKey(localize, 'com_ui_admin_telemetry_empty')}
        />
      }
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => void handleRunRetention()}
            disabled={retentionBusy}
          >
            <Trash2 className="size-3.5" aria-hidden="true" />
            {localizeKey(localize, 'com_ui_admin_telemetry_retention_run')}
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => void load(offset, appliedFilters)}
            disabled={isLoading}
          >
            <RefreshCw className="size-3.5" aria-hidden="true" />
            {localizeKey(localize, 'com_ui_enterprise_refresh')}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        <AdminToolbar ariaLabel={localizeKey(localize, 'com_ui_admin_telemetry_title')}>
          <div className="grid w-full gap-2 sm:grid-cols-[1fr_1fr_1fr_auto_auto] sm:items-end">
            <div>
              <Label htmlFor="admin-telemetry-user">
                {localizeKey(localize, 'com_ui_admin_telemetry_user_id')}
              </Label>
              <Input
                id="admin-telemetry-user"
                value={userId}
                onChange={(event) => setUserId(event.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="admin-telemetry-module">
                {localizeKey(localize, 'com_ui_admin_telemetry_module')}
              </Label>
              <Input
                id="admin-telemetry-module"
                value={moduleName}
                onChange={(event) => setModuleName(event.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="admin-telemetry-outcome">
                {localizeKey(localize, 'com_ui_admin_telemetry_outcome')}
              </Label>
              <Input
                id="admin-telemetry-outcome"
                value={outcome}
                onChange={(event) => setOutcome(event.target.value)}
              />
            </div>
            <Button type="button" size="sm" onClick={applyFilters}>
              {localizeKey(localize, 'com_ui_enterprise_audit_apply')}
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={clearFilters}>
              {localizeKey(localize, 'com_ui_enterprise_audit_clear')}
            </Button>
          </div>
        </AdminToolbar>

        {revealError != null && (
          <Alert variant="error" role="alert">
            {revealError}
          </Alert>
        )}
        {revealed != null && (
          <section
            data-testid="admin-telemetry-revealed"
            aria-label={localizeKey(localize, 'com_ui_admin_telemetry_content')}
            className="flex flex-col gap-2 rounded-xl border border-border-light bg-surface-secondary p-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-text-primary">
                {localizeKey(localize, 'com_ui_admin_telemetry_content')}
              </h3>
              <Button type="button" size="sm" variant="outline" onClick={() => setRevealed(null)}>
                {localizeKey(localize, 'com_ui_admin_users_close')}
              </Button>
            </div>
            <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-surface-primary p-2 font-mono text-xs text-text-primary">
              {JSON.stringify(revealed.content, null, 2)}
            </pre>
          </section>
        )}

        <AdminDataTable
          rows={events}
          columns={columns}
          getRowId={(event) => event.id}
          ariaLabel={localizeKey(localize, 'com_ui_admin_telemetry_title')}
          isLoading={isLoading}
          error={error === LOAD_ERROR_KEY ? localizeKey(localize, error) : error}
          onRetry={() => void load(offset, appliedFilters)}
          empty={
            <AdminEmptyState
              icon={Activity}
              description={localizeKey(localize, 'com_ui_admin_telemetry_empty')}
            />
          }
        />
        {(offset > 0 || hasMore) && (
          <div className="flex items-center justify-between gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={isLoading || offset === 0}
              onClick={() => void load(Math.max(0, offset - PAGE_SIZE), appliedFilters)}
            >
              {localizeKey(localize, 'com_ui_prev')}
            </Button>
            <span className="text-xs text-text-secondary">{offset + events.length}</span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={isLoading || !hasMore}
              onClick={() => void load(offset + PAGE_SIZE, appliedFilters)}
            >
              {localizeKey(localize, 'com_ui_next')}
            </Button>
          </div>
        )}
      </div>
    </AdminLayout>
  );
}
