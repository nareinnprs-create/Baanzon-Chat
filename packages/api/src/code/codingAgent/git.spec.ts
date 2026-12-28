import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createPullRequest,
  gitBranch,
  gitCommit,
  gitDiff,
  gitStatus,
  parseGitHubRemote,
  parseGitStatus,
  validateBranchName,
  validateCommitMessage,
} from './git';
import { createLocalWorkspace } from './workspace';
import type { CommandRunner } from './command';
import { CodingAgentError } from './types';

function fakeRunner(outputs: Record<string, { stdout?: string; stderr?: string; exitCode?: number | null }>) {
  const calls: string[][] = [];
  const runner: CommandRunner = {
    async run(argv) {
      calls.push(argv);
      const key = argv.slice(1, 3).join(' ');
      const matched =
        outputs[key] ??
        outputs[argv.slice(1).join(' ')] ??
        outputs[argv[1]] ??
        { stdout: '', stderr: '', exitCode: 0 };
      return {
        stdout: matched.stdout ?? '',
        stderr: matched.stderr ?? '',
        exitCode: matched.exitCode ?? 0,
        timedOut: false,
        truncated: false,
        durationMs: 1,
      };
    },
  };
  return { runner, calls };
}

describe('coding agent git tools', () => {
  let root: string;
  let workspace: Awaited<ReturnType<typeof createLocalWorkspace>>;

  beforeEach(async () => {
    root = await fs.mkdtemp(join(tmpdir(), 'coding-agent-git-'));
    workspace = await createLocalWorkspace(root);
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it('parses git status porcelain output', () => {
    const parsed = parseGitStatus(
      [
        '## main...origin/main [ahead 2, behind 1]',
        ' M src/app.ts',
        '?? new-file.txt',
      ].join('\n'),
    );
    expect(parsed).toEqual({
      branch: 'main',
      upstream: 'origin/main',
      ahead: 2,
      behind: 1,
      clean: false,
      files: [
        { status: ' M', path: 'src/app.ts' },
        { status: '??', path: 'new-file.txt' },
      ],
    });
    expect(parseGitStatus('## No commits yet on trunk\n')).toMatchObject({
      branch: 'trunk',
      clean: true,
    });
  });

  it('runs safe git status/diff/branch/commit argv', async () => {
    const { runner, calls } = fakeRunner({
      'status --porcelain=v1': { stdout: '## main\n M file.txt\n' },
      'diff --': { stdout: 'diff --git a/file.txt b/file.txt\n' },
      'diff --cached': { stdout: 'diff --git a/file.txt b/file.txt\n' },
      'branch --list': { stdout: 'main\nfeature/x\n' },
      'switch -c': { stdout: 'Switched to a new branch\n' },
      'add --': { stdout: '' },
      commit: { stdout: '[main abc1234] message\n' },
      'rev-parse --short': { stdout: 'abc1234\n' },
    });

    const status = await gitStatus(workspace, runner);
    expect(status.branch).toBe('main');
    expect(status.files).toEqual([{ status: ' M', path: 'file.txt' }]);

    const diff = await gitDiff(workspace, runner, { path: 'file.txt', staged: true });
    expect(diff.diff).toContain('diff --git');
    expect(calls).toContainEqual(['git', 'diff', '--cached', '--', 'file.txt']);

    const branches = await gitBranch(workspace, runner, { action: 'list' });
    expect(branches.branches).toEqual(['main', 'feature/x']);
    const created = await gitBranch(workspace, runner, { action: 'create', name: 'feature/new' });
    expect(created).toEqual({ branch: 'feature/new', created: true });
    expect(calls).toContainEqual(['git', 'switch', '-c', 'feature/new']);

    const commit = await gitCommit(workspace, runner, {
      message: 'feat: bounded agent',
      files: ['file.txt', 'file.txt'],
    });
    expect(commit.commit).toBe('abc1234');
    expect(commit.files).toEqual(['file.txt']);
    expect(calls).toContainEqual(['git', 'add', '--', 'file.txt']);
    expect(calls).toContainEqual([
      'git',
      'commit',
      '-m',
      'feat: bounded agent',
      '--',
      'file.txt',
    ]);
    expect(calls.some((argv) => argv.includes('push') || argv.includes('--force'))).toBe(false);
  });

  it('rejects unsafe git inputs', async () => {
    const { runner } = fakeRunner({});
    for (const branch of ['-f', '--force', 'a..b', 'a//b', 'main/', 'x.lock', '']) {
      expect(() => validateBranchName(branch)).toThrow(CodingAgentError);
    }
    expect(() => validateCommitMessage('   ')).toThrow(CodingAgentError);
    await expect(
      gitDiff(workspace, runner, { path: '../outside' }),
    ).rejects.toMatchObject({ code: 'forbidden' });
    await expect(
      gitCommit(workspace, runner, { message: 'ok', files: [] }),
    ).rejects.toMatchObject({ code: 'invalid' });
    await expect(
      gitBranch(workspace, runner, { action: 'create', name: '--force' }),
    ).rejects.toMatchObject({ code: 'invalid' });
  });

  it('parses github remotes', () => {
    expect(parseGitHubRemote('https://github.com/acme/repo.git')).toBe('acme/repo');
    expect(parseGitHubRemote('git@github.com:acme/repo.git')).toBe('acme/repo');
    expect(parseGitHubRemote('https://gitlab.com/acme/repo.git')).toBeNull();
  });

  it('returns explicit not_configured when GITHUB_TOKEN is absent', async () => {
    const { runner } = fakeRunner({});
    const result = await createPullRequest({
      workspace,
      runner,
      input: { title: 'Test', head: 'feature/x', base: 'main' },
      config: { env: {}, fetchImpl: jest.fn() as unknown as typeof fetch },
    });
    expect(result).toMatchObject({ ok: false, code: 'not_configured' });
  });

  it('creates a pull request via the GitHub REST API with mocked fetch', async () => {
    const { runner, calls } = fakeRunner({
      'remote get-url': { stdout: 'https://github.com/acme/repo.git\n' },
    });
    const fetchImpl = jest.fn(async () =>
      new Response(
        JSON.stringify({
          number: 12,
          html_url: 'https://github.com/acme/repo/pull/12',
          state: 'open',
          title: 'Add feature',
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    const result = await createPullRequest({
      workspace,
      runner,
      input: {
        title: 'Add feature',
        head: 'feature/x',
        base: 'main',
        body: 'Implements the thing',
      },
      config: {
        env: { GITHUB_TOKEN: 'ghp_test_token' },
        fetchImpl: fetchImpl as unknown as typeof fetch,
      },
    });
    expect(result).toMatchObject({
      ok: true,
      number: 12,
      url: 'https://github.com/acme/repo/pull/12',
      state: 'open',
      repo: 'acme/repo',
    });
    expect(calls).toContainEqual(['git', 'remote', 'get-url', 'origin']);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.github.com/repos/acme/repo/pulls');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer ghp_test_token');
    expect(JSON.parse(String(init.body))).toEqual({
      title: 'Add feature',
      head: 'feature/x',
      base: 'main',
      body: 'Implements the thing',
      draft: false,
    });
  });

  it('maps GitHub API failures and supports explicit repo slugs', async () => {
    const { runner, calls } = fakeRunner({});
    const fetchImpl = jest.fn(async () =>
      new Response(JSON.stringify({ message: 'Validation Failed' }), { status: 422 }),
    );
    const result = await createPullRequest({
      workspace,
      runner,
      input: { title: 'T', head: 'feature/x', base: 'main', repo: 'acme/other' },
      config: {
        token: 'ghp_test',
        fetchImpl: fetchImpl as unknown as typeof fetch,
      },
    });
    expect(result).toMatchObject({ ok: false, code: 'invalid', status: 422 });
    expect(calls).toEqual([]);
    await expect(
      createPullRequest({
        workspace,
        runner,
        input: { title: 'T', head: 'feature/x', base: 'main', repo: 'bad slug' },
        config: { token: 'ghp_test', fetchImpl: fetchImpl as unknown as typeof fetch },
      }),
    ).rejects.toMatchObject({ code: 'invalid' });
  });
});
