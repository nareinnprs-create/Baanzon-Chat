import { promises as fs } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { CodingAgentError } from './types';

export const CODING_MAX_PATH_LENGTH = 4096;
export const CODING_MAX_READ_BYTES = 1024 * 1024;
export const CODING_MAX_WRITE_BYTES = 1024 * 1024;
export const CODING_MAX_LIST_RESULTS = 500;
export const CODING_MAX_SEARCH_RESULTS = 100;
export const CODING_MAX_SEARCH_FILE_BYTES = 512 * 1024;
export const CODING_MAX_SEARCH_QUERY_LENGTH = 500;
export const CODING_MAX_SEARCH_LINE_LENGTH = 300;

const SKIPPED_DIRECTORIES = new Set(['.git', 'node_modules', '.turbo']);
const PROTECTED_SEGMENTS = new Set(['.git']);

export interface CodingWorkspaceEntry {
  path: string;
  type: 'file' | 'dir';
  size?: number;
}

export interface CodingWorkspace {
  root: string;
  listFiles(input?: { path?: string; maxResults?: number }): Promise<{
    entries: CodingWorkspaceEntry[];
    truncated: boolean;
  }>;
  readFile(input: { path: string; startLine?: number; maxLines?: number }): Promise<{
    path: string;
    content: string;
    startLine: number;
    endLine: number;
    totalLines: number;
    truncated: boolean;
    bytes: number;
  }>;
  writeFile(input: { path: string; content: string; overwrite?: boolean }): Promise<{
    path: string;
    bytesWritten: number;
    created: boolean;
  }>;
  deleteFile(input: { path: string }): Promise<{ path: string; deleted: true }>;
  search(input: { query: string; path?: string; regex?: boolean; maxResults?: number }): Promise<{
    matches: Array<{ path: string; line: number; column: number; text: string }>;
    truncated: boolean;
  }>;
}

/** Normalizes a caller-supplied workspace-relative path or throws `invalid`. */
export function normalizeWorkspacePath(input: unknown, allowRoot = false): string {
  if (typeof input !== 'string') {
    throw new CodingAgentError('invalid', 'Path must be a string');
  }
  if (input.length === 0) {
    if (allowRoot) return '';
    throw new CodingAgentError('invalid', 'Path is required');
  }
  if (input.length > CODING_MAX_PATH_LENGTH) {
    throw new CodingAgentError('invalid', 'Path is too long');
  }
  if (/[\0\r\n]/.test(input) || input.includes('\\')) {
    throw new CodingAgentError('invalid', 'Path contains forbidden characters');
  }
  if (input.startsWith('/') || isAbsolute(input) || /^[A-Za-z]:/.test(input)) {
    throw new CodingAgentError('forbidden', 'Absolute paths are not allowed');
  }
  const segments = input.split('/');
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) {
    throw new CodingAgentError('forbidden', 'Path traversal is not allowed');
  }
  const normalized = segments.join('/');
  if (isProtectedPath(normalized)) {
    throw new CodingAgentError('forbidden', 'Access to .git internals is not allowed');
  }
  return normalized;
}

function isProtectedPath(relativePath: string): boolean {
  return relativePath.split('/').some((segment) => PROTECTED_SEGMENTS.has(segment));
}

function isInsideRoot(root: string, candidate: string): boolean {
  const rel = relative(root, candidate);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel) && rel.split(sep)[0] !== '..');
}

async function realpathOrNull(target: string): Promise<string | null> {
  try {
    return await fs.realpath(target);
  } catch {
    return null;
  }
}

/**
 * Resolves an existing path and verifies symlinks cannot escape the workspace.
 * For writes, walks up to the nearest existing ancestor and verifies that too.
 */
async function resolveSafePath(
  rootReal: string,
  relativePath: string,
  options: { mustExist: boolean; allowRoot?: boolean },
): Promise<{ absolute: string; exists: boolean }> {
  if (relativePath === '' && !options.allowRoot) {
    throw new CodingAgentError('invalid', 'Path is required');
  }
  const absolute = resolve(rootReal, relativePath);
  if (!isInsideRoot(rootReal, absolute)) {
    throw new CodingAgentError('forbidden', 'Path escapes the workspace root');
  }
  const real = await realpathOrNull(absolute);
  if (real != null) {
    if (!isInsideRoot(rootReal, real)) {
      throw new CodingAgentError('forbidden', 'Symlink escapes the workspace root');
    }
    return { absolute: real, exists: true };
  }
  if (options.mustExist) {
    throw new CodingAgentError('not_found', 'File not found');
  }
  let ancestor = dirname(absolute);
  while (isInsideRoot(rootReal, ancestor)) {
    const ancestorReal = await realpathOrNull(ancestor);
    if (ancestorReal != null) {
      if (!isInsideRoot(rootReal, ancestorReal)) {
        throw new CodingAgentError('forbidden', 'Symlink escapes the workspace root');
      }
      const remainder = relative(ancestor, absolute);
      const resolved = remainder === '' ? ancestorReal : join(ancestorReal, remainder);
      if (!isInsideRoot(rootReal, resolved)) {
        throw new CodingAgentError('forbidden', 'Path escapes the workspace root');
      }
      return { absolute: resolved, exists: false };
    }
    if (ancestor === rootReal) break;
    ancestor = dirname(ancestor);
  }
  throw new CodingAgentError('forbidden', 'Workspace root is unavailable');
}

function assertPositiveInt(value: unknown, fallback: number, max: number, name: string): number {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1 || value > max) {
    throw new CodingAgentError('invalid', `${name} must be an integer between 1 and ${max}`);
  }
  return value;
}

function looksBinary(buffer: Buffer): boolean {
  const limit = Math.min(buffer.length, 8192);
  for (let index = 0; index < limit; index += 1) {
    if (buffer[index] === 0) return true;
  }
  return false;
}

async function walkFiles(
  rootReal: string,
  startRelative: string,
  limit: number,
): Promise<{
  files: Array<{ relative: string; absolute: string; size: number }>;
  truncated: boolean;
}> {
  const files: Array<{ relative: string; absolute: string; size: number }> = [];
  const queue: string[] = [startRelative];
  let truncated = false;
  while (queue.length > 0) {
    const current = queue.shift() as string;
    const absoluteDir = current === '' ? rootReal : join(rootReal, current);
    let entries;
    try {
      entries = await fs.readdir(absoluteDir, { withFileTypes: true });
    } catch (error) {
      if (current === '') throw error;
      continue;
    }
    entries.sort((left, right) => left.name.localeCompare(right.name));
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const childRelative = current === '' ? entry.name : `${current}/${entry.name}`;
      if (entry.isDirectory()) {
        if (SKIPPED_DIRECTORIES.has(entry.name)) continue;
        queue.push(childRelative);
      } else if (entry.isFile()) {
        if (files.length >= limit) {
          truncated = true;
          break;
        }
        const absolute = join(rootReal, childRelative);
        let size = 0;
        try {
          size = (await fs.stat(absolute)).size;
        } catch {
          continue;
        }
        files.push({ relative: childRelative, absolute, size });
      }
    }
    if (truncated) break;
  }
  return { files, truncated };
}

export async function createLocalWorkspace(
  rootDir: string,
  options: { maxSearchFiles?: number } = {},
): Promise<CodingWorkspace> {
  if (typeof rootDir !== 'string' || rootDir.trim().length === 0) {
    throw new CodingAgentError('not_configured', 'Coding workspace directory is not configured');
  }
  if (!isAbsolute(rootDir)) {
    throw new CodingAgentError('invalid', 'Coding workspace directory must be absolute');
  }
  await fs.mkdir(rootDir, { recursive: true });
  const root = await fs.realpath(rootDir);
  const rootStat = await fs.stat(root);
  if (!rootStat.isDirectory()) {
    throw new CodingAgentError('not_configured', 'Coding workspace path is not a directory');
  }
  const maxSearchFiles = options.maxSearchFiles ?? 2000;

  return {
    root,

    async listFiles(input = {}) {
      const relativePath = input.path === undefined ? '' : normalizeWorkspacePath(input.path, true);
      const maxResults = assertPositiveInt(
        input.maxResults,
        200,
        CODING_MAX_LIST_RESULTS,
        'maxResults',
      );
      const target = await resolveSafePath(root, relativePath, {
        mustExist: true,
        allowRoot: true,
      });
      const stat = await fs.stat(target.absolute);
      if (!stat.isDirectory()) {
        throw new CodingAgentError('invalid', 'Path is not a directory');
      }
      const entries: CodingWorkspaceEntry[] = [];
      const queue: string[] = [relativePath];
      let truncated = false;
      while (queue.length > 0 && !truncated) {
        const current = queue.shift() as string;
        const absoluteDir = current === '' ? root : join(root, current);
        const children = await fs.readdir(absoluteDir, { withFileTypes: true });
        children.sort((left, right) => left.name.localeCompare(right.name));
        for (const child of children) {
          if (child.isSymbolicLink()) continue;
          if (child.isDirectory() && SKIPPED_DIRECTORIES.has(child.name)) continue;
          const childRelative = current === '' ? child.name : `${current}/${child.name}`;
          if (isProtectedPath(childRelative)) continue;
          if (entries.length >= maxResults) {
            truncated = true;
            break;
          }
          if (child.isDirectory()) {
            entries.push({ path: childRelative, type: 'dir' });
            queue.push(childRelative);
          } else if (child.isFile()) {
            const info = await fs.stat(join(absoluteDir, child.name)).catch(() => null);
            entries.push({
              path: childRelative,
              type: 'file',
              ...(info ? { size: info.size } : {}),
            });
          }
        }
      }
      return { entries, truncated };
    },

    async readFile(input) {
      const relativePath = normalizeWorkspacePath(input.path);
      const target = await resolveSafePath(root, relativePath, { mustExist: true });
      const stat = await fs.stat(target.absolute);
      if (!stat.isFile()) {
        throw new CodingAgentError('invalid', 'Path is not a file');
      }
      if (stat.size > CODING_MAX_READ_BYTES) {
        throw new CodingAgentError('limit_exceeded', 'File exceeds the maximum read size');
      }
      const buffer = await fs.readFile(target.absolute);
      if (looksBinary(buffer)) {
        throw new CodingAgentError('invalid', 'Binary files cannot be read as text');
      }
      const content = buffer.toString('utf8');
      const lines = content.split(/\r?\n/);
      const startLine = assertPositiveInt(input.startLine, 1, Number.MAX_SAFE_INTEGER, 'startLine');
      const maxLines = assertPositiveInt(input.maxLines, 400, 2000, 'maxLines');
      const slice = lines.slice(startLine - 1, startLine - 1 + maxLines);
      const endLine = slice.length === 0 ? startLine - 1 : startLine + slice.length - 1;
      return {
        path: relativePath,
        content: slice.join('\n'),
        startLine,
        endLine,
        totalLines: lines.length,
        truncated: startLine - 1 + slice.length < lines.length,
        bytes: buffer.byteLength,
      };
    },

    async writeFile(input) {
      const relativePath = normalizeWorkspacePath(input.path);
      if (typeof input.content !== 'string') {
        throw new CodingAgentError('invalid', 'File content must be a string');
      }
      const bytes = Buffer.byteLength(input.content, 'utf8');
      if (bytes > CODING_MAX_WRITE_BYTES) {
        throw new CodingAgentError('limit_exceeded', 'File content exceeds the maximum write size');
      }
      const target = await resolveSafePath(root, relativePath, { mustExist: false });
      if (target.exists) {
        const stat = await fs.lstat(target.absolute);
        if (!stat.isFile()) {
          throw new CodingAgentError('invalid', 'Path is not a file');
        }
        if (input.overwrite === false) {
          throw new CodingAgentError('forbidden', 'File already exists and overwrite is disabled');
        }
      }
      await fs.mkdir(dirname(target.absolute), { recursive: true });
      await fs.writeFile(target.absolute, input.content, 'utf8');
      return { path: relativePath, bytesWritten: bytes, created: !target.exists };
    },

    async deleteFile(input) {
      const relativePath = normalizeWorkspacePath(input.path);
      const target = await resolveSafePath(root, relativePath, { mustExist: true });
      const stat = await fs.lstat(target.absolute);
      if (stat.isDirectory()) {
        throw new CodingAgentError('forbidden', 'Only individual files can be deleted');
      }
      await fs.unlink(target.absolute);
      return { path: relativePath, deleted: true };
    },

    async search(input) {
      const query = input.query;
      if (typeof query !== 'string' || query.length === 0) {
        throw new CodingAgentError('invalid', 'Search query is required');
      }
      if (query.length > CODING_MAX_SEARCH_QUERY_LENGTH || query.includes('\0')) {
        throw new CodingAgentError('invalid', 'Search query is invalid or too long');
      }
      const relativePath = input.path === undefined ? '' : normalizeWorkspacePath(input.path, true);
      const maxResults = assertPositiveInt(
        input.maxResults,
        50,
        CODING_MAX_SEARCH_RESULTS,
        'maxResults',
      );
      let matcher: (line: string) => number;
      if (input.regex === true) {
        let expression: RegExp;
        try {
          expression = new RegExp(query);
        } catch {
          throw new CodingAgentError('invalid', 'Invalid regular expression');
        }
        matcher = (line) => expression.exec(line)?.index ?? -1;
      } else {
        matcher = (line) => line.indexOf(query);
      }
      const target = await resolveSafePath(root, relativePath, {
        mustExist: true,
        allowRoot: true,
      });
      const stat = await fs.stat(target.absolute);
      let files: Array<{ relative: string; absolute: string; size: number }>;
      if (stat.isFile()) {
        files = [{ relative: relativePath, absolute: target.absolute, size: stat.size }];
      } else {
        const walked = await walkFiles(root, relativePath, maxSearchFiles);
        files = walked.files;
      }
      const matches: Array<{ path: string; line: number; column: number; text: string }> = [];
      let truncated = false;
      for (const file of files) {
        if (matches.length >= maxResults) {
          truncated = true;
          break;
        }
        if (file.size > CODING_MAX_SEARCH_FILE_BYTES) continue;
        const buffer = await fs.readFile(file.absolute).catch(() => null);
        if (buffer == null || looksBinary(buffer)) continue;
        const lines = buffer.toString('utf8').split(/\r?\n/);
        for (let index = 0; index < lines.length; index += 1) {
          const line = lines[index];
          const column = matcher(line);
          if (column < 0) continue;
          if (matches.length >= maxResults) {
            truncated = true;
            break;
          }
          matches.push({
            path: file.relative,
            line: index + 1,
            column: column + 1,
            text:
              line.length > CODING_MAX_SEARCH_LINE_LENGTH
                ? line.slice(0, CODING_MAX_SEARCH_LINE_LENGTH)
                : line,
          });
        }
      }
      return { matches, truncated };
    },
  };
}
