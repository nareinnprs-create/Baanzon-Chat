import { useCallback, useRef, useState } from 'react';
import { Provider } from 'jotai';
import { dataService } from 'librechat-data-provider';
import type { CanvasDocument, CanvasVersion } from '~/components/Canvas';
import {
  CanvasWorkspace,
  createInMemoryEditSelection,
  createSampleDocument,
  documentExportFilename,
  parseCanvasDocument,
  serializeCanvasDocument,
} from '~/components/Canvas';
import { loadCanvasSnapshot } from '~/components/Canvas/storage';
import { useAuthContext } from '~/hooks';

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
  const [snapshot] = useState(() => loadCanvasSnapshot(storageKey));
  const remoteVersionRef = useRef<number | null>(null);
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
  const handleRestoreVersion = useCallback(
    async (version: CanvasVersion) => {
      if (version.remoteVersion == null) {
        return;
      }
      const result = await dataService.restoreArtifactVersion(artifactId, version.remoteVersion);
      remoteVersionRef.current = result.version.version;
    },
    [artifactId],
  );
  const handleDeleteVersion = useCallback(
    async (version: CanvasVersion) => {
      if (version.remoteVersion == null) {
        return;
      }
      await dataService.deleteArtifactVersion(artifactId, version.remoteVersion);
      try {
        const result = await dataService.getArtifact(artifactId);
        const current = result.latestVersion?.version ?? result.artifact.currentVersion ?? null;
        remoteVersionRef.current = current != null && current > 0 ? current : null;
      } catch {
        // The revision is gone; forget the cached counter so the next save appends safely.
        remoteVersionRef.current = null;
      }
    },
    [artifactId],
  );
  const handleCompareVersion = useCallback(
    async (version: CanvasVersion) => {
      if (version.remoteVersion == null) {
        return null;
      }
      return dataService.compareArtifactVersions(artifactId, {
        from: version.remoteVersion,
        ...(remoteVersionRef.current != null ? { to: remoteVersionRef.current } : {}),
      });
    },
    [artifactId],
  );
  const handleExportDocument = useCallback(
    async (document: CanvasDocument) => {
      const content = await dataService.exportArtifact(artifactId, {
        format: 'md',
        ...(remoteVersionRef.current != null ? { version: remoteVersionRef.current } : {}),
      });
      return { content, filename: documentExportFilename(document.title) };
    },
    [artifactId],
  );
  return (
    <CanvasWorkspace
      loadDocument={loadDocument}
      initialComments={snapshot?.comments}
      initialVersions={snapshot?.versions}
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
