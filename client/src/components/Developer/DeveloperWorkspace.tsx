/* eslint-disable no-nested-ternary, i18next/no-literal-string -- API endpoint labels and state branches are literal protocol strings */
import { useCallback, useEffect, useMemo, useState } from 'react';
import copyToClipboard from 'copy-to-clipboard';
import {
  Alert,
  Button,
  EmptyState,
  Input,
  Label,
  Spinner,
  useToastContext,
} from '@librechat/client';
import {
  AppWindow,
  BarChart3,
  Check,
  Code2,
  Copy,
  KeyRound,
  Play,
  Plus,
  RefreshCw,
  ScrollText,
  Send,
  Trash2,
  Webhook,
} from 'lucide-react';
import WorkspaceShell from '~/components/Workspace/WorkspaceShell';
import { developerRequest } from './api';
import { useLocalize } from '~/hooks';

type TabId = 'keys' | 'webhooks' | 'batches' | 'usage' | 'logs' | 'playground' | 'oauth' | 'docs';

type UsageRecord = {
  id?: string;
  key: string;
  value: number;
  unit?: string;
  recorded_at?: string;
  metadata?: Record<string, unknown>;
};

type UsageResponse = {
  period?: { from?: string | null; to?: string | null };
  totals?: Array<{ key: string; value: number; unit?: string }>;
  daily?: Array<{ date: string; values: Record<string, number> }>;
  records?: UsageRecord[];
  has_more?: boolean;
  next_cursor?: string | null;
};

type RequestLogsResponse = {
  data?: RequestLogRecord[];
  has_more?: boolean;
  next_cursor?: string | null;
};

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

type OAuthClientRecord = {
  id: string;
  name: string;
  clientId: string;
  secretPrefix: string;
  scopes: string[];
  redirectUris?: string[];
  revokedAt?: string;
  createdAt?: string;
};

type CreatedOAuthClient = {
  name: string;
  clientId: string;
  clientSecret: string;
};

type RequestLogRecord = {
  id?: string;
  requestId?: string;
  method?: string;
  path?: string;
  status?: number;
  statusCode?: number;
  latencyMs?: number;
  durationMs?: number;
  timestamp?: string;
  createdAt?: string;
  key?: string;
  value?: number;
  unit?: string;
  recorded_at?: string;
  metadata?: Record<string, unknown>;
};

function logFields(record: RequestLogRecord): {
  method?: string;
  path?: string;
  status?: number;
  latencyMs?: number;
  requestId?: string;
  timestamp?: string;
} {
  const metadata = (record.metadata ?? {}) as Record<string, unknown>;
  const str = (value: unknown): string | undefined =>
    typeof value === 'string' && value !== '' ? value : undefined;
  const num = (value: unknown): number | undefined =>
    typeof value === 'number' && Number.isFinite(value) ? value : undefined;
  return {
    method: str(record.method) ?? str(metadata.method),
    path: str(record.path) ?? str(metadata.path),
    status: num(record.status) ?? num(record.statusCode) ?? num(metadata.status),
    latencyMs: num(record.latencyMs) ?? num(record.durationMs) ?? num(metadata.latencyMs),
    requestId: str(record.requestId) ?? str(metadata.requestId),
    timestamp: str(record.timestamp) ?? str(record.createdAt) ?? str(record.recorded_at),
  };
}

function isStructuredRequestLog(record: RequestLogRecord): boolean {
  const fields = logFields(record);
  return (
    fields.path != null ||
    fields.status != null ||
    fields.requestId != null ||
    fields.method != null ||
    fields.latencyMs != null
  );
}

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

  const [usage, setUsage] = useState<UsageResponse | null>(null);
  const [usageLoading, setUsageLoading] = useState(false);
  const [usageLoadingMore, setUsageLoadingMore] = useState(false);
  const [usageHasMore, setUsageHasMore] = useState(false);
  const [usageNextCursor, setUsageNextCursor] = useState<string | null>(null);
  const [usageError, setUsageError] = useState<string | null>(null);
  const [playgroundKey, setPlaygroundKey] = useState('');
  const [playgroundModel, setPlaygroundModel] = useState('gpt-4o-mini');
  const [playgroundPrompt, setPlaygroundPrompt] = useState('');
  const [playgroundResponse, setPlaygroundResponse] = useState<string | null>(null);
  const [playgroundError, setPlaygroundError] = useState<string | null>(null);
  const [playgroundRunning, setPlaygroundRunning] = useState(false);

  const [oauthClients, setOauthClients] = useState<OAuthClientRecord[] | null>(null);
  const [oauthLoading, setOauthLoading] = useState(false);
  const [oauthError, setOauthError] = useState<string | null>(null);
  const [oauthName, setOauthName] = useState('');
  const [oauthRedirectUris, setOauthRedirectUris] = useState('');
  const [oauthScopes, setOauthScopes] = useState<string[]>(['chat', 'models']);
  const [creatingOAuth, setCreatingOAuth] = useState(false);
  const [createdOAuth, setCreatedOAuth] = useState<CreatedOAuthClient | null>(null);
  const [busyOAuth, setBusyOAuth] = useState<string | null>(null);

  const [requestLogs, setRequestLogs] = useState<RequestLogRecord[] | null>(null);
  const [logsLoading, setLogsLoading] = useState(false);
  const [logsLoadingMore, setLogsLoadingMore] = useState(false);
  const [logsHasMore, setLogsHasMore] = useState(false);
  const [logsNextCursor, setLogsNextCursor] = useState<string | null>(null);
  const [logsError, setLogsError] = useState<string | null>(null);

  const copy = useCallback(
    (value: string, id: string) => {
      // `navigator.clipboard` is undefined on insecure origins; copy-to-clipboard
      // falls back to a selection copy so LAN/http deployments still work.
      if (!copyToClipboard(value, { format: 'text/plain' })) {
        showToast({ message: localize('com_ui_developer_copy_failed'), status: 'error' });
        return;
      }
      setCopied(id);
      setTimeout(() => setCopied((current) => (current === id ? null : current)), 1800);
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

  const loadUsage = useCallback(async (cursor?: string) => {
    if (cursor) {
      setUsageLoadingMore(true);
    } else {
      setUsageLoading(true);
      setUsageError(null);
    }
    try {
      const path = cursor
        ? `/api/developer/usage?cursor=${encodeURIComponent(cursor)}`
        : '/api/developer/usage';
      const data = await developerRequest<UsageResponse>(path);
      setUsage((current) => {
        if (!cursor || current == null) {
          return data;
        }
        return {
          ...current,
          ...data,
          totals: data.totals ?? current.totals,
          daily: data.daily ?? current.daily,
          records: [...(current.records ?? []), ...(data.records ?? [])],
        };
      });
      setUsageHasMore(
        data.has_more === true && typeof data.next_cursor === 'string' && data.next_cursor !== '',
      );
      setUsageNextCursor(typeof data.next_cursor === 'string' ? data.next_cursor : null);
    } catch (error) {
      setUsageError((error as Error).message);
    } finally {
      setUsageLoading(false);
      setUsageLoadingMore(false);
    }
  }, []);

  const loadRequestLogs = useCallback(async (cursor?: string) => {
    if (cursor) {
      setLogsLoadingMore(true);
    } else {
      setLogsLoading(true);
      setLogsError(null);
    }
    try {
      const path = cursor
        ? `/api/developer/request-logs?limit=50&cursor=${encodeURIComponent(cursor)}`
        : '/api/developer/request-logs?limit=50';
      const data = await developerRequest<RequestLogsResponse>(path);
      const rows = data.data ?? [];
      setRequestLogs((current) => (cursor ? [...(current ?? []), ...rows] : rows));
      setLogsHasMore(
        data.has_more === true && typeof data.next_cursor === 'string' && data.next_cursor !== '',
      );
      setLogsNextCursor(typeof data.next_cursor === 'string' ? data.next_cursor : null);
    } catch (error) {
      setLogsError((error as Error).message);
    } finally {
      setLogsLoading(false);
      setLogsLoadingMore(false);
    }
  }, []);

  const loadOAuthClients = useCallback(async () => {
    setOauthLoading(true);
    setOauthError(null);
    try {
      const data = await developerRequest<{ clients: OAuthClientRecord[] }>(
        '/api/developer/oauth-clients',
      );
      setOauthClients(data.clients ?? []);
    } catch (error) {
      setOauthError((error as Error).message);
    } finally {
      setOauthLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadKeys();
    void loadWebhooks();
    void loadBatches();
  }, [loadKeys, loadWebhooks, loadBatches]);

  useEffect(() => {
    if (tab === 'usage' && usage == null && !usageLoading) {
      void loadUsage();
    }
  }, [tab, usage, usageLoading, loadUsage]);

  useEffect(() => {
    if (tab === 'logs' && requestLogs == null && !logsLoading) {
      void loadRequestLogs();
    }
  }, [tab, requestLogs, logsLoading, loadRequestLogs]);

  useEffect(() => {
    if (tab === 'oauth' && oauthClients == null && !oauthLoading) {
      void loadOAuthClients();
    }
  }, [tab, oauthClients, oauthLoading, loadOAuthClients]);

  const runPlayground = async () => {
    if (!playgroundKey.trim() || !playgroundPrompt.trim()) {
      return;
    }
    setPlaygroundRunning(true);
    setPlaygroundError(null);
    setPlaygroundResponse(null);
    try {
      const response = await fetch('/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${playgroundKey.trim()}`,
        },
        body: JSON.stringify({
          model: playgroundModel.trim() || 'gpt-4o-mini',
          messages: [{ role: 'user', content: playgroundPrompt }],
        }),
      });
      const text = await response.text();
      let data: unknown = text;
      try {
        data = text ? JSON.parse(text) : null;
      } catch {
        /* plain-text error */
      }
      if (!response.ok) {
        const errorBody = data as
          | { error?: string | { message?: string }; message?: string }
          | null
          | undefined;
        throw new Error(
          (typeof errorBody?.error === 'string' ? errorBody.error : errorBody?.error?.message) ??
            errorBody?.message ??
            `Request failed (${response.status})`,
        );
      }
      const completion = data as {
        choices?: Array<{ message?: { content?: string } }>;
      } | null;
      const content = completion?.choices?.[0]?.message?.content;
      setPlaygroundResponse(typeof content === 'string' ? content : JSON.stringify(data, null, 2));
    } catch (error) {
      setPlaygroundError((error as Error).message);
    } finally {
      setPlaygroundRunning(false);
    }
  };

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

  const createOAuthClient = async () => {
    if (!oauthName.trim() || oauthScopes.length === 0) {
      return;
    }
    setCreatingOAuth(true);
    try {
      const redirectUris = oauthRedirectUris
        .split(/[\s,]+/)
        .map((uri) => uri.trim())
        .filter(Boolean);
      const result = await developerRequest<{
        client: OAuthClientRecord & { clientSecret: string };
      }>('/api/developer/oauth-clients', {
        method: 'POST',
        body: JSON.stringify({
          name: oauthName.trim(),
          scopes: oauthScopes,
          ...(redirectUris.length > 0 ? { redirectUris } : {}),
        }),
      });
      setCreatedOAuth({
        name: result.client.name,
        clientId: result.client.clientId,
        clientSecret: result.client.clientSecret,
      });
      setOauthName('');
      setOauthRedirectUris('');
      await loadOAuthClients();
    } catch (error) {
      showToast({ message: (error as Error).message, status: 'error' });
    } finally {
      setCreatingOAuth(false);
    }
  };

  const revokeOAuthClient = async (id: string) => {
    setBusyOAuth(id);
    try {
      await developerRequest(`/api/developer/oauth-clients/${encodeURIComponent(id)}/revoke`, {
        method: 'POST',
      });
      await loadOAuthClients();
    } catch (error) {
      showToast({ message: (error as Error).message, status: 'error' });
    } finally {
      setBusyOAuth(null);
    }
  };

  const tabs = useMemo(
    () => [
      { id: 'keys', label: localize('com_ui_developer_tab_keys') },
      { id: 'webhooks', label: localize('com_ui_developer_tab_webhooks') },
      { id: 'batches', label: localize('com_ui_developer_tab_batches') },
      { id: 'usage', label: localize('com_ui_developer_tab_usage') },
      { id: 'logs', label: localize('com_ui_developer_tab_logs') },
      { id: 'playground', label: localize('com_ui_developer_tab_playground') },
      { id: 'oauth', label: localize('com_ui_developer_tab_oauth') },
      { id: 'docs', label: localize('com_ui_developer_tab_docs') },
    ],
    [localize],
  );

  const structuredLogs = (requestLogs ?? []).filter(isStructuredRequestLog);
  const usageLogRows = (requestLogs ?? []).filter((record) => !isStructuredRequestLog(record));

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
                  placeholder={localize('com_ui_developer_webhook_url_placeholder')}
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

      {tab === 'usage' && (
        <div className="mx-auto flex max-w-4xl flex-col gap-5" data-testid="developer-usage">
          <section className="rounded-xl border border-border-light bg-surface-primary p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-semibold text-text-primary">
                  <BarChart3 className="size-4" aria-hidden="true" />
                  {localize('com_ui_developer_usage_heading')}
                </h2>
                <p className="mt-1 text-xs text-text-secondary">
                  {localize('com_ui_developer_usage_description')}
                </p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => void loadUsage()}
                aria-label={localize('com_ui_retry')}
              >
                <RefreshCw className="size-4" aria-hidden="true" />
              </Button>
            </div>
            {usageLoading ? (
              <div role="status" className="flex justify-center py-8">
                <Spinner className="size-5" />
              </div>
            ) : usageError != null ? (
              <Alert variant="error" className="mt-3">
                {usageError}
              </Alert>
            ) : (usage?.totals?.length ?? 0) === 0 &&
              (usage?.daily?.length ?? 0) === 0 &&
              (usage?.records?.length ?? 0) === 0 ? (
              <EmptyState
                icon={BarChart3}
                title={localize('com_ui_developer_usage_empty')}
                description={localize('com_ui_developer_usage_empty_desc')}
              />
            ) : (
              <>
                {(usage?.totals?.length ?? 0) > 0 && (
                  <>
                    <h3 className="mt-4 text-xs font-medium uppercase tracking-wide text-text-secondary">
                      {localize('com_ui_developer_usage_totals')}
                    </h3>
                    <ul className="mt-2 divide-y divide-border-light">
                      {(usage?.totals ?? []).map((total) => (
                        <li
                          key={total.key}
                          className="flex items-center justify-between gap-2 py-2 text-sm"
                        >
                          <span className="font-mono text-xs text-text-primary">{total.key}</span>
                          <span className="tabular-nums text-text-primary">
                            {total.value}
                            {total.unit ? ` ${total.unit}` : ''}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                {(usage?.daily?.length ?? 0) > 0 && (
                  <>
                    <h3 className="mt-4 text-xs font-medium uppercase tracking-wide text-text-secondary">
                      {localize('com_ui_developer_usage_daily')}
                    </h3>
                    <div className="mt-2 overflow-x-auto">
                      <table className="w-full min-w-[420px] text-left text-sm">
                        <thead className="border-b border-border-medium text-xs text-text-secondary">
                          <tr>
                            <th className="px-2 py-2 font-medium">
                              {localize('com_ui_developer_usage_date')}
                            </th>
                            <th className="px-2 py-2 font-medium">
                              {localize('com_ui_developer_usage_metric')}
                            </th>
                            <th className="px-2 py-2 text-right font-medium">
                              {localize('com_ui_developer_usage_value')}
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border-light">
                          {(usage?.daily ?? []).flatMap((day) =>
                            Object.entries(day.values).map(([key, value]) => (
                              <tr key={`${day.date}-${key}`}>
                                <td className="px-2 py-2 text-text-secondary">{day.date}</td>
                                <td className="px-2 py-2 font-mono text-xs text-text-primary">
                                  {key}
                                </td>
                                <td className="px-2 py-2 text-right tabular-nums text-text-primary">
                                  {value}
                                </td>
                              </tr>
                            )),
                          )}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
                {(usage?.records?.length ?? 0) > 0 && (
                  <div className="mt-4 overflow-x-auto">
                    <table
                      className="w-full min-w-[420px] text-left text-sm"
                      data-testid="developer-usage-records"
                    >
                      <thead className="border-b border-border-medium text-xs text-text-secondary">
                        <tr>
                          <th className="px-2 py-2 font-medium">
                            {localize('com_ui_developer_usage_date')}
                          </th>
                          <th className="px-2 py-2 font-medium">
                            {localize('com_ui_developer_usage_metric')}
                          </th>
                          <th className="px-2 py-2 text-right font-medium">
                            {localize('com_ui_developer_usage_value')}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border-light">
                        {(usage?.records ?? []).map((record, index) => (
                          <tr key={record.id ?? `${record.recorded_at ?? ''}-${index}`}>
                            <td className="px-2 py-2 text-xs text-text-secondary">
                              {formatDate(record.recorded_at)}
                            </td>
                            <td className="px-2 py-2 font-mono text-xs text-text-primary">
                              {record.key || '—'}
                            </td>
                            <td className="px-2 py-2 text-right tabular-nums text-text-primary">
                              {record.value != null ? record.value : '—'}
                              {record.unit ? ` ${record.unit}` : ''}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                {usageHasMore && usageNextCursor != null && (
                  <div className="mt-3 flex justify-center">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={usageLoadingMore}
                      onClick={() => void loadUsage(usageNextCursor)}
                    >
                      {usageLoadingMore ? localize('com_ui_loading') : localize('com_ui_load_more')}
                    </Button>
                  </div>
                )}
              </>
            )}
          </section>
        </div>
      )}

      {tab === 'logs' && (
        <div className="mx-auto flex max-w-4xl flex-col gap-5" data-testid="developer-logs">
          <section className="rounded-xl border border-border-light bg-surface-primary p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-semibold text-text-primary">
                  <ScrollText className="size-4" aria-hidden="true" />
                  {localize('com_ui_developer_logs_heading')}
                </h2>
                <p className="mt-1 text-xs text-text-secondary">
                  {localize('com_ui_developer_logs_description')}
                </p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => void loadRequestLogs()}
                aria-label={localize('com_ui_retry')}
              >
                <RefreshCw className="size-4" aria-hidden="true" />
              </Button>
            </div>
            {logsLoading ? (
              <div role="status" className="flex justify-center py-8">
                <Spinner className="size-5" />
              </div>
            ) : logsError != null ? (
              <Alert variant="error" className="mt-3">
                {logsError}
              </Alert>
            ) : (requestLogs?.length ?? 0) === 0 ? (
              <EmptyState
                icon={ScrollText}
                title={localize('com_ui_developer_logs_empty')}
                description={localize('com_ui_developer_logs_empty_desc')}
              />
            ) : (
              <>
                {structuredLogs.length > 0 && (
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full min-w-[680px] text-left text-sm">
                      <thead className="border-b border-border-medium text-xs text-text-secondary">
                        <tr>
                          <th className="px-2 py-2 font-medium">
                            {localize('com_ui_developer_logs_time')}
                          </th>
                          <th className="px-2 py-2 font-medium">
                            {localize('com_ui_developer_logs_method')}
                          </th>
                          <th className="px-2 py-2 font-medium">
                            {localize('com_ui_developer_logs_path')}
                          </th>
                          <th className="px-2 py-2 text-right font-medium">
                            {localize('com_ui_developer_logs_status')}
                          </th>
                          <th className="px-2 py-2 text-right font-medium">
                            {localize('com_ui_developer_logs_latency')}
                          </th>
                          <th className="px-2 py-2 font-medium">
                            {localize('com_ui_developer_logs_request_id')}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border-light">
                        {structuredLogs.map((record, index) => {
                          const fields = logFields(record);
                          return (
                            <tr
                              key={
                                record.id ??
                                fields.requestId ??
                                `${fields.method ?? 'GET'}-${fields.path ?? ''}-${index}`
                              }
                            >
                              <td className="whitespace-nowrap px-2 py-2 text-xs text-text-secondary">
                                {formatDate(fields.timestamp)}
                              </td>
                              <td className="px-2 py-2 font-mono text-xs text-text-primary">
                                {fields.method ?? '—'}
                              </td>
                              <td className="max-w-xs truncate px-2 py-2 font-mono text-xs text-text-primary">
                                {fields.path ?? '—'}
                              </td>
                              <td className="px-2 py-2 text-right tabular-nums text-text-primary">
                                {fields.status ?? '—'}
                              </td>
                              <td className="px-2 py-2 text-right tabular-nums text-text-primary">
                                {fields.latencyMs != null ? `${fields.latencyMs} ms` : '—'}
                              </td>
                              <td className="max-w-[12rem] truncate px-2 py-2 font-mono text-[11px] text-text-secondary">
                                {fields.requestId ?? '—'}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
                {usageLogRows.length > 0 && (
                  <div className="mt-3 overflow-x-auto">
                    <table
                      className="w-full min-w-[420px] text-left text-sm"
                      data-testid="developer-logs-usage-rows"
                    >
                      <thead className="border-b border-border-medium text-xs text-text-secondary">
                        <tr>
                          <th className="px-2 py-2 font-medium">
                            {localize('com_ui_developer_usage_date')}
                          </th>
                          <th className="px-2 py-2 font-medium">
                            {localize('com_ui_developer_usage_metric')}
                          </th>
                          <th className="px-2 py-2 text-right font-medium">
                            {localize('com_ui_developer_usage_value')}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border-light">
                        {usageLogRows.map((record, index) => (
                          <tr key={record.id ?? `${record.recorded_at ?? ''}-${index}`}>
                            <td className="px-2 py-2 text-xs text-text-secondary">
                              {formatDate(
                                record.recorded_at ?? record.timestamp ?? record.createdAt,
                              )}
                            </td>
                            <td className="px-2 py-2 font-mono text-xs text-text-primary">
                              {record.key || '—'}
                            </td>
                            <td className="px-2 py-2 text-right tabular-nums text-text-primary">
                              {record.value != null ? record.value : '—'}
                              {record.unit ? ` ${record.unit}` : ''}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                {logsHasMore && logsNextCursor != null && (
                  <div className="mt-3 flex justify-center">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={logsLoadingMore}
                      onClick={() => void loadRequestLogs(logsNextCursor)}
                    >
                      {logsLoadingMore ? localize('com_ui_loading') : localize('com_ui_load_more')}
                    </Button>
                  </div>
                )}
              </>
            )}
          </section>
        </div>
      )}

      {tab === 'playground' && (
        <div className="mx-auto flex max-w-4xl flex-col gap-5" data-testid="developer-playground">
          <section className="rounded-xl border border-border-light bg-surface-primary p-4">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-text-primary">
              <Play className="size-4" aria-hidden="true" />
              {localize('com_ui_developer_playground_heading')}
            </h2>
            <p className="mt-1 text-xs text-text-secondary">
              {localize('com_ui_developer_playground_description')}
            </p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="developer-playground-key">
                  {localize('com_ui_developer_playground_key')}
                </Label>
                <Input
                  id="developer-playground-key"
                  type="password"
                  autoComplete="off"
                  value={playgroundKey}
                  onChange={(event) => setPlaygroundKey(event.target.value)}
                  placeholder={localize('com_ui_developer_playground_key_placeholder')}
                />
              </div>
              <div>
                <Label htmlFor="developer-playground-model">
                  {localize('com_ui_developer_playground_model')}
                </Label>
                <Input
                  id="developer-playground-model"
                  value={playgroundModel}
                  onChange={(event) => setPlaygroundModel(event.target.value)}
                />
              </div>
            </div>
            <div className="mt-3">
              <Label htmlFor="developer-playground-prompt">
                {localize('com_ui_developer_playground_prompt')}
              </Label>
              <textarea
                id="developer-playground-prompt"
                rows={4}
                value={playgroundPrompt}
                onChange={(event) => setPlaygroundPrompt(event.target.value)}
                placeholder={localize('com_ui_developer_playground_prompt_placeholder')}
                className="mt-1 w-full rounded-lg border border-border-light bg-surface-primary p-2 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
              />
            </div>
            <div className="mt-3">
              <Button
                type="button"
                variant="submit"
                onClick={() => void runPlayground()}
                disabled={playgroundRunning || !playgroundKey.trim() || !playgroundPrompt.trim()}
              >
                {playgroundRunning ? (
                  <Spinner className="size-4" />
                ) : (
                  <Send className="size-4" aria-hidden="true" />
                )}
                {playgroundRunning
                  ? localize('com_ui_developer_playground_sending')
                  : localize('com_ui_developer_playground_send')}
              </Button>
            </div>
            {playgroundError != null && (
              <Alert variant="error" className="mt-3">
                {localize('com_ui_developer_playground_error')}: {playgroundError}
              </Alert>
            )}
            {playgroundResponse != null && (
              <div className="mt-4">
                <h3 className="text-xs font-medium uppercase tracking-wide text-text-secondary">
                  {localize('com_ui_developer_playground_response')}
                </h3>
                <pre
                  data-testid="developer-playground-response"
                  className="mt-1 overflow-x-auto whitespace-pre-wrap rounded-lg bg-surface-code p-3 font-mono text-xs text-text-primary"
                >
                  {playgroundResponse}
                </pre>
              </div>
            )}
          </section>
        </div>
      )}

      {tab === 'oauth' && (
        <div className="mx-auto flex max-w-4xl flex-col gap-5" data-testid="developer-oauth">
          <section className="rounded-xl border border-border-light bg-surface-primary p-4">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-text-primary">
              <AppWindow className="size-4" aria-hidden="true" />
              {localize('com_ui_developer_oauth_heading')}
            </h2>
            <p className="mt-1 text-xs text-text-secondary">
              {localize('com_ui_developer_oauth_description')}
            </p>
            <ul className="mt-2 space-y-0.5 font-mono text-[11px] text-text-secondary">
              <li>GET /api/developer/oauth/authorize (PKCE S256)</li>
              <li>POST /api/v1/oauth/token</li>
            </ul>
            <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="flex-1">
                <Label htmlFor="developer-oauth-name">
                  {localize('com_ui_developer_oauth_app_name')}
                </Label>
                <Input
                  id="developer-oauth-name"
                  value={oauthName}
                  onChange={(event) => setOauthName(event.target.value)}
                  placeholder={localize('com_ui_developer_oauth_app_name_placeholder')}
                />
              </div>
              <Button
                type="button"
                variant="submit"
                onClick={() => void createOAuthClient()}
                disabled={creatingOAuth || !oauthName.trim() || oauthScopes.length === 0}
              >
                {creatingOAuth ? (
                  <Spinner className="size-4" />
                ) : (
                  <Plus className="size-4" aria-hidden="true" />
                )}
                {localize('com_ui_developer_oauth_create')}
              </Button>
            </div>
            <div className="mt-3">
              <Label htmlFor="developer-oauth-redirects">
                {localize('com_ui_developer_oauth_redirect_uris')}
              </Label>
              <Input
                id="developer-oauth-redirects"
                value={oauthRedirectUris}
                onChange={(event) => setOauthRedirectUris(event.target.value)}
                placeholder={localize('com_ui_developer_oauth_redirect_uris_placeholder')}
              />
            </div>
            <fieldset className="mt-3">
              <legend className="text-xs font-medium text-text-secondary">
                {localize('com_ui_developer_key_scopes')}
              </legend>
              <div className="mt-2 flex flex-wrap gap-2">
                {SCOPES.map((scope) => {
                  const checked = oauthScopes.includes(scope);
                  return (
                    <label
                      key={scope}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-border-light px-3 py-1 text-xs text-text-primary"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setOauthScopes((current) =>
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
            {createdOAuth != null && (
              <Alert variant="success" className="mt-4">
                <div className="flex flex-col gap-2 text-sm">
                  <p className="font-medium">
                    {localize('com_ui_developer_oauth_created')} — {createdOAuth.name}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs text-text-secondary">
                      {localize('com_ui_developer_oauth_client_id')}
                    </span>
                    <code
                      data-testid="developer-oauth-client-id"
                      className="min-w-0 flex-1 break-all rounded bg-surface-secondary px-2 py-1 font-mono text-xs"
                    >
                      {createdOAuth.clientId}
                    </code>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void copy(createdOAuth.clientId, 'oauth-client-id')}
                    >
                      {copied === 'oauth-client-id' ? (
                        <Check className="size-4" aria-hidden="true" />
                      ) : (
                        <Copy className="size-4" aria-hidden="true" />
                      )}
                      {localize('com_ui_developer_copy')}
                    </Button>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs text-text-secondary">
                      {localize('com_ui_developer_oauth_client_secret')}
                    </span>
                    <code
                      data-testid="developer-oauth-client-secret"
                      className="min-w-0 flex-1 break-all rounded bg-surface-secondary px-2 py-1 font-mono text-xs"
                    >
                      {createdOAuth.clientSecret}
                    </code>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void copy(createdOAuth.clientSecret, 'oauth-client-secret')}
                    >
                      {copied === 'oauth-client-secret' ? (
                        <Check className="size-4" aria-hidden="true" />
                      ) : (
                        <Copy className="size-4" aria-hidden="true" />
                      )}
                      {localize('com_ui_developer_copy')}
                    </Button>
                  </div>
                  <p className="text-xs text-text-secondary">
                    {localize('com_ui_developer_oauth_secret_once')}
                  </p>
                </div>
              </Alert>
            )}
          </section>

          <section className="rounded-xl border border-border-light bg-surface-primary p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-text-primary">
                {localize('com_ui_developer_oauth_list_heading')}
              </h2>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => void loadOAuthClients()}
                aria-label={localize('com_ui_retry')}
              >
                <RefreshCw className="size-4" aria-hidden="true" />
              </Button>
            </div>
            {oauthLoading ? (
              <div role="status" className="flex justify-center py-8">
                <Spinner className="size-5" />
              </div>
            ) : oauthError != null ? (
              <Alert variant="error" className="mt-3">
                {oauthError}
              </Alert>
            ) : (oauthClients?.length ?? 0) === 0 ? (
              <EmptyState
                icon={AppWindow}
                title={localize('com_ui_developer_oauth_empty')}
                description={localize('com_ui_developer_oauth_empty_desc')}
              />
            ) : (
              <ul className="mt-3 divide-y divide-border-light">
                {(oauthClients ?? []).map((client) => (
                  <li
                    key={client.id}
                    data-testid={`developer-oauth-client-${client.id}`}
                    className="flex flex-wrap items-center justify-between gap-2 py-3"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-text-primary">
                        {client.name}{' '}
                        <span className="font-mono text-xs text-text-secondary">
                          {client.clientId}
                        </span>
                      </p>
                      <p className="mt-0.5 text-xs text-text-secondary">
                        {client.revokedAt != null
                          ? localize('com_ui_developer_key_revoked')
                          : localize('com_ui_developer_key_created_at', {
                              0: formatDate(client.createdAt),
                            })}
                        {client.scopes?.length ? ` · ${client.scopes.join(', ')}` : ''}
                      </p>
                      {(client.redirectUris?.length ?? 0) > 0 && (
                        <p className="break-all text-[11px] text-text-secondary">
                          {client.redirectUris!.join(', ')}
                        </p>
                      )}
                    </div>
                    {client.revokedAt == null && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busyOAuth === client.id}
                        onClick={() => void revokeOAuthClient(client.id)}
                      >
                        {localize('com_ui_developer_revoke')}
                      </Button>
                    )}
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
