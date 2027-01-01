import { useState } from 'react';
import { RefreshCw, PlugZap } from 'lucide-react';
import { Button, Input, Label } from '@librechat/client';
import { useLocalize } from '~/hooks';

const CONNECTOR_PROVIDERS = [
  'google-drive',
  'gmail',
  'slack',
  'notion',
  'github',
  'dropbox',
  'linear',
  'google-calendar',
];

interface KnowledgeMaintenanceProps {
  collectionId: string;
  token?: string;
  onChanged: () => void | Promise<unknown>;
}

function label(localize: ReturnType<typeof useLocalize>, key: string, fallback: string): string {
  const value = (localize as unknown as (phraseKey: string) => string)(key);
  return value === key ? fallback : value;
}

/**
 * Collection maintenance: re-embed stored chunks after a model change, and
 * pull documents from a connected provider (Drive/Slack/Notion/...) through
 * the connector service. Owner-only; mounted beside the ingest form.
 */
export default function KnowledgeMaintenance({
  collectionId,
  token,
  onChanged,
}: KnowledgeMaintenanceProps) {
  const localize = useLocalize();
  const [isReindexing, setIsReindexing] = useState(false);
  const [reindexMessage, setReindexMessage] = useState<string | null>(null);
  const [reindexError, setReindexError] = useState<string | null>(null);

  const [provider, setProvider] = useState(CONNECTOR_PROVIDERS[0]);
  const [operation, setOperation] = useState('search');
  const [query, setQuery] = useState('');
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);

  const authHeaders = (): Record<string, string> => ({
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  });

  const handleReindex = async () => {
    if (isReindexing) {
      return;
    }
    setIsReindexing(true);
    setReindexError(null);
    setReindexMessage(null);
    try {
      const response = await fetch(`/api/knowledge/${encodeURIComponent(collectionId)}/reindex`, {
        method: 'POST',
        headers: authHeaders(),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(body?.error || `Reindex failed (${response.status})`);
      }
      setReindexMessage(`Re-embedded ${body.embedded ?? 0} of ${body.chunks ?? 0} chunk(s).`);
      await onChanged();
    } catch (error) {
      setReindexError(error instanceof Error ? error.message : 'Reindex failed');
    } finally {
      setIsReindexing(false);
    }
  };

  const handleSync = async () => {
    if (isSyncing) {
      return;
    }
    setIsSyncing(true);
    setSyncError(null);
    setSyncMessage(null);
    try {
      const trimmedQuery = query.trim();
      const response = await fetch(`/api/knowledge/${encodeURIComponent(collectionId)}/sync`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          provider,
          ...(operation.trim() ? { operation: operation.trim() } : {}),
          ...(trimmedQuery ? { params: { query: trimmedQuery } } : {}),
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(body?.error || `Connector sync failed (${response.status})`);
      }
      setSyncMessage(
        `Synced ${body.documents ?? 0} document(s) (${body.chunks ?? 0} chunks${
          body.skipped ? `, ${body.skipped} skipped` : ''
        }).`,
      );
      await onChanged();
    } catch (error) {
      setSyncError(error instanceof Error ? error.message : 'Connector sync failed');
    } finally {
      setIsSyncing(false);
    }
  };

  return (
    <section
      aria-labelledby="knowledge-maintenance-heading"
      data-testid="knowledge-maintenance"
      className="flex flex-col gap-4 rounded-2xl border border-border-light bg-surface-secondary p-4 md:p-5"
    >
      <h2 id="knowledge-maintenance-heading" className="text-sm font-medium text-text-primary">
        {label(localize, 'com_ui_knowledge_maintenance', 'Maintenance')}
      </h2>

      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void handleReindex()}
            disabled={isReindexing}
            data-testid="knowledge-reindex"
          >
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
            {isReindexing
              ? label(localize, 'com_ui_knowledge_reindexing', 'Reindexing…')
              : label(localize, 'com_ui_knowledge_reindex', 'Reindex embeddings')}
          </Button>
          {reindexMessage ? (
            <p
              role="status"
              className="text-xs text-text-secondary"
              data-testid="knowledge-reindex-result"
            >
              {reindexMessage}
            </p>
          ) : null}
          {reindexError ? (
            <p
              role="alert"
              className="text-destructive text-xs"
              data-testid="knowledge-reindex-error"
            >
              {reindexError}
            </p>
          ) : null}
        </div>
      </div>

      <div className="flex flex-col gap-2 border-t border-border-light pt-4">
        <p className="flex items-center gap-1.5 text-xs font-medium text-text-primary">
          <PlugZap className="h-3.5 w-3.5" aria-hidden="true" />
          {label(localize, 'com_ui_knowledge_sync_connector', 'Sync from connector')}
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="knowledge-sync-provider" className="text-xs text-text-secondary">
              {label(localize, 'com_ui_knowledge_sync_provider', 'Provider')}
            </Label>
            <select
              id="knowledge-sync-provider"
              value={provider}
              onChange={(event) => setProvider(event.target.value)}
              className="w-full rounded-md border border-border-light bg-surface-primary px-2 py-1.5 text-sm text-text-primary"
            >
              {CONNECTOR_PROVIDERS.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="knowledge-sync-operation" className="text-xs text-text-secondary">
              {label(localize, 'com_ui_knowledge_sync_operation', 'Operation')}
            </Label>
            <Input
              id="knowledge-sync-operation"
              value={operation}
              onChange={(event) => setOperation(event.target.value)}
              placeholder={label(localize, 'com_ui_knowledge_sync_operation_placeholder', 'search')}
            />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="knowledge-sync-query" className="text-xs text-text-secondary">
              {label(localize, 'com_ui_knowledge_sync_query', 'Query (optional)')}
            </Label>
            <Input
              id="knowledge-sync-query"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={label(
                localize,
                'com_ui_knowledge_sync_query_placeholder',
                'Search text passed to the connector',
              )}
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void handleSync()}
            disabled={isSyncing}
            data-testid="knowledge-connector-sync"
          >
            {isSyncing
              ? label(localize, 'com_ui_knowledge_syncing', 'Syncing…')
              : label(localize, 'com_ui_knowledge_sync_now', 'Sync now')}
          </Button>
          {syncMessage ? (
            <p
              role="status"
              className="text-xs text-text-secondary"
              data-testid="knowledge-sync-result"
            >
              {syncMessage}
            </p>
          ) : null}
          {syncError ? (
            <p role="alert" className="text-destructive text-xs" data-testid="knowledge-sync-error">
              {syncError}
            </p>
          ) : null}
        </div>
      </div>
    </section>
  );
}
