import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  CODING_MAX_WRITE_BYTES,
  createLocalWorkspace,
  normalizeWorkspacePath,
} from './workspace';
import { CodingAgentError } from './types';

async function makeTempWorkspace(): Promise<string> {
  return fs.mkdtemp(join(tmpdir(), 'coding-agent-ws-'));
}

describe('coding agent workspace', () => {
  let root: string;

  beforeEach(async () => {
    root = await makeTempWorkspace();
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  test.each([
    '../secret.txt',
    'a/../../secret.txt',
    '/etc/passwd',
    'C:/Windows/win.ini',
    'a\\b.txt',
    '.git/config',
    'nested/.git/HEAD',
    'a//b',
    'a/./b',
    'bad\0name',
    '',
  ])('rejects unsafe workspace path %j', (unsafePath) => {
    expect(() => normalizeWorkspacePath(unsafePath)).toThrow(CodingAgentError);
  });

  it('allows the root path only when explicitly permitted', () => {
    expect(normalizeWorkspacePath('', true)).toBe('');
    expect(() => normalizeWorkspacePath('', false)).toThrow(CodingAgentError);
    expect(normalizeWorkspacePath('src/app.ts')).toBe('src/app.ts');
  });

  it('writes, lists, reads, searches and deletes files within the root', async () => {
    const workspace = await createLocalWorkspace(root);
    const written = await workspace.writeFile({
      path: 'src/app.ts',
      content: 'line one\nconst answer = 42;\nline three\n',
    });
    expect(written).toEqual({ path: 'src/app.ts', bytesWritten: 39, created: true });
    await workspace.writeFile({ path: 'README.md', content: 'hello coding agent\n' });

    const listed = await workspace.listFiles();
    expect(listed.entries.map((entry) => entry.path)).toEqual(
      expect.arrayContaining(['README.md', 'src', 'src/app.ts']),
    );
    expect(listed.truncated).toBe(false);

    const read = await workspace.readFile({ path: 'src/app.ts', startLine: 2, maxLines: 1 });
    expect(read.content).toBe('const answer = 42;');
    expect(read.startLine).toBe(2);
    expect(read.endLine).toBe(2);
    expect(read.truncated).toBe(true);
    expect(read.totalLines).toBe(4);

    const literal = await workspace.search({ query: 'answer' });
    expect(literal.matches).toEqual([
      { path: 'src/app.ts', line: 2, column: 7, text: 'const answer = 42;' },
    ]);

    const regex = await workspace.search({ query: 'line\\s+three', regex: true });
    expect(regex.matches[0]).toMatchObject({ path: 'src/app.ts', line: 3 });

    await workspace.deleteFile({ path: 'src/app.ts' });
    await expect(workspace.readFile({ path: 'src/app.ts' })).rejects.toMatchObject({
      code: 'not_found',
    });
  });

  it('prevents path traversal and symlink escapes', async () => {
    const workspace = await createLocalWorkspace(root);
    const outside = await makeTempWorkspace();
    try {
      await fs.writeFile(join(outside, 'secret.txt'), 'top secret');
      await expect(
        workspace.readFile({ path: '../secret.txt' }),
      ).rejects.toMatchObject({ code: 'forbidden' });
      await expect(
        workspace.writeFile({ path: '../escaped.txt', content: 'x' }),
      ).rejects.toMatchObject({ code: 'forbidden' });
      let symlinkCreated = false;
      try {
        await fs.symlink(outside, join(root, 'link'), 'junction');
        symlinkCreated = true;
      } catch {
        symlinkCreated = false;
      }
      if (symlinkCreated) {
        await expect(
          workspace.readFile({ path: 'link/secret.txt' }),
        ).rejects.toMatchObject({ code: 'forbidden' });
        await expect(
          workspace.writeFile({ path: 'link/new.txt', content: 'x' }),
        ).rejects.toMatchObject({ code: 'forbidden' });
      }
    } finally {
      await fs.rm(outside, { recursive: true, force: true });
    }
  });

  it('enforces write/read limits, overwrite protection and file-only delete', async () => {
    const workspace = await createLocalWorkspace(root);
    await expect(
      workspace.writeFile({ path: 'big.txt', content: 'a'.repeat(CODING_MAX_WRITE_BYTES + 1) }),
    ).rejects.toMatchObject({ code: 'limit_exceeded' });

    await workspace.writeFile({ path: 'file.txt', content: 'first' });
    await expect(
      workspace.writeFile({ path: 'file.txt', content: 'second', overwrite: false }),
    ).rejects.toMatchObject({ code: 'forbidden' });
    const overwritten = await workspace.writeFile({ path: 'file.txt', content: 'second' });
    expect(overwritten.created).toBe(false);

    await fs.mkdir(join(root, 'dir'));
    await expect(workspace.deleteFile({ path: 'dir' })).rejects.toMatchObject({
      code: 'forbidden',
    });

    await fs.writeFile(join(root, 'binary.bin'), Buffer.from([0, 1, 2, 3]));
    await expect(workspace.readFile({ path: 'binary.bin' })).rejects.toMatchObject({
      code: 'invalid',
    });

    await expect(workspace.search({ query: '[', regex: true })).rejects.toMatchObject({
      code: 'invalid',
    });
    await expect(workspace.listFiles({ maxResults: 0 })).rejects.toMatchObject({
      code: 'invalid',
    });
  });

  it('truncates search results at maxResults', async () => {
    const workspace = await createLocalWorkspace(root);
    await workspace.writeFile({
      path: 'many.txt',
      content: Array.from({ length: 10 }, () => 'match me').join('\n'),
    });
    const result = await workspace.search({ query: 'match', maxResults: 3 });
    expect(result.matches).toHaveLength(3);
    expect(result.truncated).toBe(true);
  });

  it('requires a configured absolute directory', async () => {
    await expect(createLocalWorkspace('')).rejects.toMatchObject({ code: 'not_configured' });
    await expect(createLocalWorkspace('relative/dir')).rejects.toMatchObject({ code: 'invalid' });
  });
});
