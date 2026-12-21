import { useId, useMemo, useState } from 'react';
import { useAtom } from 'jotai';
import { Database, Play, X } from 'lucide-react';
import { Alert, Button, Chip, EmptyState, Input, Spinner } from '@librechat/client';
import type { ConnectorCatalogEntry, ConnectorTool, ConnectorProviderId } from './types';
import {
  connectorSelectedOperationAtom,
  connectorSelectedProviderAtom,
  connectorToolErrorFamily,
  connectorToolInputsFamily,
  connectorToolKey,
  connectorToolResultFamily,
} from './state';
import { useConnectorLocalize } from './labels';
import { executeConnectorTool } from './api';
import { ConnectorIcon } from './icons';

function formatResultValue(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }
  try {
    return JSON.stringify(value, null, 2) ?? '';
  } catch {
    return String(value);
  }
}

function buildToolParams(
  tool: ConnectorTool,
  values: Record<string, string>,
): Record<string, unknown> {
  const params: Record<string, unknown> = {};
  for (const [name, property] of Object.entries(tool.parameters.properties)) {
    const raw = (values[name] ?? '').trim();
    if (raw === '') {
      continue;
    }
    if (property.type === 'integer' || property.type === 'number') {
      const numeric = Number(raw);
      params[name] = Number.isFinite(numeric) ? numeric : raw;
    } else if (property.type === 'boolean') {
      params[name] = raw === 'true';
    } else {
      params[name] = raw;
    }
  }
  return params;
}

export interface ConnectorBrowserProps {
  connectors: ConnectorCatalogEntry[];
  onGoToCatalog: () => void;
}

export default function ConnectorBrowser({ connectors, onGoToCatalog }: ConnectorBrowserProps) {
  const t = useConnectorLocalize();
  const fieldId = useId();
  const [selectedProviderAtom, setSelectedProviderAtom] = useAtom(connectorSelectedProviderAtom);
  const [selectedOperationAtom, setSelectedOperationAtom] = useAtom(connectorSelectedOperationAtom);
  const [running, setRunning] = useState(false);

  const connected = useMemo(
    () => connectors.filter((entry) => entry.status === 'connected' || entry.status === 'mock'),
    [connectors],
  );

  const selectedProvider: ConnectorProviderId | null = connected.some(
    (entry) => entry.id === selectedProviderAtom,
  )
    ? selectedProviderAtom
    : (connected[0]?.id ?? null);
  const selectedEntry = connected.find((entry) => entry.id === selectedProvider) ?? null;
  const operations = selectedEntry?.tools ?? [];
  const selectedOperation = operations.some((tool) => tool.operation === selectedOperationAtom)
    ? selectedOperationAtom
    : (operations[0]?.operation ?? '');
  const operationTool = operations.find((tool) => tool.operation === selectedOperation) ?? null;

  const toolKey =
    selectedProvider != null && selectedOperation !== ''
      ? connectorToolKey(selectedProvider, selectedOperation)
      : '';

  const [inputs, setInputs] = useAtom(connectorToolInputsFamily(toolKey));
  const [result, setResult] = useAtom(connectorToolResultFamily(toolKey));
  const [error, setError] = useAtom(connectorToolErrorFamily(toolKey));

  if (connected.length === 0) {
    return (
      <div className="flex flex-col gap-4">
        <div>
          <h2 className="text-sm font-semibold text-text-primary">
            {t('com_ui_connectors_browse_title')}
          </h2>
          <p className="mt-0.5 text-xs text-text-secondary">
            {t('com_ui_connectors_browse_description')}
          </p>
        </div>
        <EmptyState
          icon={Database}
          title={t('com_ui_connectors_browse_no_connections_title')}
          description={t('com_ui_connectors_browse_no_connections_description')}
          action={
            <Button type="button" variant="outline" size="sm" onClick={onGoToCatalog}>
              {t('com_ui_connectors_browse_go_catalog')}
            </Button>
          }
        />
      </div>
    );
  }

  const requiredFields = operationTool?.parameters.required ?? [];
  const missingRequired = requiredFields.some((name) => (inputs[name] ?? '').trim() === '');
  const parameters = operationTool ? Object.entries(operationTool.parameters.properties) : [];

  const handleRun = async () => {
    if (!selectedProvider || !operationTool || missingRequired) {
      return;
    }
    setRunning(true);
    setError(null);
    try {
      const response = await executeConnectorTool(
        selectedProvider,
        operationTool.operation,
        buildToolParams(operationTool, inputs),
      );
      setResult(response);
    } catch (caught) {
      setResult(null);
      setError(
        caught instanceof Error && caught.message
          ? caught.message
          : t('com_ui_connectors_browse_failed'),
      );
    } finally {
      setRunning(false);
    }
  };

  const handleClear = () => {
    setInputs({});
    setResult(null);
    setError(null);
  };

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h2 className="text-sm font-semibold text-text-primary">
          {t('com_ui_connectors_browse_title')}
        </h2>
        <p className="mt-0.5 text-xs text-text-secondary">
          {t('com_ui_connectors_browse_description')}
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${fieldId}-provider`} className="text-xs font-medium text-text-primary">
            {t('com_ui_connectors_browse_provider_label')}
          </label>
          <select
            id={`${fieldId}-provider`}
            value={selectedProvider ?? ''}
            onChange={(event) => {
              setSelectedProviderAtom(event.target.value as ConnectorProviderId);
              setSelectedOperationAtom('');
            }}
            className="h-9 w-full rounded-lg border border-border-light bg-surface-primary px-3 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
          >
            {connected.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${fieldId}-operation`} className="text-xs font-medium text-text-primary">
            {t('com_ui_connectors_browse_operation_label')}
          </label>
          <select
            id={`${fieldId}-operation`}
            value={selectedOperation}
            onChange={(event) => setSelectedOperationAtom(event.target.value)}
            className="h-9 w-full rounded-lg border border-border-light bg-surface-primary px-3 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
          >
            {operations.map((tool) => (
              <option key={tool.operation} value={tool.operation}>
                {tool.operation}
              </option>
            ))}
          </select>
        </div>
      </div>

      {selectedEntry != null && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-text-secondary">
          <span className="inline-flex items-center gap-1.5 text-text-primary">
            <ConnectorIcon provider={selectedEntry.id} className="size-4 text-text-secondary" />
            {selectedEntry.name}
          </span>
          {selectedEntry.connection?.accountLabel ? (
            <span>
              {t('com_ui_connectors_account')}: {selectedEntry.connection.accountLabel}
            </span>
          ) : null}
          {selectedEntry.status === 'mock' ? (
            <Chip tone="info">{t('com_ui_connectors_status_mock')}</Chip>
          ) : null}
        </div>
      )}

      {selectedEntry?.status === 'mock' ? (
        <Alert variant="info" role="status">
          {t('com_ui_connectors_browse_demo_note')}
        </Alert>
      ) : null}

      {operationTool != null ? (
        <form
          className="flex flex-col gap-3 rounded-xl border border-border-light bg-surface-secondary p-4"
          onSubmit={(event) => {
            event.preventDefault();
            void handleRun();
          }}
        >
          <p className="text-xs text-text-secondary">{operationTool.description}</p>
          {parameters.length === 0 ? (
            <p className="text-xs text-text-secondary">
              {t('com_ui_connectors_browse_no_parameters')}
            </p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {parameters.map(([name, property]) => {
                const id = `${fieldId}-${name}`;
                const required = requiredFields.includes(name);
                return (
                  <div key={name} className="flex flex-col gap-1.5">
                    <label htmlFor={id} className="text-xs font-medium text-text-primary">
                      {name}
                      {required ? (
                        <span className="ml-1 text-text-secondary">
                          ({t('com_ui_connectors_browse_required')})
                        </span>
                      ) : null}
                    </label>
                    {property.enum && property.enum.length > 0 ? (
                      <select
                        id={id}
                        value={inputs[name] ?? ''}
                        onChange={(event) =>
                          setInputs((previous) => ({ ...previous, [name]: event.target.value }))
                        }
                        className="h-9 w-full rounded-lg border border-border-light bg-surface-primary px-3 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
                      >
                        <option value="">{t('com_ui_connectors_browse_select_option')}</option>
                        {property.enum.map((option) => (
                          <option key={option} value={option}>
                            {option}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <Input
                        id={id}
                        type={
                          property.type === 'integer' || property.type === 'number'
                            ? 'number'
                            : 'text'
                        }
                        value={inputs[name] ?? ''}
                        placeholder={property.description ?? ''}
                        onChange={(event) =>
                          setInputs((previous) => ({ ...previous, [name]: event.target.value }))
                        }
                      />
                    )}
                    {property.description ? (
                      <p className="text-xs text-text-secondary">{property.description}</p>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" variant="default" size="sm" disabled={running || missingRequired}>
              {running ? (
                <Spinner className="size-3.5" aria-hidden="true" />
              ) : (
                <Play className="size-3.5" aria-hidden="true" />
              )}
              {running ? t('com_ui_connectors_browse_running') : t('com_ui_connectors_browse_run')}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleClear}
              disabled={running}
            >
              <X className="size-3.5" aria-hidden="true" />
              {t('com_ui_connectors_browse_clear')}
            </Button>
          </div>
        </form>
      ) : null}

      {error != null ? <Alert variant="error">{error}</Alert> : null}

      {result != null ? (
        <section aria-label={t('com_ui_connectors_browse_result')} className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-text-secondary">
            {t('com_ui_connectors_browse_result')}
          </h3>
          <pre className="max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-xl border border-border-light bg-surface-secondary p-3 text-xs text-text-primary">
            {formatResultValue(result.result) || t('com_ui_connectors_browse_no_result')}
          </pre>
        </section>
      ) : null}
    </div>
  );
}
