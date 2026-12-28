import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, FilterInput, Spinner } from '@librechat/client';
import { CheckCircle2, Download, PlugZap, TriangleAlert } from 'lucide-react';
import { useAuthToken } from '~/hooks/AuthContext';
import { useLocalize } from '~/hooks';

export interface MCPCatalogEntry {
  id: string;
  name: string;
  description: string;
  category: string;
  transport: string;
  docsUrl?: string;
  installed: boolean;
  installedServers: Array<{ serverName: string; title?: string; toolCount?: number | null }>;
}

type FetchImpl = (input: string, init?: RequestInit) => Promise<Response>;

interface MCPCatalogPanelProps {
  token?: string;
  fetchImpl?: FetchImpl;
  onInstalled?: (serverName: string) => void;
}

function label(localize: ReturnType<typeof useLocalize>, key: string, fallback: string): string {
  const value = (localize as unknown as (phraseKey: string) => string)(key);
  return value === key ? fallback : value;
}

/**
 * Basic MCP marketplace: lists the server-side built-in catalog merged with the
 * caller's installed servers and installs an entry through the existing MCP
 * server creation pipeline. Self-contained (plain fetch + Bearer token) so it
 * can be mounted in the MCP settings surface without extra wiring.
 */
export default function MCPCatalogPanel({
  token: tokenProp,
  fetchImpl,
  onInstalled,
}: MCPCatalogPanelProps) {
  const localize = useLocalize();
  const contextToken = useAuthToken();
  const token = tokenProp ?? contextToken;
  const doFetch: FetchImpl = useMemo(
    () => fetchImpl ?? ((input, init) => fetch(input, init)),
    [fetchImpl],
  );

  const [entries, setEntries] = useState<MCPCatalogEntry[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [installingId, setInstallingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [installError, setInstallError] = useState<string | null>(null);

  const headers = useCallback(
    (): Record<string, string> => ({
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    }),
    [token],
  );

  const loadCatalog = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const response = await doFetch('/api/mcp/catalog', { headers: headers() });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(body?.error || `Catalog request failed (${response.status})`);
      }
      setEntries(Array.isArray(body?.catalog) ? body.catalog : []);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not load MCP catalog');
    } finally {
      setIsLoading(false);
    }
  }, [doFetch, headers]);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  const handleInstall = useCallback(
    async (entry: MCPCatalogEntry) => {
      if (installingId) {
        return;
      }
      setInstallingId(entry.id);
      setInstallError(null);
      setNotice(null);
      try {
        const response = await doFetch(`/api/mcp/catalog/${encodeURIComponent(entry.id)}/install`, {
          method: 'POST',
          headers: headers(),
          body: JSON.stringify({}),
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(body?.error || body?.message || `Install failed (${response.status})`);
        }
        const serverName = String(body?.serverName ?? entry.id);
        setNotice(`${entry.name} installed as ${serverName}.`);
        onInstalled?.(serverName);
        await loadCatalog();
      } catch (caught) {
        setInstallError(caught instanceof Error ? caught.message : 'Install failed');
      } finally {
        setInstallingId(null);
      }
    },
    [doFetch, headers, installingId, loadCatalog, onInstalled],
  );

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) {
      return entries;
    }
    return entries.filter(
      (entry) =>
        entry.name.toLowerCase().includes(term) ||
        entry.description.toLowerCase().includes(term) ||
        entry.category.toLowerCase().includes(term),
    );
  }, [entries, query]);

  return (
    <section
      aria-labelledby="mcp-catalog-heading"
      data-testid="mcp-catalog-panel"
      className="flex flex-col gap-4 rounded-xl border border-border-light bg-surface-secondary p-4"
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2
            id="mcp-catalog-heading"
            className="flex items-center gap-1.5 text-base font-semibold text-text-primary"
          >
            <PlugZap className="size-4" aria-hidden="true" />
            {label(localize, 'com_ui_mcp_catalog', 'MCP catalog')}
          </h2>
          <p className="text-xs text-text-secondary">
            {label(
              localize,
              'com_ui_mcp_catalog_description',
              'Install curated MCP servers into your workspace. Remote servers may ask you to connect an account afterwards.',
            )}
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void loadCatalog()}
          disabled={isLoading}
          data-testid="mcp-catalog-refresh"
        >
          {label(localize, 'com_ui_refresh', 'Refresh')}
        </Button>
      </div>

      <FilterInput
        inputId="mcp-catalog-search"
        label={label(localize, 'com_ui_mcp_catalog_search', 'Search MCP servers')}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        containerClassName="w-full"
        type="search"
      />

      {notice ? (
        <p role="status" className="text-xs text-text-secondary" data-testid="mcp-catalog-notice">
          {notice}
        </p>
      ) : null}
      {installError ? (
        <p
          role="alert"
          className="text-destructive text-xs"
          data-testid="mcp-catalog-install-error"
        >
          {installError}
        </p>
      ) : null}

      {isLoading ? (
        <div className="flex items-center gap-2 text-sm text-text-secondary">
          <Spinner className="size-4" />
          {label(localize, 'com_ui_loading', 'Loading…')}
        </div>
      ) : null}

      {!isLoading && error ? (
        <div role="alert" className="text-destructive flex items-center gap-2 text-sm">
          <TriangleAlert className="size-4" aria-hidden="true" />
          <span>{error}</span>
        </div>
      ) : null}

      {!isLoading && !error && filtered.length === 0 ? (
        <p className="text-sm text-text-secondary" data-testid="mcp-catalog-empty">
          {label(localize, 'com_ui_mcp_catalog_empty', 'No MCP servers match your search.')}
        </p>
      ) : null}

      {!isLoading && !error && filtered.length > 0 ? (
        <ul className="grid gap-3 sm:grid-cols-2" data-testid="mcp-catalog-list">
          {filtered.map((entry) => (
            <li
              key={entry.id}
              data-testid={`mcp-catalog-entry-${entry.id}`}
              className="flex flex-col gap-2 rounded-lg border border-border-light bg-surface-primary p-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="truncate text-sm font-semibold text-text-primary">{entry.name}</h3>
                  <p className="text-xs text-text-secondary">
                    {entry.category} · {entry.transport}
                  </p>
                </div>
                {entry.installed ? (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-border-light px-2 py-0.5 text-xs text-text-secondary">
                    <CheckCircle2 className="size-3" aria-hidden="true" />
                    {label(localize, 'com_ui_mcp_installed', 'Installed')}
                  </span>
                ) : null}
              </div>
              <p className="text-xs leading-relaxed text-text-secondary">{entry.description}</p>
              {entry.installed && entry.installedServers.length > 0 ? (
                <p className="text-xs text-text-secondary">
                  {entry.installedServers
                    .map((server) =>
                      typeof server.toolCount === 'number'
                        ? `${server.serverName} (${server.toolCount} tools)`
                        : server.serverName,
                    )
                    .join(', ')}
                </p>
              ) : null}
              <div className="mt-auto flex items-center gap-2 pt-1">
                {entry.installed ? (
                  <a
                    href={`/mcp?server=${encodeURIComponent(
                      entry.installedServers[0]?.serverName ?? entry.id,
                    )}`}
                    className="text-xs font-medium text-text-primary underline-offset-2 hover:underline"
                  >
                    {label(localize, 'com_ui_mcp_manage', 'Manage in MCP settings')}
                  </a>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void handleInstall(entry)}
                    disabled={installingId != null}
                    data-testid={`mcp-catalog-install-${entry.id}`}
                  >
                    <Download className="mr-1 size-3.5" aria-hidden="true" />
                    {installingId === entry.id
                      ? label(localize, 'com_ui_mcp_installing', 'Installing…')
                      : label(localize, 'com_ui_mcp_install', 'Install')}
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
