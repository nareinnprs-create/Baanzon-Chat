import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Provider } from 'jotai';
import { Spinner } from '@librechat/client';
import { dataService } from 'librechat-data-provider';
import type { CanvasDocument, CanvasVersion } from '~/components/Canvas';
import {
  CanvasWorkspace,
  createCanvasArtifactActions,
  createInMemoryEditSelection,
  createSampleDocument,
  loadCanvasArtifactVersions,
  parseCanvasDocument,
  serializeCanvasDocument,
} from '~/components/Canvas';
import { loadCanvasSnapshot } from '~/components/Canvas/storage';
import { useAuthContext, useLocalize } from '~/hooks';

/** Stable identities: `CanvasWorkspace` re-dispatches its load effect whenever
 *  the `document` prop changes, so the sample must not be built per render. */
const sampleDocument = createSampleDocument();
const editSelection = createInMemoryEditSelection();

/** One document per user per browser. Without a backend artifact the workspace
 *  mirrors its state to localStorage under this key; scoping by user keeps a
 *  shared device from showing one account's document to another. */
const storageKeyFor = (userId?: string) => `baanzon-canvas-document-v1:${userId ?? 'guest'}`;

function StoredCanvas({ storageKey }: { storageKey: string }) {
  const [snapshot] = useState(() => loadCanvasSnapshot(storageKey));
  return (
    <CanvasWorkspace
      document={snapshot?.document ?? sampleDocument}
      initialComments={snapshot?.comments}
      initialVersions={snapshot?.versions}
      editSelection={editSelection}
      persistKey={storageKey}
    />
  );
}

/**
 * A canvas opened from the artifact library (`/canvas?artifactId=...`): the
 * latest revision is loaded through the artifacts API and each saved version
 * is appended back as a new revision, so history survives across devices.
 */
function RemoteCanvas({ artifactId, storageKey }: { artifactId: string; storageKey: string }) {
  const localize = useLocalize();
  const [snapshot] = useState(() => loadCanvasSnapshot(storageKey));
  const [initialVersions, setInitialVersions] = useState<CanvasVersion[] | null>(null);
  const remoteVersionRef = useRef<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadCanvasArtifactVersions(artifactId)
      .then((remoteVersions) => {
        if (cancelled) return;
        const remoteNumbers = new Set(
          remoteVersions
            .map((version) => version.remoteVersion)
            .filter((version): version is number => version != null),
        );
        const localOnly = (snapshot?.versions ?? []).filter(
          (version) => version.remoteVersion == null || !remoteNumbers.has(version.remoteVersion),
        );
        setInitialVersions([...remoteVersions, ...localOnly]);
      })
      .catch(() => {
        // Artifact history is optional; keep any local snapshots if the list fails.
        if (!cancelled) setInitialVersions(snapshot?.versions ?? []);
      });
    return () => {
      cancelled = true;
    };
  }, [artifactId, snapshot]);

  const loadDocument = useCallback(async () => {
    const result = await dataService.getArtifact(artifactId);
    const current = result.latestVersion?.version ?? result.artifact.currentVersion ?? null;
    remoteVersionRef.current = current != null && current > 0 ? current : null;
    const content = result.latestVersion?.content;
    const parsed = content ? parseCanvasDocument(content) : null;
    if (parsed) {
      return parsed;
    }
    return snapshot?.document ?? sampleDocument;
  }, [artifactId, snapshot]);
  const handleCreateVersion = useCallback(
    async ({ document }: { label: string; document: CanvasDocument }) => {
      const result = await dataService.createArtifactVersion(artifactId, {
        content: serializeCanvasDocument(document),
        language: 'canvas',
        ...(remoteVersionRef.current != null ? { expectedVersion: remoteVersionRef.current } : {}),
      });
      remoteVersionRef.current = result.version.version;
      return result.version.version;
    },
    [artifactId],
  );
  const artifactActions = useMemo(
    () => createCanvasArtifactActions(artifactId, () => remoteVersionRef.current),
    [artifactId],
  );
  const handleRestoreVersion = useCallback(
    async (version: CanvasVersion) => {
      if (version.remoteVersion == null) {
        return;
      }
      const result = await artifactActions.restore(version.remoteVersion);
      remoteVersionRef.current = result.version;
    },
    [artifactActions],
  );
  const handleDeleteVersion = useCallback(
    async (version: CanvasVersion) => {
      if (version.remoteVersion == null) {
        return;
      }
      await artifactActions.removeVersion(version.remoteVersion);
      try {
        const result = await dataService.getArtifact(artifactId);
        const current = result.latestVersion?.version ?? result.artifact.currentVersion ?? null;
        remoteVersionRef.current = current != null && current > 0 ? current : null;
      } catch {
        // The revision is gone; forget the cached counter so the next save appends safely.
        remoteVersionRef.current = null;
      }
    },
    [artifactActions, artifactId],
  );
  const handleCompareVersion = useCallback(
    async (version: CanvasVersion) => {
      if (version.remoteVersion == null) {
        return null;
      }
      return artifactActions.compare(
        version.remoteVersion,
        remoteVersionRef.current ?? version.remoteVersion,
      );
    },
    [artifactActions],
  );
  const handleExportDocument = useCallback(
    async (document: CanvasDocument) => artifactActions.exportMarkdown(document),
    [artifactActions],
  );
  if (initialVersions == null) {
    return (
      <div
        role="status"
        className="flex items-center justify-center gap-2 p-8 text-sm text-text-secondary"
      >
        <Spinner className="size-4" aria-hidden="true" />
        {localize('com_ui_loading')}
      </div>
    );
  }
  return (
    <CanvasWorkspace
      loadDocument={loadDocument}
      initialComments={snapshot?.comments}
      initialVersions={initialVersions}
      editSelection={editSelection}
      persistKey={storageKey}
      onCreateVersion={handleCreateVersion}
      onRestoreVersion={handleRestoreVersion}
      onDeleteVersion={handleDeleteVersion}
      compareVersion={handleCompareVersion}
      onExportDocument={handleExportDocument}
    />
  );
}

/**
 * Route shell for Canvas. With `?artifactId=` the workspace loads and saves
 * through the artifacts API; otherwise it keeps the local snapshot (or the
 * sample document on first visit) and the in-memory edit transport. The
 * per-mount Jotai store keeps document, selection, comments and version state
 * local to the page, and the workspace mirrors it to `localStorage`.
 */
export default function CanvasRoute() {
  const { user } = useAuthContext();
  const storageKey = storageKeyFor(user?.id);
  const artifactId =
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('artifactId')
      : null;
  return (
    <Provider key={storageKey}>
      {artifactId && user?.id ? (
        <RemoteCanvas artifactId={artifactId} storageKey={storageKey} />
      ) : (
        <StoredCanvas storageKey={storageKey} />
      )}
    </Provider>
  );
}
