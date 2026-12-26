import { useCallback, useEffect, useRef, useState } from 'react';
import { dataService } from 'librechat-data-provider';
import { FileText, History, Trash2 } from 'lucide-react';
import { Alert, Button, Spinner } from '@librechat/client';
import type { ArtifactSummary, ArtifactVersionSummary } from 'librechat-data-provider';
import { WorkspaceShell } from '~/components/Workspace';
import { pendingArtifactLabel } from './artifactKind';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

const L = {
  description: pendingArtifactLabel('com_ui_artifact_library_description'),
  loading: pendingArtifactLabel('com_ui_artifact_library_loading'),
  emptyTitle: pendingArtifactLabel('com_ui_artifact_library_empty_title'),
  emptyDescription: pendingArtifactLabel('com_ui_artifact_library_empty_description'),
  loadFailed: pendingArtifactLabel('com_ui_artifact_library_load_failed'),
  selectArtifact: pendingArtifactLabel('com_ui_artifact_library_select_artifact'),
  revisions: pendingArtifactLabel('com_ui_artifact_library_revisions'),
  revisionsLoading: pendingArtifactLabel('com_ui_artifact_library_revisions_loading'),
  revisionsFailed: pendingArtifactLabel('com_ui_artifact_library_revisions_failed'),
  noRevisions: pendingArtifactLabel('com_ui_artifact_library_no_revisions'),
  version: pendingArtifactLabel('com_ui_artifact_library_version'),
  deleteRevision: pendingArtifactLabel('com_ui_artifact_library_delete_revision'),
  deleteRevisionFailed: pendingArtifactLabel('com_ui_artifact_library_delete_revision_failed'),
  openCanvas: pendingArtifactLabel('com_ui_artifact_library_open_canvas'),
};

/** Lists the signed-in user's artifact library and lets them delete single revisions. */
function formatVersionTag(version: number): string {
  return `v${version}`;
}

export default function ArtifactLibrary() {
  const localize = useLocalize();
  const localizeRef = useRef(localize);
  useEffect(() => {
    localizeRef.current = localize;
  }, [localize]);
  const [artifacts, setArtifacts] = useState<ArtifactSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [versions, setVersions] = useState<ArtifactVersionSummary[]>([]);
  const [versionsLoading, setVersionsLoading] = useState(false);
  const [versionsError, setVersionsError] = useState('');
  const [actionError, setActionError] = useState('');
  const [deletingKey, setDeletingKey] = useState<string | null>(null);

  const loadVersions = useCallback(async (id: string) => {
    setVersionsLoading(true);
    setVersionsError('');
    try {
      const result = await dataService.listArtifactVersions(id);
      setVersions(result.versions ?? []);
    } catch {
      setVersions([]);
      setVersionsError(localizeRef.current(L.revisionsFailed));
    } finally {
      setVersionsLoading(false);
    }
  }, []);

  const loadArtifacts = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result = await dataService.listArtifacts();
      setArtifacts(result.artifacts ?? []);
    } catch {
      setError(localizeRef.current(L.loadFailed));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadArtifacts();
  }, [loadArtifacts]);

  const selectArtifact = useCallback(
    (id: string) => {
      setSelectedId(id);
      setActionError('');
      void loadVersions(id);
    },
    [loadVersions],
  );

  const deleteRevision = useCallback(
    async (artifactId: string, version: number) => {
      const key = `${artifactId}:${version}`;
      setDeletingKey(key);
      setActionError('');
      try {
        await dataService.deleteArtifactVersion(artifactId, version);
        await Promise.all([loadVersions(artifactId), loadArtifacts()]);
      } catch {
        setActionError(localizeRef.current(L.deleteRevisionFailed));
      } finally {
        setDeletingKey(null);
      }
    },
    [loadArtifacts, loadVersions],
  );

  const selected = artifacts.find((artifact) => artifact.id === selectedId) ?? null;
  const isEmpty = !loading && error === '' && artifacts.length === 0;

  return (
    <WorkspaceShell
      title={localize('com_ui_artifacts')}
      description={localize(L.description)}
      icon={<FileText className="size-4" aria-hidden="true" />}
      loading={loading}
      loadingLabel={localize(L.loading)}
      error={error || null}
      onRetry={() => void loadArtifacts()}
      empty={isEmpty}
      emptyTitle={localize(L.emptyTitle)}
      emptyDescription={localize(L.emptyDescription)}
      emptyIcon={FileText}
    >
      <div
        className="flex min-h-0 flex-1 flex-col gap-4 p-4 sm:flex-row sm:p-6"
        data-testid="artifact-library"
      >
        <section
          aria-label={localize(L.selectArtifact)}
          className="flex w-full shrink-0 flex-col gap-1 sm:w-72"
        >
          <ul className="flex list-none flex-col gap-1 p-0">
            {artifacts.map((artifact) => (
              <li key={artifact.id}>
                <button
                  type="button"
                  onClick={() => selectArtifact(artifact.id)}
                  aria-pressed={selectedId === artifact.id}
                  data-testid="artifact-library-item"
                  className={cn(
                    'flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary',
                    selectedId === artifact.id
                      ? 'bg-surface-active-alt text-text-primary'
                      : 'text-text-primary hover:bg-surface-hover',
                  )}
                >
                  <span className="min-w-0 truncate">{artifact.title}</span>
                  <span className="shrink-0 text-[11px] tabular-nums text-text-muted">
                    {formatVersionTag(artifact.currentVersion)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section className="min-w-0 flex-1" aria-label={localize(L.revisions)}>
          {actionError !== '' ? (
            <Alert variant="error" className="mb-3 text-xs" data-testid="artifact-library-error">
              {actionError}
            </Alert>
          ) : null}
          {selected == null ? (
            <p className="text-sm text-text-secondary">{localize(L.selectArtifact)}</p>
          ) : (
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-text-primary">{selected.title}</h2>
                <a
                  href={`/canvas?artifactId=${encodeURIComponent(selected.id)}`}
                  className="rounded-md border border-border-light px-2 py-1 text-xs font-medium text-text-primary hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
                >
                  {localize(L.openCanvas)}
                </a>
              </div>
              {(() => {
                if (versionsLoading) {
                  return (
                    <p
                      role="status"
                      className="flex items-center gap-2 text-xs text-text-secondary"
                    >
                      <Spinner className="size-3.5" aria-hidden="true" />
                      {localize(L.revisionsLoading)}
                    </p>
                  );
                }
                if (versionsError !== '') {
                  return (
                    <Alert variant="error" className="text-xs">
                      <div className="flex flex-col items-start gap-2">
                        <span>{versionsError}</span>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => void loadVersions(selected.id)}
                        >
                          {localize('com_ui_retry')}
                        </Button>
                      </div>
                    </Alert>
                  );
                }
                if (versions.length === 0) {
                  return <p className="text-xs text-text-secondary">{localize(L.noRevisions)}</p>;
                }
                return (
                  <ul className="flex list-none flex-col gap-2 p-0">
                    {versions.map((entry) => (
                      <li
                        key={entry.version}
                        data-testid="artifact-library-version"
                        className="flex items-center justify-between gap-2 rounded-md border border-border-light bg-surface-primary px-3 py-2"
                      >
                        <div className="flex min-w-0 flex-col">
                          <span className="flex items-center gap-1.5 text-sm text-text-primary">
                            <History className="size-3.5 text-text-secondary" aria-hidden="true" />
                            {localize(L.version, { 0: entry.version })}
                          </span>
                          <span className="text-[11px] text-text-secondary">
                            {entry.language ?? selected.type}
                            {entry.createdAt ? ` · ${entry.createdAt}` : ''}
                          </span>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`${localize(L.deleteRevision)}: ${entry.version}`}
                          title={localize(L.deleteRevision)}
                          disabled={deletingKey === `${selected.id}:${entry.version}`}
                          onClick={() => void deleteRevision(selected.id, entry.version)}
                          data-testid={`artifact-library-delete-version-${entry.version}`}
                        >
                          <Trash2 className="size-4" aria-hidden="true" />
                        </Button>
                      </li>
                    ))}
                  </ul>
                );
              })()}
            </div>
          )}
        </section>
      </div>
    </WorkspaceShell>
  );
}
