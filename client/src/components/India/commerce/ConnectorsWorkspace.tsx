import { useState } from 'react';
import { Plug } from 'lucide-react';
import { Button } from '@librechat/client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Connector } from '~/components/India/shared/types';
import {
  EmptyMessage,
  ErrorAlert,
  LoadingState,
  ResultBlock,
  SectionCard,
  StatusBadge,
  ValueList,
} from '~/components/India/shared/ui';
import { localizeOrFallback } from '~/components/India/shared/localize';
import { errorMessage, indiaApi } from '~/components/India/shared/api';
import { WorkspaceShell } from '~/components/Workspace';
import { useLocalize } from '~/hooks';

type ConnectorAction = 'connect' | 'disconnect' | 'execute';

interface ConnectorOperationOption {
  id: string;
  name: string;
}

function connectorOperations(connector: Connector): ConnectorOperationOption[] {
  const raw = (connector as { operations?: unknown }).operations;
  if (!Array.isArray(raw)) {
    return [];
  }
  const result: ConnectorOperationOption[] = [];
  for (const entry of raw) {
    if (typeof entry === 'string' && entry.trim()) {
      result.push({ id: entry.trim(), name: entry.trim() });
    } else if (entry != null && typeof entry === 'object') {
      const record = entry as Record<string, unknown>;
      if (typeof record.id === 'string' && record.id.trim()) {
        result.push({
          id: record.id.trim(),
          name: typeof record.name === 'string' && record.name.trim() ? record.name : record.id,
        });
      }
    }
  }
  return result;
}

function extractConnectors(data: unknown): Connector[] {
  if (Array.isArray(data)) {
    return data as Connector[];
  }
  if (data != null && typeof data === 'object') {
    const record = data as Record<string, unknown>;
    if (Array.isArray(record.providers)) {
      return record.providers as Connector[];
    }
    if (Array.isArray(record.connectors)) {
      return record.connectors as Connector[];
    }
  }
  return [];
}

function providerKey(connector: Connector): string {
  return String(connector.provider ?? connector.id ?? connector.key ?? connector.name ?? '');
}

function providerName(connector: Connector): string {
  const name = connector.name ?? connector.label ?? providerKey(connector);
  return typeof name === 'string' ? name : providerKey(connector);
}

export default function ConnectorsWorkspace() {
  const localize = useLocalize();
  const l = (key: string, fallback: string) => localizeOrFallback(localize, key, fallback);
  const queryClient = useQueryClient();
  const [actionResult, setActionResult] = useState<{
    provider: string;
    action: ConnectorAction;
    data: unknown;
  } | null>(null);
  const [statusResults, setStatusResults] = useState<Record<string, unknown>>({});
  const [actionError, setActionError] = useState<string | null>(null);
  const [statusBusy, setStatusBusy] = useState<string | null>(null);
  const [selectedOperations, setSelectedOperations] = useState<Record<string, string>>({});

  const connectorsQuery = useQuery(['india', 'connectors'], () => indiaApi.getConnectors(), {
    staleTime: 30_000,
  });

  const connectors = extractConnectors(connectorsQuery.data);

  const actionMutation = useMutation(
    (payload: {
      provider: string;
      action: ConnectorAction;
      operation?: string;
      params?: Record<string, unknown>;
    }) => {
      if (payload.action === 'connect') {
        return indiaApi.connectConnector(payload.provider);
      }
      if (payload.action === 'disconnect') {
        return indiaApi.disconnectConnector(payload.provider);
      }
      return indiaApi.executeConnector(payload.provider, {
        ...(payload.operation ? { operation: payload.operation } : {}),
        params: payload.params ?? {},
      });
    },
    {
      onSuccess: (data, variables) => {
        setActionResult({ provider: variables.provider, action: variables.action, data });
        setActionError(null);
        void queryClient.invalidateQueries(['india', 'connectors']);
      },
      onError: (error, variables) => {
        setActionResult(null);
        setActionError(
          errorMessage(
            error,
            l(
              'com_ui_india_connectors_action_error',
              `Could not ${variables.action} ${variables.provider}.`,
            ),
          ),
        );
      },
    },
  );

  const handleStatus = async (provider: string) => {
    setStatusBusy(provider);
    try {
      const raw = (await indiaApi.getConnectorStatus(provider)) as unknown as {
        connector?: unknown;
      };
      const result = raw?.connector ?? raw;
      setStatusResults((prev) => ({ ...prev, [provider]: result }));
      setActionError(null);
    } catch (error) {
      setActionError(
        errorMessage(
          error,
          l('com_ui_india_connectors_status_error', `Could not load status for ${provider}.`),
        ),
      );
    } finally {
      setStatusBusy(null);
    }
  };

  return (
    <WorkspaceShell
      title={l('com_ui_india_connectors_title', 'India connectors')}
      description={l(
        'com_ui_india_connectors_description',
        'Connect Indian services such as DigiLocker, Tally and GST, check their mode and run a test operation.',
      )}
      icon={<Plug className="size-4" aria-hidden="true" />}
      contentClassName="p-4 sm:p-6"
    >
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-4">
        <SectionCard
          title={l('com_ui_india_connectors_providers_title', 'Providers')}
          actions={
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void connectorsQuery.refetch()}
            >
              {l('com_ui_india_connectors_refresh', 'Refresh')}
            </Button>
          }
        >
          {connectorsQuery.isLoading ? (
            <LoadingState label={l('com_ui_india_connectors_loading', 'Loading connectors...')} />
          ) : connectorsQuery.isError ? (
            <ErrorAlert
              message={errorMessage(
                connectorsQuery.error,
                l('com_ui_india_connectors_error', 'Could not load connectors.'),
              )}
              onRetry={() => void connectorsQuery.refetch()}
              retryLabel={l('com_ui_india_retry', 'Retry')}
            />
          ) : connectors.length === 0 ? (
            <EmptyMessage>
              {l('com_ui_india_connectors_empty', 'No India connectors available.')}
            </EmptyMessage>
          ) : (
            <ul className="grid gap-3 md:grid-cols-2">
              {connectors.map((connector) => {
                const key = providerKey(connector);
                const name = providerName(connector);
                const configured =
                  typeof connector.configured === 'boolean' ? connector.configured : undefined;
                const mode = connector.mode != null ? String(connector.mode) : undefined;
                const status = statusResults[key];
                const busy = actionMutation.isLoading || statusBusy === key;
                const operations = connectorOperations(connector);
                const selectedOperation = selectedOperations[key] ?? operations[0]?.id ?? '';
                return (
                  <li
                    key={key}
                    aria-label={name}
                    className="flex flex-col gap-2 rounded-lg border border-border-light bg-surface-secondary p-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold text-text-primary">{name}</h3>
                        {connector.description != null && connector.description !== '' && (
                          <p className="text-xs text-text-secondary">{connector.description}</p>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <StatusBadge
                          tone={
                            configured === true
                              ? 'success'
                              : configured === false
                                ? 'warning'
                                : 'neutral'
                          }
                        >
                          {configured === true
                            ? l('com_ui_india_connectors_configured', 'Configured')
                            : configured === false
                              ? l('com_ui_india_connectors_not_configured', 'Not configured')
                              : l('com_ui_india_connectors_unknown', 'Status unknown')}
                        </StatusBadge>
                        <StatusBadge tone="info">
                          {l('com_ui_india_connectors_mode', 'Mode')}: {mode ?? '—'}
                        </StatusBadge>
                        {typeof connector.connected === 'boolean' && (
                          <StatusBadge tone={connector.connected ? 'success' : 'neutral'}>
                            {connector.connected
                              ? l('com_ui_india_connectors_connected', 'Connected')
                              : l('com_ui_india_connectors_not_connected', 'Not connected')}
                          </StatusBadge>
                        )}
                      </div>
                    </div>
                    {operations.length > 0 && (
                      <label className="flex flex-col gap-1 text-xs text-text-secondary">
                        <span>{l('com_ui_india_connectors_operation', 'Operation')}</span>
                        <select
                          aria-label={`${l('com_ui_india_connectors_operation', 'Operation')} ${name}`}
                          className="rounded-md border border-border-light bg-surface-primary px-2 py-1 text-xs text-text-primary"
                          value={selectedOperation}
                          disabled={busy}
                          onChange={(event) =>
                            setSelectedOperations((prev) => ({
                              ...prev,
                              [key]: event.target.value,
                            }))
                          }
                        >
                          {operations.map((operation) => (
                            <option key={operation.id} value={operation.id}>
                              {operation.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    <div className="flex flex-wrap gap-1.5">
                      <Button
                        type="button"
                        variant="default"
                        size="sm"
                        aria-label={`${l('com_ui_india_connectors_connect', 'Connect')} ${name}`}
                        disabled={busy || mode === 'unconfigured'}
                        onClick={() => actionMutation.mutate({ provider: key, action: 'connect' })}
                      >
                        {l('com_ui_india_connectors_connect', 'Connect')}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label={`${l('com_ui_india_connectors_disconnect', 'Disconnect')} ${name}`}
                        disabled={busy}
                        onClick={() =>
                          actionMutation.mutate({ provider: key, action: 'disconnect' })
                        }
                      >
                        {l('com_ui_india_connectors_disconnect', 'Disconnect')}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label={`${l('com_ui_india_connectors_execute_operation', 'Execute operation')} ${name}`}
                        disabled={busy || !connector.connected || !selectedOperation}
                        onClick={() =>
                          actionMutation.mutate({
                            provider: key,
                            action: 'execute',
                            operation: selectedOperation,
                            params: {},
                          })
                        }
                      >
                        {l('com_ui_india_connectors_execute_operation', 'Execute operation')}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={`${l('com_ui_india_connectors_check_status', 'Check status')} ${name}`}
                        disabled={busy}
                        onClick={() => void handleStatus(key)}
                      >
                        {l('com_ui_india_connectors_check_status', 'Check status')}
                      </Button>
                    </div>
                    {status != null && (
                      <div className="border-t border-border-light pt-2">
                        <h4 className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-text-secondary">
                          {l('com_ui_india_connectors_latest_status', 'Latest status')}
                        </h4>
                        <ValueList value={status} />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {actionError != null && <ErrorAlert message={actionError} />}
        </SectionCard>

        {actionResult != null && (
          <ResultBlock
            title={`${actionResult.action} · ${actionResult.provider}`}
            value={actionResult.data}
          />
        )}
      </div>
    </WorkspaceShell>
  );
}
