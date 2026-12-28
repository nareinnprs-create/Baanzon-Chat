import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useAtom } from 'jotai';
import { useSearchParams } from 'react-router-dom';
import { CheckCircle2, Database, Plug, RefreshCw, ShieldCheck, Wrench, X } from 'lucide-react';
import { Alert, Button, Chip, EmptyState, FilterInput, useToastContext } from '@librechat/client';
import type { ConnectorCatalogEntry, ConnectorProviderId, ConnectorSyncJob } from './types';
import type { ConnectorI18nKey } from './labels';
import {
  connectorActiveTabAtom,
  connectorSearchAtom,
  connectorSelectedOperationAtom,
  connectorSelectedProviderAtom,
} from './state';
import {
  disconnectConnector,
  listConnectorSyncJobs,
  listConnectors,
  startConnectorOAuth,
  startConnectorSync,
} from './api';
import { WorkspaceShell } from '~/components/Workspace';
import { useConnectorLocalize } from './labels';
import { NotificationSeverity } from '~/common';
import ConnectorBrowser from './Browser';
import { ConnectorIcon } from './icons';
import { cn } from '~/utils';

type Notice = { tone: 'success' | 'error'; text: string };

const CATEGORY_LABEL_KEYS: Record<ConnectorCatalogEntry['category'], ConnectorI18nKey> = {
  storage: 'com_ui_connectors_category_storage',
  email: 'com_ui_connectors_category_email',
  calendar: 'com_ui_connectors_category_calendar',
  messaging: 'com_ui_connectors_category_messaging',
  docs: 'com_ui_connectors_category_docs',
  code: 'com_ui_connectors_category_code',
  tasks: 'com_ui_connectors_category_tasks',
  crm: 'com_ui_connectors_category_crm',
  support: 'com_ui_connectors_category_support',
  payments: 'com_ui_connectors_category_payments',
  commerce: 'com_ui_connectors_category_commerce',
  design: 'com_ui_connectors_category_design',
  analytics: 'com_ui_connectors_category_analytics',
  marketing: 'com_ui_connectors_category_marketing',
  finance: 'com_ui_connectors_category_finance',
  video: 'com_ui_connectors_category_video',
  project: 'com_ui_connectors_category_project',
  social: 'com_ui_connectors_category_social',
};

function latestJobsByProvider(jobs: ConnectorSyncJob[]): Record<string, ConnectorSyncJob> {
  const result: Record<string, ConnectorSyncJob> = {};
  for (const job of jobs) {
    if (job && typeof job.provider === 'string' && !result[job.provider]) {
      result[job.provider] = job;
    }
  }
  return result;
}

function statusTone(
  status: ConnectorCatalogEntry['status'],
): 'success' | 'info' | 'error' | 'neutral' {
  switch (status) {
    case 'connected':
      return 'success';
    case 'mock':
      return 'info';
    case 'error':
      return 'error';
    default:
      return 'neutral';
  }
}

function statusLabelKey(status: ConnectorCatalogEntry['status']): ConnectorI18nKey {
  switch (status) {
    case 'connected':
      return 'com_ui_connectors_status_connected';
    case 'mock':
      return 'com_ui_connectors_status_mock';
    case 'error':
      return 'com_ui_connectors_status_error';
    default:
      return 'com_ui_connectors_status_disconnected';
  }
}

function connectButtonLabel(
  t: ReturnType<typeof useConnectorLocalize>,
  status: ConnectorCatalogEntry['status'],
  isBusy: boolean,
  busyAction: 'connect' | 'disconnect' | null,
): string {
  if (isBusy && busyAction === 'connect') {
    return t('com_ui_connectors_connecting');
  }
  if (status === 'error') {
    return t('com_ui_connectors_reconnect');
  }
  return t('com_ui_connectors_connect');
}

function formatDate(value: string | null | undefined, fallback: string): string {
  if (!value) {
    return fallback;
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return fallback;
  }
  return date.toLocaleString();
}

export interface ConnectorsViewProps {
  /** Test seam; defaults to a same-window navigation to the provider's OAuth URL. */
  onNavigate?: (url: string) => void;
}

export default function ConnectorsView({ onNavigate }: ConnectorsViewProps) {
  const t = useConnectorLocalize();
  const { showToast } = useToastContext();
  const searchInputId = useId();
  const [searchParams, setSearchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useAtom(connectorActiveTabAtom);
  const [search, setSearch] = useAtom(connectorSearchAtom);
  const [selectedProvider, setSelectedProvider] = useAtom(connectorSelectedProviderAtom);
  const [, setSelectedOperation] = useAtom(connectorSelectedOperationAtom);

  const [connectors, setConnectors] = useState<ConnectorCatalogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busyProvider, setBusyProvider] = useState<ConnectorProviderId | null>(null);
  const [busyAction, setBusyAction] = useState<'connect' | 'disconnect' | null>(null);
  const [syncJobs, setSyncJobs] = useState<Record<string, ConnectorSyncJob>>({});
  const [busySync, setBusySync] = useState<ConnectorProviderId | null>(null);
  const callbackHandledRef = useRef(false);
  const tRef = useRef(t);
  tRef.current = t;

  const navigateTo = useCallback(
    (url: string) => {
      if (onNavigate) {
        onNavigate(url);
        return;
      }
      window.location.assign(url);
    },
    [onNavigate],
  );

  const load = useCallback(async (silent = false) => {
    if (silent) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setLoadError(null);
    try {
      const data = await listConnectors();
      setConnectors(data);
      try {
        const jobs = await listConnectorSyncJobs();
        if (Array.isArray(jobs)) {
          setSyncJobs((previous) => ({ ...previous, ...latestJobsByProvider(jobs) }));
        }
      } catch {
        // Sync history is supplementary; the catalog still renders without it.
      }
    } catch (caught) {
      setLoadError(
        caught instanceof Error && caught.message
          ? caught.message
          : tRef.current('com_ui_connectors_load_failed'),
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (loading || callbackHandledRef.current) {
      return;
    }
    const connected = searchParams.get('connected');
    const errorCode = searchParams.get('error');
    if (!connected && !errorCode) {
      return;
    }
    callbackHandledRef.current = true;
    if (connected) {
      const entry = connectors.find((candidate) => candidate.id === connected);
      setNotice({
        tone: 'success',
        text: t('com_ui_connectors_callback_connected', {
          provider: entry?.name ?? connected,
        }),
      });
      if (entry) {
        setSelectedProvider(entry.id);
      }
    } else if (errorCode) {
      setNotice({
        tone: 'error',
        text: t('com_ui_connectors_callback_error', { code: errorCode }),
      });
    }
    const next = new URLSearchParams(searchParams);
    next.delete('connected');
    next.delete('error');
    next.delete('provider');
    setSearchParams(next, { replace: true });
  }, [connectors, loading, searchParams, setSearchParams, setSelectedProvider, t]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) {
      return connectors;
    }
    return connectors.filter((entry) => {
      const categoryLabel = t(CATEGORY_LABEL_KEYS[entry.category]);
      return (
        entry.name.toLowerCase().includes(needle) ||
        entry.description.toLowerCase().includes(needle) ||
        entry.id.toLowerCase().includes(needle) ||
        categoryLabel.toLowerCase().includes(needle)
      );
    });
  }, [connectors, search, t]);

  const handleConnect = useCallback(
    async (entry: ConnectorCatalogEntry) => {
      setBusyProvider(entry.id);
      setBusyAction('connect');
      setNotice(null);
      try {
        const started = await startConnectorOAuth(entry.id, '/connectors');
        navigateTo(started.authorizationUrl);
      } catch (caught) {
        const message =
          caught instanceof Error && caught.message
            ? caught.message
            : t('com_ui_connectors_connect_failed', { provider: entry.name });
        setNotice({ tone: 'error', text: message });
        showToast({ message, severity: NotificationSeverity.ERROR });
        setBusyProvider(null);
        setBusyAction(null);
      }
    },
    [navigateTo, showToast, t],
  );

  const handleDisconnect = useCallback(
    async (entry: ConnectorCatalogEntry) => {
      setBusyProvider(entry.id);
      setBusyAction('disconnect');
      setNotice(null);
      try {
        await disconnectConnector(entry.id);
        await load(true);
        showToast({
          message: t('com_ui_connectors_disconnected_success', { provider: entry.name }),
          severity: NotificationSeverity.SUCCESS,
        });
        if (selectedProvider === entry.id) {
          setSelectedProvider(null);
          setSelectedOperation('');
        }
      } catch (caught) {
        const message =
          caught instanceof Error && caught.message
            ? caught.message
            : t('com_ui_connectors_disconnect_failed', { provider: entry.name });
        setNotice({ tone: 'error', text: message });
        showToast({ message, severity: NotificationSeverity.ERROR });
      } finally {
        setBusyProvider(null);
        setBusyAction(null);
      }
    },
    [load, selectedProvider, setSelectedOperation, setSelectedProvider, showToast, t],
  );

  const handleBrowse = useCallback(
    (entry: ConnectorCatalogEntry) => {
      setSelectedProvider(entry.id);
      setSelectedOperation(entry.tools[0]?.operation ?? '');
      setActiveTab('browse');
    },
    [setActiveTab, setSelectedOperation, setSelectedProvider],
  );

  const handleSync = useCallback(
    async (entry: ConnectorCatalogEntry) => {
      setBusySync(entry.id);
      setNotice(null);
      try {
        const job = await startConnectorSync(entry.id, entry.tools[0]?.operation);
        setSyncJobs((previous) => ({ ...previous, [entry.id]: job }));
        await load(true);
        showToast({
          message: t('com_ui_connectors_sync_completed', { provider: entry.name }),
          severity: NotificationSeverity.SUCCESS,
        });
      } catch (caught) {
        const message =
          caught instanceof Error && caught.message
            ? caught.message
            : t('com_ui_connectors_sync_failed', { provider: entry.name });
        setNotice({ tone: 'error', text: message });
        showToast({ message, severity: NotificationSeverity.ERROR });
        try {
          const jobs = await listConnectorSyncJobs(entry.id);
          if (Array.isArray(jobs) && jobs[0]) {
            setSyncJobs((previous) => ({ ...previous, [entry.id]: jobs[0] }));
          }
        } catch {
          // Keep the original sync error visible even if history refresh fails.
        }
      } finally {
        setBusySync(null);
      }
    },
    [load, showToast, t],
  );

  const tabs = useMemo(
    () => [
      {
        id: 'catalog',
        label: t('com_ui_connectors_tab_catalog'),
        icon: <Plug className="size-3.5" aria-hidden="true" />,
      },
      {
        id: 'browse',
        label: t('com_ui_connectors_tab_browse'),
        icon: <Database className="size-3.5" aria-hidden="true" />,
      },
    ],
    [t],
  );

  const actions = (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={() => void load(true)}
      disabled={loading || refreshing}
    >
      <RefreshCw className={cn('size-3.5', refreshing && 'animate-spin')} aria-hidden="true" />
      {t('com_ui_connectors_refresh')}
    </Button>
  );

  return (
    <WorkspaceShell
      title={t('com_ui_connectors_title')}
      description={t('com_ui_connectors_description')}
      icon={<Plug className="size-4" aria-hidden="true" />}
      actions={actions}
      tabs={tabs}
      activeTab={activeTab}
      onTabChange={(id) => setActiveTab(id === 'browse' ? 'browse' : 'catalog')}
      loading={loading}
      loadingLabel={t('com_ui_connectors_loading')}
      error={loadError}
      onRetry={() => void load()}
      contentClassName="p-4 sm:p-6"
    >
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-4">
        {notice != null ? (
          <Alert variant={notice.tone} role={notice.tone === 'error' ? 'alert' : 'status'}>
            <div className="flex items-start justify-between gap-3">
              <span>{notice.text}</span>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={t('com_ui_connectors_dismiss')}
                onClick={() => setNotice(null)}
              >
                <X className="size-3.5" aria-hidden="true" />
              </Button>
            </div>
          </Alert>
        ) : null}

        {activeTab === 'catalog' ? (
          <div className="flex flex-col gap-4">
            <div className="max-w-sm">
              <FilterInput
                inputId={searchInputId}
                label={t('com_ui_connectors_search_label')}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>

            {filtered.length === 0 ? (
              <EmptyState
                icon={Plug}
                title={t('com_ui_connectors_empty_title')}
                description={t('com_ui_connectors_empty_description')}
              />
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {filtered.map((entry) => {
                  const isConnected = entry.status === 'connected' || entry.status === 'mock';
                  const isBusy = busyProvider === entry.id;
                  const canConnect = entry.mode !== 'unavailable';
                  return (
                    <article
                      key={entry.id}
                      aria-label={entry.name}
                      className="flex min-h-[18rem] flex-col gap-3 rounded-xl border border-border-light bg-surface-secondary p-4"
                    >
                      <header className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 items-start gap-3">
                          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-surface-tertiary text-text-secondary">
                            <ConnectorIcon provider={entry.id} className="size-5" />
                          </span>
                          <div className="min-w-0">
                            <h2 className="truncate text-sm font-semibold text-text-primary">
                              {entry.name}
                            </h2>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5">
                              <Chip>{t(CATEGORY_LABEL_KEYS[entry.category])}</Chip>
                              <Chip tone={statusTone(entry.status)}>
                                {t(statusLabelKey(entry.status))}
                              </Chip>
                              {entry.mode === 'mock' && entry.status !== 'mock' ? (
                                <Chip tone="info">{t('com_ui_connectors_status_mock')}</Chip>
                              ) : null}
                            </div>
                          </div>
                        </div>
                      </header>

                      <p className="text-xs leading-5 text-text-secondary">{entry.description}</p>

                      {entry.mode === 'unavailable' ? (
                        <p className="text-xs text-text-secondary">
                          {t('com_ui_connectors_mode_unavailable_notice')}
                        </p>
                      ) : null}
                      {entry.mode === 'mock' ? (
                        <p className="text-xs text-text-secondary">
                          {t('com_ui_connectors_mode_mock_notice')}
                        </p>
                      ) : null}

                      {entry.connection != null ? (
                        <dl className="grid grid-cols-[auto,1fr] gap-x-2 gap-y-1 text-xs">
                          {entry.connection.accountLabel || entry.connection.accountEmail ? (
                            <>
                              <dt className="text-text-secondary">
                                {t('com_ui_connectors_account')}
                              </dt>
                              <dd className="truncate text-text-primary">
                                {entry.connection.accountLabel ?? entry.connection.accountEmail}
                                {entry.connection.accountLabel && entry.connection.accountEmail
                                  ? ` · ${entry.connection.accountEmail}`
                                  : ''}
                              </dd>
                            </>
                          ) : null}
                          <dt className="text-text-secondary">
                            {t('com_ui_connectors_last_used')}
                          </dt>
                          <dd className="text-text-primary">
                            {formatDate(entry.connection.lastUsedAt, t('com_ui_connectors_never'))}
                          </dd>
                        </dl>
                      ) : null}

                      {entry.connection?.lastError ? (
                        <p className="text-xs text-status-error">{entry.connection.lastError}</p>
                      ) : null}

                      {syncJobs[entry.id] ? (
                        <dl className="grid grid-cols-[auto,1fr] gap-x-2 gap-y-1 text-xs">
                          <dt className="text-text-secondary">
                            {t('com_ui_connectors_sync_last')}
                          </dt>
                          <dd
                            className={
                              syncJobs[entry.id].status === 'failed'
                                ? 'text-status-error'
                                : 'text-text-primary'
                            }
                          >
                            {t(
                              syncJobs[entry.id].status === 'completed'
                                ? 'com_ui_connectors_sync_status_completed'
                                : 'com_ui_connectors_sync_status_failed',
                            )}
                            {' · '}
                            {formatDate(
                              syncJobs[entry.id].finishedAt,
                              t('com_ui_connectors_sync_never'),
                            )}
                            {syncJobs[entry.id].resultCount != null
                              ? ` · ${t('com_ui_connectors_sync_items', {
                                  count: syncJobs[entry.id].resultCount ?? undefined,
                                })}`
                              : ''}
                          </dd>
                        </dl>
                      ) : null}

                      <div>
                        <p className="flex items-center gap-1.5 text-xs font-semibold text-text-primary">
                          <ShieldCheck
                            className="size-3.5 text-text-secondary"
                            aria-hidden="true"
                          />
                          {t('com_ui_connectors_permissions')}
                        </p>
                        <ul className="mt-1 flex list-none flex-col gap-1 text-xs text-text-secondary">
                          {entry.permissions.map((permission) => (
                            <li key={permission} className="flex items-start gap-1.5">
                              <CheckCircle2
                                className="mt-0.5 size-3 shrink-0 text-text-secondary"
                                aria-hidden="true"
                              />
                              <span>{permission}</span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      <div>
                        <p className="flex items-center gap-1.5 text-xs font-semibold text-text-primary">
                          <Wrench className="size-3.5 text-text-secondary" aria-hidden="true" />
                          {t('com_ui_connectors_available_tools')}
                        </p>
                        <ul className="mt-1 flex list-none flex-col gap-1 text-xs text-text-secondary">
                          {entry.tools.map((tool) => (
                            <li key={tool.name} className="flex items-start gap-1.5">
                              <code className="shrink-0 rounded bg-surface-tertiary px-1 py-0.5 text-[11px] text-text-primary">
                                {tool.operation}
                              </code>
                              <span>{tool.description}</span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      <div className="mt-auto flex flex-wrap items-center gap-2 pt-2">
                        {isConnected ? (
                          <>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => handleBrowse(entry)}
                              disabled={isBusy}
                            >
                              <Database className="size-3.5" aria-hidden="true" />
                              {t('com_ui_connectors_open_browse')}
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => void handleSync(entry)}
                              disabled={isBusy || busySync === entry.id}
                            >
                              <RefreshCw
                                className={cn('size-3.5', busySync === entry.id && 'animate-spin')}
                                aria-hidden="true"
                              />
                              {busySync === entry.id
                                ? t('com_ui_connectors_syncing')
                                : t('com_ui_connectors_sync_now')}
                            </Button>
                          </>
                        ) : null}
                        {!isConnected && canConnect ? (
                          <Button
                            type="button"
                            variant="default"
                            size="sm"
                            onClick={() => void handleConnect(entry)}
                            disabled={isBusy}
                          >
                            <Plug className="size-3.5" aria-hidden="true" />
                            {connectButtonLabel(t, entry.status, isBusy, busyAction)}
                          </Button>
                        ) : null}
                        {entry.status !== 'disconnected' ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => void handleDisconnect(entry)}
                            disabled={isBusy}
                          >
                            {isBusy && busyAction === 'disconnect'
                              ? t('com_ui_connectors_disconnecting')
                              : t('com_ui_connectors_disconnect')}
                          </Button>
                        ) : null}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          <ConnectorBrowser connectors={connectors} onGoToCatalog={() => setActiveTab('catalog')} />
        )}
      </div>
    </WorkspaceShell>
  );
}
