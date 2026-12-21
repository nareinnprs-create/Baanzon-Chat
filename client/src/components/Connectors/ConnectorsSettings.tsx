import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowUpRight, Plug } from 'lucide-react';
import { Alert, Button, Chip, Spinner, useToastContext } from '@librechat/client';
import type { ConnectorCatalogEntry, ConnectorProviderId } from './types';
import { disconnectConnector, listConnectors, startConnectorOAuth } from './api';
import { useConnectorLocalize } from './labels';
import { NotificationSeverity } from '~/common';
import { ConnectorIcon } from './icons';
import { cn } from '~/utils';

function statusTone(
  status: ConnectorCatalogEntry['status'],
): 'success' | 'info' | 'error' | 'neutral' {
  if (status === 'connected') {
    return 'success';
  }
  if (status === 'mock') {
    return 'info';
  }
  if (status === 'error') {
    return 'error';
  }
  return 'neutral';
}

function statusLabel(
  t: ReturnType<typeof useConnectorLocalize>,
  status: ConnectorCatalogEntry['status'],
): string {
  switch (status) {
    case 'connected':
      return t('com_ui_connectors_status_connected');
    case 'mock':
      return t('com_ui_connectors_status_mock');
    case 'error':
      return t('com_ui_connectors_status_error');
    default:
      return t('com_ui_connectors_status_disconnected');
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

export interface ConnectorsSettingsProps {
  onNavigate?: (url: string) => void;
  className?: string;
}

export default function ConnectorsSettings({ onNavigate, className }: ConnectorsSettingsProps) {
  const t = useConnectorLocalize();
  const navigate = useNavigate();
  const { showToast } = useToastContext();
  const [connectors, setConnectors] = useState<ConnectorCatalogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyProvider, setBusyProvider] = useState<ConnectorProviderId | null>(null);
  const [busyAction, setBusyAction] = useState<'connect' | 'disconnect' | null>(null);
  const tRef = useRef(t);
  tRef.current = t;

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setConnectors(await listConnectors());
    } catch (caught) {
      setError(
        caught instanceof Error && caught.message
          ? caught.message
          : tRef.current('com_ui_connectors_settings_error'),
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const redirect = useCallback(
    (url: string) => {
      if (onNavigate) {
        onNavigate(url);
        return;
      }
      window.location.assign(url);
    },
    [onNavigate],
  );

  const handleConnect = async (entry: ConnectorCatalogEntry) => {
    setBusyProvider(entry.id);
    setBusyAction('connect');
    try {
      const started = await startConnectorOAuth(entry.id, '/connectors');
      redirect(started.authorizationUrl);
    } catch (caught) {
      const message =
        caught instanceof Error && caught.message
          ? caught.message
          : t('com_ui_connectors_connect_failed', { provider: entry.name });
      setError(message);
      showToast({ message, severity: NotificationSeverity.ERROR });
      setBusyProvider(null);
      setBusyAction(null);
    }
  };

  const handleDisconnect = async (entry: ConnectorCatalogEntry) => {
    setBusyProvider(entry.id);
    setBusyAction('disconnect');
    try {
      await disconnectConnector(entry.id);
      await load();
      showToast({
        message: t('com_ui_connectors_disconnected_success', { provider: entry.name }),
        severity: NotificationSeverity.SUCCESS,
      });
    } catch (caught) {
      const message =
        caught instanceof Error && caught.message
          ? caught.message
          : t('com_ui_connectors_disconnect_failed', { provider: entry.name });
      setError(message);
      showToast({ message, severity: NotificationSeverity.ERROR });
    } finally {
      setBusyProvider(null);
      setBusyAction(null);
    }
  };

  return (
    <section
      aria-label={t('com_ui_connectors_settings_title')}
      className={cn('flex flex-col gap-3', className)}
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-text-primary">
            {t('com_ui_connectors_settings_title')}
          </h2>
          <p className="mt-0.5 text-xs text-text-secondary">
            {t('com_ui_connectors_settings_description')}
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={() => navigate('/connectors')}>
          <ArrowUpRight className="size-3.5" aria-hidden="true" />
          {t('com_ui_connectors_settings_manage')}
        </Button>
      </header>

      {error != null ? <Alert variant="error">{error}</Alert> : null}

      {loading ? (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center gap-2 py-4 text-xs text-text-secondary"
        >
          <Spinner className="size-4" aria-hidden="true" />
          {t('com_ui_connectors_loading')}
        </div>
      ) : null}

      {!loading && connectors.length === 0 ? (
        <p className="text-xs text-text-secondary">{t('com_ui_connectors_settings_empty')}</p>
      ) : null}

      {!loading && connectors.length > 0 ? (
        <ul className="flex list-none flex-col divide-y divide-border-light rounded-xl border border-border-light bg-surface-secondary">
          {connectors.map((entry) => {
            const isConnected = entry.status === 'connected' || entry.status === 'mock';
            const isBusy = busyProvider === entry.id;
            const canConnect = entry.mode !== 'unavailable';
            return (
              <li key={entry.id} className="flex flex-wrap items-center gap-3 p-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface-tertiary text-text-secondary">
                  <ConnectorIcon provider={entry.id} className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-sm font-medium text-text-primary">
                      {entry.name}
                    </span>
                    <Chip tone={statusTone(entry.status)}>{statusLabel(t, entry.status)}</Chip>
                  </div>
                  <p className="mt-0.5 truncate text-xs text-text-secondary">
                    {entry.connection?.accountLabel ?? entry.description}
                  </p>
                </div>
                <div className="flex items-center gap-2">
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
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}
