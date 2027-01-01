import { dataService } from 'librechat-data-provider';
import type { CanvasCompareResult, CanvasDocument, CanvasVersion } from './types';
import { documentExportFilename, parseCanvasDocument } from './utils';

export interface CanvasArtifactActions {
  restore: (version: number) => Promise<{ version: number }>;
  compare: (from: number, to: number) => Promise<CanvasCompareResult>;
  exportMarkdown: (
    document: CanvasDocument,
    version?: number,
  ) => Promise<{ content: string; filename: string }>;
  removeVersion: (version: number) => Promise<{ deleted: boolean }>;
}

/**
 * Backend adapter for the Canvas workspace buttons. Every call hits the
 * existing artifact routes, including expectedVersion on restore so a stale
 * local counter surfaces a 409 instead of silently branching history.
 */
export function createCanvasArtifactActions(
  artifactId: string,
  getCurrentVersion: () => number | null,
): CanvasArtifactActions {
  return {
    async restore(version) {
      const current = getCurrentVersion();
      const result =
        current != null
          ? await dataService.restoreArtifactVersion(artifactId, version, {
              expectedVersion: current,
            })
          : await dataService.restoreArtifactVersion(artifactId, version);
      return { version: result.version.version };
    },
    async compare(from, to) {
      return dataService.compareArtifactVersions(artifactId, {
        from,
        to,
      }) as Promise<CanvasCompareResult>;
    },
    async exportMarkdown(document, version) {
      const resolvedVersion = version ?? getCurrentVersion();
      const content = await dataService.exportArtifact(artifactId, {
        format: 'md',
        ...(resolvedVersion != null ? { version: resolvedVersion } : {}),
      });
      return { content, filename: documentExportFilename(document.title) };
    },
    async removeVersion(version) {
      return dataService.deleteArtifactVersion(artifactId, version);
    },
  };
}

/**
 * Loads every persisted artifact revision as a Canvas version so the version
 * panel has full remote history on first open instead of only the revisions
 * created in this browser session.
 */
export async function loadCanvasArtifactVersions(artifactId: string): Promise<CanvasVersion[]> {
  const listed = await dataService.listArtifactVersions(artifactId);
  const summaries = Array.isArray(listed?.versions) ? listed.versions : [];
  const ordered = [...summaries].sort((a, b) => a.version - b.version);
  const details = await Promise.all(
    ordered.map((summary) =>
      dataService
        .getArtifactVersion(artifactId, summary.version)
        .then((result) => result.version)
        .catch(() => null),
    ),
  );
  const versions: CanvasVersion[] = [];
  for (const detail of details) {
    if (!detail) {
      continue;
    }
    const document = parseCanvasDocument(detail.content);
    if (!document) {
      continue;
    }
    versions.push({
      id: `remote-${detail.version}`,
      label: `Version ${detail.version}`,
      createdAt: detail.createdAt ?? '',
      document,
      remoteVersion: detail.version,
    });
  }
  return versions;
}
