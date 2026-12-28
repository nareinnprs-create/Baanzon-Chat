import { dataService } from 'librechat-data-provider';
import type { CanvasCompareResult, CanvasDocument } from './types';
import { documentExportFilename } from './utils';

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
