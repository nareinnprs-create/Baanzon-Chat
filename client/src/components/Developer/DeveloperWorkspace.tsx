/* eslint-disable no-nested-ternary, i18next/no-literal-string -- API endpoint labels and state branches are literal protocol strings */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Code2, Copy, KeyRound, Plus, RefreshCw, Send, Trash2, Webhook } from 'lucide-react';
import {
  Alert,
  Button,
  EmptyState,
  Input,
  Label,
  Spinner,
  useToastContext,
} from '@librechat/client';
import WorkspaceShell from '~/components/Workspace/WorkspaceShell';
import { developerRequest } from './api';
import { useLocalize } from '~/hooks';

type TabId = 'keys' | 'webhooks' | 'batches' | 'docs';

type ApiKey = {
  id: string;
  name: string;
  keyPrefix: string;
  scopes?: string[];
  revokedAt?: string;
  lastUsedAt?: string;
  expiresAt?: string;
  createdAt?: string;
};

type WebhookRecord = {
  id: string;
  name: string;
  url: string;
  events: string[];
  active: boolean;
  secret?: string;
  created_at?: string;
};

type DeliveryRecord = {
  id: string;
  event: string;
  status: string;
  attempts: number;
  response_status?: number | null;
  error?: string | null;
  created_at?: string;
};

type BatchRecord = {
  id: string;
  status: string;
  endpoint: string;
  request_counts?: { total: number; completed: number; failed: number };
  created_at?: number;
  completed_at?: number | null;
};

const SCOPES = ['chat', 'models', 'files', 'webhooks', 'batches', 'usage'];
const WEBHOOK_EVENTS = [
  'chat.completion.completed',
  'chat.completion.failed',
  'batch.completed',
  'batch.failed',
  'batch.cancelled',
];

function formatDate(value?: string | number | null): string {
  if (value == null || value === '') {
    return '—';
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
}

export default function DeveloperWorkspace() {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const [tab, setTab] = useState<TabId>('keys');
  const [keys, setKeys] = useState<ApiKey[]>([]);
  const [keysLoading, setKeysLoading] = useState(true);
  const [keysError, setKeysError] = useState<string | null>(null);
  const [keyName, setKeyName] = useState('');
  const [keyScopes, setKeyScopes] = useState<string[]>(['chat', 'models']);
  const [createdKey, setCreatedKey] = useState<string | null>(null);
  const [creatingKey, setCreatingKey] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);

  const [webhooks, setWebhooks] = useState<WebhookRecord[]>([]);
  const [webhooksLoading, setWebhooksLoading] = useState(true);
  const [webhooksError, setWebhooksError] = useState<string | null>(null);
  const [hookName, setHookName] = useState('');
  const [hookUrl, setHookUrl] = useState('');
  const [hookEvents, setHookEvents] = useState<string[]>([WEBHOOK_EVENTS[0]]);
  const [createdSecret, setCreatedSecret] = useState<{ id: string; secret?: string } | null>(null);
  const [deliveries, setDeliveries] = useState<Record<string, DeliveryRecord[]>>({});
  const [busyHook, setBusyHook] = useState<string | null>(null);

  const [batches, setBatches] = useState<BatchRecord[]>([]);
  const [batchesLoading, setBatchesLoading] = useState(true);
  const [batchesError, setBatchesError] = useState<string | null>(null);
  const [batchInput, setBatchInput] = useState(
    '{"custom_id":"hello","method":"POST","url":"/v1/chat/completions","body":{"model":"gpt-4o-mini","messages":[{"role":"user","content":"Hello"}]}}',
  );
  const [creatingBatch, setCreatingBatch] = useState(false);
  const [busyBatch, setBusyBatch] = useState<string | null>(null);

  const copy = useCallback(
    async (value: string, id: string) => {
      try {
        await navigator.clipboard.writeText(value);
        setCopied(id);
        setTimeout(() => setCopied((current) => (current === id ? null : current)), 1800);
      } catch {
        showToast({ message: localize('com_ui_developer_copy_failed'), status: 'error' });
      }
    },
    [localize, showToast],
  );

  const loadKeys = useCallback(async () => {
    setKeysLoading(true);
    setKeysError(null);
    try {
      const data = await developerRequest<{ keys: ApiKey[] }>('/api/api-keys');
      setKeys(data.keys ?? []);
    } catch (error) {
      setKeysError((error as Error).message);
    } finally {
      setKeysLoading(false);
    }
  }, []);

  const loadWebhooks = useCallback(async () => {
    setWebhooksLoading(true);
    setWebhooksError(null);
    try {
      const data = await developerRequest<{ data: WebhookRecord[] }>('/api/developer/webhooks');
      setWebhooks(data.data ?? []);
    } catch (error) {
      setWebhooksError((error as Error).message);
    } finally {
      setWebhooksLoading(false);
    }
  }, []);

  const loadBatches = useCallback(async () => {
    setBatchesLoading(true);
    setBatchesError(null);
    try {
      const data = await developerRequest<{ data: BatchRecord[] }>('/api/developer/batches');
      setBatches(data.data ?? []);
    } catch (error) {
      setBatchesError((error as Error).message);
    } finally {
      setBatchesLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadKeys();
    void loadWebhooks();
    void loadBatches();
  }, [loadKeys, loadWebhooks, loadBatches]);

  const createKey = async () => {
    if (!keyName.trim() || keyScopes.length === 0) {
      return;
    }
    setCreatingKey(true);
    try {
      const result = await developerRequest<{ key: string }>('/api/api-keys', {
        method: 'POST',
        body: JSON.stringify({ name: keyName.trim(), scopes: keyScopes }),
      });
      setCreatedKey(result.key);
      setKeyName('');
      await loadKeys();
    } catch (error) {
      showToast({ message: (error as Error).message, status: 'error' });
    } finally {
      setCreatingKey(false);
    }
  };

  const revokeKey = async (id: string) => {
    try {
      await developerRequest(`/api/api-keys/${encodeURIComponent(id)}/revoke`, { method: 'POST' });
      await loadKeys();
    } catch (error) {
      showToast({ message: (error as Error).message, status: 'error' });
    }
  };

  const deleteKey = async (id: string) => {
    try {
      await developerRequest(`/api/api-keys/${encodeURIComponent(id)}`, { method: 'DELETE' });
      await loadKeys();
    } catch (error) {
      showToast({ message: (error as Error).message, status: 'error' });
    }
  };

  const createWebhook = async () => {
    if (!hookName.trim() || !hookUrl.trim() || hookEvents.length === 0) {
      return;
    }
    setBusyHook('create');
    try {
      const created = await developerRequest<WebhookRecord>('/api/developer/webhooks', {
        method: 'POST',
        body: JSON.stringify({
          name: hookName.trim(),
          url: hookUrl.trim(),
          events: hookEvents,
        }),
      });
      setCreatedSecret({ id: created.id, secret: created.secret });
      setHookName('');
      setHookUrl('');
      await loadWebhooks();
    } catch (error) {
      showToast({ message: (error as Error).message, status: 'error' });
    } finally {
      setBusyHook(null);
    }
  };

  const runWebhookAction = async (
    id: string,
    action: 'test' | 'delete' | 'toggle',
    active?: boolean,
  ) => {
    setBusyHook(id);
    try {
      if (action === 'test') {
        await developerRequest(`/api/developer/webhooks/${encodeURIComponent(id)}/test`, {
          method: 'POST',
        });
      } else if (action === 'delete') {
        await developerRequest(`/api/developer/webhooks/${encodeURIComponent(id)}`, {
          method: 'DELETE',
        });
      } else {
        await developerRequest(`/api/developer/webhooks/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify({ active: active }),
        });
      }
      if (action !== 'delete') {
        const data = await developerRequest<{ data: DeliveryRecord[] }>(
          `/api/developer/webhooks/${encodeURIComponent(id)}/deliveries`,
        );
        setDeliveries((current) => ({ ...current, [id]: data.data ?? [] }));
      }
      await loadWebhooks();
    } catch (error) {
      showToast({ message: (error as Error).message, status: 'error' });
    } finally {
      setBusyHook(null);
    }
  };

  const loadDeliveries = async (id: string) => {
    setBusyHook(id);
    try {
      const data = await developerRequest<{ data: DeliveryRecord[] }>(
        `/api/developer/webhooks/${encodeURIComponent(id)}/deliveries`,
      );
      setDeliveries((current) => ({ ...current, [id]: data.data ?? [] }));
    } catch (error) {
      showToast({ message: (error as Error).message, status: 'error' });
    } finally {
      setBusyHook(null);
    }
  };

  const submitBatch = async () => {
    setCreatingBatch(true);
    try {
      const lines = batchInput
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);
      const body = JSON.stringify({ requests: lines.map((line) => JSON.parse(line)) });
      await developerRequest('/api/developer/batches', { method: 'POST', body });
      await loadBatches();
    } catch (error) {
      showToast({ message: (error as Error).message, status: 'error' });
    } finally {
      setCreatingBatch(false);
    }
  };

  const cancelBatch = async (id: string) => {
    setBusyBatch(id);
    try {
      await developerRequest(`/api/developer/batches/${encodeURIComponent(id)}/cancel`, {
        method: 'POST',
      });
      await loadBatches();
    } catch (error) {
      showToast({ message: (error as Error).message, status: 'error' });
    } finally {
      setBusyBatch(null);
    }
  };

  const downloadBatchResults = async (id: string) => {
    setBusyBatch(id);
    try {
      const response = await fetch(`/api/developer/batches/${encodeURIComponent(id)}/results`, {
        credentials: 'include',
      });
      if (!response.ok) {
        throw new Error(`Request failed (${response.status})`);
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `batch-${id}.jsonl`;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      showToast({ message: (error as Error).message, status: 'error' });
    } finally {
      setBusyBatch(null);
    }
  };

  const tabs = useMemo(
    () => [
      { id: 'keys', label: localize('com_ui_developer_tab_keys') },
      { id: 'webhooks', label: localize('com_ui_developer_tab_webhooks') },
      { id: 'batches', label: localize('com_ui_developer_tab_batches') },
      { id: 'docs', label: localize('com_ui_developer_tab_docs') },
    ],
    [localize],
  );

  const curlExample = `curl https://baanzonchat.opraiz.com/api/v1/chat/completions \\
  -H "Authorization: Bearer $BAANZON_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"gpt-4o-mini","messages":[{"role":"user","content":"Hello"}]}'`;

  return (
    <WorkspaceShell
      title={localize('com_ui_developer_title')}
      description={localize('com_ui_developer_description')}
      icon={<Code2 className="size-4" aria-hidden="true" />}
      tabs={tabs}
      activeTab={tab}
      onTabChange={(id) => setTab(id as TabId)}
      contentClassName="p-4 sm:p-6"
    >
      {tab === 'keys' && (
        <div className="mx-auto flex max-w-4xl flex-col gap-5">
          <section className="rounded-xl border border-border-light bg-surface-primary p-4">
            <h2 className="text-sm font-semibold text-text-primary">
              {localize('com_ui_developer_create_key')}
            </h2>
            <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="flex-1">
                <Label htmlFor="developer-key-name">{localize('com_ui_developer_key_name')}</Label>
                <Input
                  id="developer-key-name"
                  value={keyName}
                  onChange={(event) => setKeyName(event.target.value)}
                  placeholder={localize('com_ui_developer_key_name_placeholder')}
                />
              </div>
              <Button
                type="button"
                variant="submit"
                onClick={() => void createKey()}
                disabled={creatingKey || !keyName.trim() || keyScopes.length === 0}
              >
                {creatingKey ? (
                  <Spinner className="size-4" />
                ) : (
                  <Plus className="size-4" aria-hidden="true" />
                )}
                {localize('com_ui_developer_create_key')}
              </Button>
            </div>
            <fieldset className="mt-3">
              <legend className="text-xs font-medium text-text-secondary">
                {localize('com_ui_developer_key_scopes')}
              </legend>
              <div className="mt-2 flex flex-wrap gap-2">
                {SCOPES.map((scope) => {
                  const checked = keyScopes.includes(scope);
                  return (
                    <label
                      key={scope}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-border-light px-3 py-1 text-xs text-text-primary"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setKeyScopes((current) =>
                            checked
                              ? current.filter((item) => item !== scope)
                              : [...current, scope],
                          )
                        }
                        className="size-3.5 accent-accent-primary"
                      />
                      {scope}
                    </label>
                  );
                })}
              </div>
            </fieldset>
            {createdKey != null && (
              <Alert variant="success" className="mt-4">
                <div className="flex flex-col gap-2">
                  <p className="text-sm font-medium">{localize('com_ui_developer_key_created')}</p>
                  <div className="flex items-center gap-2">
                    <code
                      data-testid="developer-created-key"
                      className="min-w-0 flex-1 break-all rounded-lg bg-surface-secondary px-3 py-2 font-mono text-xs text-text-primary"
                    >
                      {createdKey}
                    </code>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void copy(createdKey, 'created-key')}
                    >
                      {copied === 'created-key' ? (
                        <Check className="size-4" aria-hidden="true" />
                      ) : (
                        <Copy className="size-4" aria-hidden="true" />
                      )}
                      {localize('com_ui_developer_copy')}
                    </Button>
                  </div>
                  <p className="text-xs text-text-secondary">
                    {localize('com_ui_developer_key_once')}
                  </p>
                </div>
              </Alert>
            )}
          </section>

          <section className="rounded-xl border border-border-light bg-surface-primary p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-text-primary">
                {localize('com_ui_developer_keys_heading')}
              </h2>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => void loadKeys()}
                aria-label={localize('com_ui_retry')}
              >
                <RefreshCw className="size-4" aria-hidden="true" />
              </Button>
            </div>
            {keysLoading ? (
              <div role="status" className="flex justify-center py-8">
                <Spinner className="size-5" />
              </div>
            ) : keysError != null ? (
              <Alert variant="error" className="mt-3">
                {keysError}
              </Alert>
            ) : keys.length === 0 ? (
              <EmptyState
                icon={KeyRound}
                title={localize('com_ui_developer_keys_empty')}
                description={localize('com_ui_developer_keys_empty_desc')}
              />
            ) : (
              <ul className="mt-3 divide-y divide-border-light">
                {keys.map((key) => (
                  <li
                    key={key.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-3"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-text-primary">
                        {key.name}{' '}
                        <span className="font-mono text-xs text-text-secondary">
                          {key.keyPrefix}…
                        </span>
                      </p>
                      <p className="mt-0.5 text-xs text-text-secondary">
                        {key.revokedAt != null
                          ? localize('com_ui_developer_key_revoked')
                          : localize('com_ui_developer_key_created_at', {
                              0: formatDate(key.createdAt),
                            })}
                        {key.scopes?.length ? ` · ${key.scopes.join(', ')}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {key.revokedAt == null && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => void revokeKey(key.id)}
                        >
                          {localize('com_ui_developer_revoke')}
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => void deleteKey(key.id)}
                        aria-label={localize('com_ui_delete')}
                      >
                        <Trash2 className="size-4" aria-hidden="true" />
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {tab === 'webhooks' && (
        <div className="mx-auto flex max-w-4xl flex-col gap-5">
          <section className="rounded-xl border border-border-light bg-surface-primary p-4">
            <h2 className="text-sm font-semibold text-text-primary">
              {localize('com_ui_developer_create_webhook')}
            </h2>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="developer-hook-name">
                  {localize('com_ui_developer_webhook_name')}
                </Label>
                <Input
                  id="developer-hook-name"
                  value={hookName}
                  onChange={(event) => setHookName(event.target.value)}
                />
              </div>
              <div>
                <Label htmlFor="developer-hook-url">
                  {localize('com_ui_developer_webhook_url')}
                </Label>
                <Input
                  id="developer-hook-url"
                  value={hookUrl}
                  onChange={(event) => setHookUrl(event.target.value)}
                  placeholder="https://example.com/webhook"
                />
              </div>
            </div>
            <fieldset className="mt-3">
              <legend className="text-xs font-medium text-text-secondary">
                {localize('com_ui_developer_webhook_events')}
              </legend>
              <div className="mt-2 flex flex-wrap gap-2">
                {WEBHOOK_EVENTS.map((event) => {
                  const checked = hookEvents.includes(event);
                  return (
                    <label
                      key={event}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-border-light px-3 py-1 font-mono text-xs text-text-primary"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setHookEvents((current) =>
                            checked
                              ? current.filter((item) => item !== event)
                              : [...current, event],
                          )
                        }
                        className="size-3.5 accent-accent-primary"
                      />
                      {event}
                    </label>
                  );
                })}
              </div>
            </fieldset>
            <div className="mt-3 flex items-center gap-2">
              <Button
                type="button"
                variant="submit"
                onClick={() => void createWebhook()}
                disabled={busyHook === 'create' || !hookName.trim() || !hookUrl.trim()}
              >
                {busyHook === 'create' ? (
                  <Spinner className="size-4" />
                ) : (
                  <Plus className="size-4" aria-hidden="true" />
                )}
                {localize('com_ui_developer_create_webhook')}
              </Button>
            </div>
            {createdSecret != null && (
              <Alert variant="success" className="mt-4">
                <div className="flex flex-col gap-1 text-sm">
                  <span className="font-medium">
                    {localize('com_ui_developer_webhook_secret_once')}
                  </span>
                  <code className="break-all rounded bg-surface-secondary px-2 py-1 font-mono text-xs">
                    {createdSecret.secret ?? '—'}
                  </code>
                </div>
              </Alert>
            )}
          </section>

          <section className="rounded-xl border border-border-light bg-surface-primary p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-text-primary">
                {localize('com_ui_developer_webhooks_heading')}
              </h2>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => void loadWebhooks()}
                aria-label={localize('com_ui_retry')}
              >
                <RefreshCw className="size-4" aria-hidden="true" />
              </Button>
            </div>
            {webhooksLoading ? (
              <div role="status" className="flex justify-center py-8">
                <Spinner className="size-5" />
              </div>
            ) : webhooksError != null ? (
              <Alert variant="error" className="mt-3">
                {webhooksError}
              </Alert>
            ) : webhooks.length === 0 ? (
              <EmptyState
                icon={Webhook}
                title={localize('com_ui_developer_webhooks_empty')}
                description={localize('com_ui_developer_webhooks_empty_desc')}
              />
            ) : (
              <ul className="mt-3 flex flex-col gap-3">
                {webhooks.map((hook) => (
                  <li key={hook.id} className="rounded-lg border border-border-light p-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-text-primary">
                          {hook.name}{' '}
                          <span className="text-xs font-normal text-text-secondary">
                            {hook.active
                              ? localize('com_ui_developer_active')
                              : localize('com_ui_developer_inactive')}
                          </span>
                        </p>
                        <p className="break-all text-xs text-text-secondary">{hook.url}</p>
                        <p className="mt-1 font-mono text-[11px] text-text-secondary">
                          {hook.events.join(', ')}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={busyHook === hook.id}
                          onClick={() => void runWebhookAction(hook.id, 'test')}
                        >
                          <Send className="size-3.5" aria-hidden="true" />
                          {localize('com_ui_developer_test')}
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={busyHook === hook.id}
                          onClick={() => void runWebhookAction(hook.id, 'toggle', !hook.active)}
                        >
                          {hook.active
                            ? localize('com_ui_developer_disable')
                            : localize('com_ui_developer_enable')}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={busyHook === hook.id}
                          onClick={() => void loadDeliveries(hook.id)}
                        >
                          {localize('com_ui_developer_deliveries')}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={busyHook === hook.id}
                          onClick={() => void runWebhookAction(hook.id, 'delete')}
                          aria-label={localize('com_ui_delete')}
                        >
                          <Trash2 className="size-4" aria-hidden="true" />
                        </Button>
                      </div>
                    </div>
                    {deliveries[hook.id] != null && (
                      <ul className="mt-2 divide-y divide-border-light rounded-md bg-surface-secondary px-2 text-xs">
                        {deliveries[hook.id].length === 0 ? (
                          <li className="py-2 text-text-secondary">
                            {localize('com_ui_developer_no_deliveries')}
                          </li>
                        ) : (
                          deliveries[hook.id].map((delivery) => (
                            <li
                              key={delivery.id}
                              className="flex flex-wrap items-center justify-between gap-2 py-1.5"
                            >
                              <span className="font-mono text-text-primary">{delivery.event}</span>
                              <span className="text-text-secondary">
                                {delivery.status} · {delivery.attempts}{' '}
                                {localize('com_ui_developer_attempts')} ·{' '}
                                {formatDate(delivery.created_at)}
                              </span>
                            </li>
                          ))
                        )}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {tab === 'batches' && (
        <div className="mx-auto flex max-w-4xl flex-col gap-5">
          <section className="rounded-xl border border-border-light bg-surface-primary p-4">
            <h2 className="text-sm font-semibold text-text-primary">
              {localize('com_ui_developer_submit_batch')}
            </h2>
            <p className="mt-1 text-xs text-text-secondary">
              {localize('com_ui_developer_batch_hint')}
            </p>
            <textarea
              aria-label={localize('com_ui_developer_batch_input')}
              value={batchInput}
              onChange={(event) => setBatchInput(event.target.value)}
              rows={5}
              className="mt-2 w-full rounded-lg border border-border-light bg-surface-primary p-2 font-mono text-xs text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
            />
            <div className="mt-2">
              <Button
                type="button"
                variant="submit"
                onClick={() => void submitBatch()}
                disabled={creatingBatch || !batchInput.trim()}
              >
                {creatingBatch ? (
                  <Spinner className="size-4" />
                ) : (
                  <Plus className="size-4" aria-hidden="true" />
                )}
                {localize('com_ui_developer_submit_batch')}
              </Button>
            </div>
          </section>
          <section className="rounded-xl border border-border-light bg-surface-primary p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-text-primary">
                {localize('com_ui_developer_batches_heading')}
              </h2>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => void loadBatches()}
                aria-label={localize('com_ui_retry')}
              >
                <RefreshCw className="size-4" aria-hidden="true" />
              </Button>
            </div>
            {batchesLoading ? (
              <div role="status" className="flex justify-center py-8">
                <Spinner className="size-5" />
              </div>
            ) : batchesError != null ? (
              <Alert variant="error" className="mt-3">
                {batchesError}
              </Alert>
            ) : batches.length === 0 ? (
              <EmptyState
                icon={Code2}
                title={localize('com_ui_developer_batches_empty')}
                description={localize('com_ui_developer_batches_empty_desc')}
              />
            ) : (
              <ul className="mt-3 divide-y divide-border-light">
                {batches.map((batch) => (
                  <li
                    key={batch.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-3"
                  >
                    <div className="min-w-0">
                      <p className="font-mono text-xs text-text-primary">{batch.id}</p>
                      <p className="text-xs text-text-secondary">
                        {batch.status} · {batch.request_counts?.completed ?? 0}/
                        {batch.request_counts?.total ?? 0} · {formatDate(batch.created_at)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {['validating', 'in_progress', 'finalizing'].includes(batch.status) && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={busyBatch === batch.id}
                          onClick={() => void cancelBatch(batch.id)}
                        >
                          {localize('com_ui_developer_cancel_batch')}
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busyBatch === batch.id}
                        onClick={() => void downloadBatchResults(batch.id)}
                      >
                        {localize('com_ui_developer_download_results')}
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {tab === 'docs' && (
        <div className="mx-auto flex max-w-4xl flex-col gap-4">
          <section className="rounded-xl border border-border-light bg-surface-primary p-4">
            <h2 className="text-sm font-semibold text-text-primary">
              {localize('com_ui_developer_quickstart')}
            </h2>
            <p className="mt-1 text-xs text-text-secondary">
              {localize('com_ui_developer_quickstart_desc')}
            </p>
            <div className="relative mt-3">
              <pre className="overflow-x-auto rounded-lg bg-surface-code p-3 pr-12 font-mono text-xs text-text-primary">
                {curlExample}
              </pre>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="absolute right-2 top-2"
                onClick={() => void copy(curlExample, 'curl')}
                aria-label={localize('com_ui_developer_copy')}
              >
                {copied === 'curl' ? (
                  <Check className="size-4" aria-hidden="true" />
                ) : (
                  <Copy className="size-4" aria-hidden="true" />
                )}
              </Button>
            </div>
          </section>
          <section className="rounded-xl border border-border-light bg-surface-primary p-4 text-sm text-text-secondary">
            <h2 className="text-sm font-semibold text-text-primary">
              {localize('com_ui_developer_endpoints')}
            </h2>
            <ul className="mt-2 space-y-1 font-mono text-xs text-text-primary">
              <li>GET /api/v1/models</li>
              <li>POST /api/v1/chat/completions</li>
              <li>GET|POST|DELETE /api/v1/files</li>
              <li>GET|POST|PATCH|DELETE /api/v1/webhooks</li>
              <li>GET|POST /api/v1/batches</li>
              <li>GET /api/v1/usage</li>
            </ul>
          </section>
        </div>
      )}
    </WorkspaceShell>
  );
}
