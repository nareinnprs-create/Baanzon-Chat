import { useCallback, useEffect, useState } from 'react';
import { Button } from '@librechat/client';
import { RefreshCw, ShieldCheck } from 'lucide-react';
import WorkspaceShell from '~/components/Workspace/WorkspaceShell';
import { useAuthContext } from '~/hooks/AuthContext';
import { localizeOrFallback } from './utils';
import { useLocalize } from '~/hooks';

export interface ChatFirstAuditEntry {
  id?: string;
  createdAt?: string;
  source?: string;
  toolId?: string;
  toolName?: string;
  ok?: boolean;
  code?: string;
  status?: number;
  durationMs?: number;
  conversationId?: string;
  role?: string;
  promptPreview?: string;
}

const AUDIT_URL = '/api/chat-first/audit?limit=50';
const LOAD_ERROR_FALLBACK = 'Could not load chat activity.';

function formatTimestamp(value?: string): string {
  if (!value) {
    return '—';
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

/**
 * Chat-first activity history: lists the signed-in user's recent deterministic
 * slash executions and tool calls from `/api/chat-first/audit`.
 */
export default function ChatFirstAuditHistory() {
  const localize = useLocalize();
  const { token } = useAuthContext();
  const [entries, setEntries] = useState<ChatFirstAuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;

    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const response = await fetch(AUDIT_URL, {
          headers: {
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          signal: controller?.signal,
        });
        const payload: unknown = await response.json().catch(() => null);
        if (!response.ok) {
          const message =
            payload != null &&
            typeof payload === 'object' &&
            typeof (payload as { error?: unknown }).error === 'string'
              ? (payload as { error: string }).error
              : null;
          throw new Error(message ?? LOAD_ERROR_FALLBACK);
        }
        const list =
          payload != null &&
          typeof payload === 'object' &&
          Array.isArray((payload as { entries?: unknown }).entries)
            ? ((payload as { entries: ChatFirstAuditEntry[] }).entries ?? [])
            : [];
        if (!cancelled) {
          setEntries(list);
        }
      } catch (err) {
        if (cancelled) {
          return;
        }
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        setError(err instanceof Error && err.message ? err.message : LOAD_ERROR_FALLBACK);
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    void load();
    return () => {
      cancelled = true;
      controller?.abort();
    };
  }, [reloadKey, token]);

  const reload = useCallback(() => setReloadKey((value) => value + 1), []);

  const title = localizeOrFallback(localize, 'com_ui_chat_activity', 'Chat activity');
  const description = localizeOrFallback(
    localize,
    'com_ui_chat_activity_desc',
    'Recent chat-first slash commands and tool runs for your account.',
  );

  return (
    <div data-testid="chat-first-audit-history" className="h-full">
      <WorkspaceShell
        title={title}
        description={description}
        icon={<ShieldCheck className="size-4" aria-hidden="true" />}
        loading={loading}
        loadingLabel={localizeOrFallback(localize, 'com_ui_loading', 'Loading...')}
        error={error}
        onRetry={reload}
        empty={!loading && error == null && entries.length === 0}
        emptyTitle={localizeOrFallback(localize, 'com_ui_chat_activity_empty', 'No activity yet')}
        emptyDescription={localizeOrFallback(
          localize,
          'com_ui_chat_activity_empty_desc',
          'Run a slash command or tool from chat and it will show up here.',
        )}
        actions={
          <Button
            type="button"
            size="sm"
            variant="outline"
            data-testid="chat-first-audit-refresh"
            onClick={reload}
            disabled={loading}
            className="gap-1.5"
          >
            <RefreshCw className="size-3.5" aria-hidden="true" />
            {localizeOrFallback(localize, 'com_ui_refresh', 'Refresh')}
          </Button>
        }
      >
        <div className="overflow-x-auto p-4 sm:p-6">
          <table className="w-full border-collapse text-left text-xs">
            <caption className="sr-only">{title}</caption>
            <thead>
              <tr className="border-b border-border-light text-text-tertiary">
                <th scope="col" className="px-2 py-2 font-medium">
                  {localizeOrFallback(localize, 'com_ui_time', 'Time')}
                </th>
                <th scope="col" className="px-2 py-2 font-medium">
                  {localizeOrFallback(localize, 'com_ui_tool', 'Tool')}
                </th>
                <th scope="col" className="px-2 py-2 font-medium">
                  {localizeOrFallback(localize, 'com_ui_status', 'Status')}
                </th>
                <th scope="col" className="px-2 py-2 font-medium">
                  {localizeOrFallback(localize, 'com_ui_code', 'Code')}
                </th>
                <th scope="col" className="px-2 py-2 font-medium">
                  {localizeOrFallback(localize, 'com_ui_duration', 'Duration')}
                </th>
                <th scope="col" className="px-2 py-2 font-medium">
                  {localizeOrFallback(localize, 'com_ui_prompt', 'Prompt')}
                </th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry, index) => {
                const failed = entry.ok === false;
                return (
                  <tr
                    key={entry.id ?? `${entry.createdAt ?? 'row'}-${index}`}
                    data-testid="chat-first-audit-row"
                    className="border-b border-border-light/60 last:border-b-0"
                  >
                    <td className="whitespace-nowrap px-2 py-2 text-text-secondary">
                      {formatTimestamp(entry.createdAt)}
                    </td>
                    <td className="px-2 py-2 font-medium text-text-primary">
                      {entry.toolId ?? entry.toolName ?? '—'}
                    </td>
                    <td
                      className={
                        failed
                          ? 'px-2 py-2 font-medium text-status-error'
                          : 'px-2 py-2 font-medium text-status-success'
                      }
                    >
                      {failed
                        ? localizeOrFallback(localize, 'com_ui_failed', 'Failed')
                        : localizeOrFallback(localize, 'com_ui_ok', 'OK')}
                    </td>
                    <td className="px-2 py-2 text-text-secondary">{entry.code ?? '—'}</td>
                    <td className="whitespace-nowrap px-2 py-2 text-text-secondary">
                      {typeof entry.durationMs === 'number' ? `${entry.durationMs} ms` : '—'}
                    </td>
                    <td className="max-w-xs truncate px-2 py-2 text-text-secondary">
                      {entry.promptPreview ?? '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </WorkspaceShell>
    </div>
  );
}
