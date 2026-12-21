import path from 'node:path';
import fs from 'node:fs/promises';
import type { BrowserArtifactStore } from './types';

function safeSegment(value: string): string {
  const cleaned = value.replace(/[^a-zA-Z0-9_-]/g, '_');
  return cleaned.length > 0 ? cleaned : 'item';
}

function resolveWithin(baseDir: string, relativePath: string): string | null {
  const base = path.resolve(baseDir);
  const target = path.resolve(base, relativePath);
  if (target !== base && !target.startsWith(`${base}${path.sep}`)) {
    return null;
  }
  return target;
}

/**
 * Disk-backed audit artifact store. Screenshots are written under
 * `<screenshotDir>/<runId>/<stepId>.png` and only read back through the
 * containment check below, so a tampered stored path cannot escape the root.
 */
export function createDiskBrowserArtifactStore(defaultDir: string): BrowserArtifactStore {
  return {
    async saveScreenshot({ runId, stepId, data, dir }) {
      const baseDir = path.resolve(dir ?? defaultDir);
      const relativePath = path.join(safeSegment(runId), `${safeSegment(stepId)}.png`);
      const target = resolveWithin(baseDir, relativePath);
      if (!target) {
        throw new Error('Invalid screenshot path');
      }
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, data);
      return { path: relativePath.split(path.sep).join('/') };
    },
    async readScreenshot(relativePath, options) {
      const baseDir = path.resolve(options?.dir ?? defaultDir);
      const target = resolveWithin(baseDir, relativePath);
      if (!target) {
        return null;
      }
      try {
        return await fs.readFile(target);
      } catch {
        return null;
      }
    },
  };
}
