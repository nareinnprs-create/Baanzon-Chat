import type { CodingAgentToolResult } from './types';
import type { CodingWorkspace } from './workspace';
import type { CommandRunner } from './command';
import { buildScrubbedEnv, CODING_DEFAULT_OUTPUT_BYTES } from './command';
import { normalizeWorkspacePath } from './workspace';
import { CodingAgentError } from './types';

const GIT_TIMEOUT_MS = 30_000;
const MAX_COMMIT_FILES = 200;
const MAX_COMMIT_MESSAGE_LENGTH = 2000;
const MAX_PR_TITLE_LENGTH = 256;
const MAX_PR_BODY_LENGTH = 64 * 1024;
const MAX_PR_RESPONSE_BYTES = 1024 * 1024;
const PR_TIMEOUT_MS = 15_000;

const BRANCH_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,127}$/;
const REPO_SLUG_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

export function validateBranchName(value: unknown): string {
  if (typeof value !== 'string' || !BRANCH_NAME_PATTERN.test(value)) {
    throw new CodingAgentError('invalid', 'Invalid branch name');
  }
  if (
    value.startsWith('-') ||
    value.includes('..') ||
    value.includes('//') ||
    value.endsWith('/') ||
    value.endsWith('.') ||
    value.endsWith('.lock') ||
    value.includes('@{')
  ) {
    throw new CodingAgentError('invalid', 'Invalid branch name');
  }
  return value;
}

export function validateCommitMessage(value: unknown): string {
  if (typeof value !== 'string') {
    throw new CodingAgentError('invalid', 'Commit message must be a string');
  }
  const message = value.trim();
  if (
    message.length === 0 ||
    message.length > MAX_COMMIT_MESSAGE_LENGTH ||
    message.includes('\0')
  ) {
    throw new CodingAgentError('invalid', 'Commit message is empty or too long');
  }
  return message;
}

export function validateRepoSlug(value: unknown): string {
  if (typeof value !== 'string' || !REPO_SLUG_PATTERN.test(value) || value.includes('..')) {
    throw new CodingAgentError('invalid', 'Repository must be in "owner/repo" form');
  }
  return value;
}

export function parseGitHubRemote(remoteUrl: string): string | null {
  const trimmed = remoteUrl.trim();
  const https =
    /^https?:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/i.exec(trimmed);
  if (https) {
    return `${https[1]}/${https[2]}`;
  }
  const ssh = /^git@github\.com:([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?$/i.exec(trimmed);
  if (ssh) {
    return `${ssh[1]}/${ssh[2]}`;
  }
  return null;
}

async function runGit(
  workspace: CodingWorkspace,
  runner: CommandRunner,
  args: string[],
  timeoutMs = GIT_TIMEOUT_MS,
): Promise<{ stdout: string; stderr: string; exitCode: number | null; truncated: boolean }> {
  const result = await runner.run(['git', ...args], {
    cwd: workspace.root,
    timeoutMs,
    maxOutputBytes: CODING_DEFAULT_OUTPUT_BYTES,
    env: buildScrubbedEnv(),
  });
  if (result.timedOut) {
    throw new CodingAgentError('timeout', 'Git command timed out');
  }
  return {
    stdout: result.stdout,
    stderr: result.stderr,
    exitCode: result.exitCode,
    truncated: result.truncated,
  };
}

function assertGitSucceeded(
  result: { stdout: string; stderr: string; exitCode: number | null },
  fallback: string,
): void {
  if (result.exitCode !== 0) {
    const detail = (result.stderr || result.stdout).trim().slice(0, 500);
    throw new CodingAgentError('failed', detail || fallback);
  }
}

export interface GitStatusResult {
  branch: string | null;
  upstream: string | null;
  ahead: number;
  behind: number;
  clean: boolean;
  files: Array<{ status: string; path: string }>;
}

export function parseGitStatus(output: string): GitStatusResult {
  let branch: string | null = null;
  let upstream: string | null = null;
  let ahead = 0;
  let behind = 0;
  const files: Array<{ status: string; path: string }> = [];
  for (const line of output.split(/\r?\n/)) {
    if (line.startsWith('## ')) {
      const header = line.slice(3).trim();
      if (header.startsWith('No commits yet on ')) {
        branch = header.slice('No commits yet on '.length).trim();
        continue;
      }
      const [local, tracking] = header.split('...');
      branch = local?.trim() || null;
      if (tracking) {
        const match = /^([^\s[]+)(?:\s+\[(.+)\])?$/.exec(tracking.trim());
        upstream = match?.[1] ?? null;
        const details = match?.[2] ?? '';
        ahead = Number(/ahead (\d+)/.exec(details)?.[1] ?? 0);
        behind = Number(/behind (\d+)/.exec(details)?.[1] ?? 0);
      }
      continue;
    }
    if (line.length >= 4) {
      const status = line.slice(0, 2);
      const path = line.slice(3).trim();
      if (path) files.push({ status, path });
    }
  }
  return { branch, upstream, ahead, behind, clean: files.length === 0, files };
}

export async function gitStatus(
  workspace: CodingWorkspace,
  runner: CommandRunner,
): Promise<GitStatusResult & { raw: string }> {
  const result = await runGit(workspace, runner, ['status', '--porcelain=v1', '-b']);
  assertGitSucceeded(result, 'git status failed');
  return { ...parseGitStatus(result.stdout), raw: result.stdout };
}

export async function gitDiff(
  workspace: CodingWorkspace,
  runner: CommandRunner,
  input: { path?: string; staged?: boolean } = {},
): Promise<{ diff: string; staged: boolean; truncated: boolean }> {
  const args = ['diff'];
  if (input.staged === true) args.push('--cached');
  if (input.path !== undefined) {
    const path = normalizeWorkspacePath(input.path);
    args.push('--', path);
  }
  const result = await runGit(workspace, runner, args);
  assertGitSucceeded(result, 'git diff failed');
  return { diff: result.stdout, staged: input.staged === true, truncated: result.truncated };
}

export async function gitBranch(
  workspace: CodingWorkspace,
  runner: CommandRunner,
  input: { action: 'list' | 'current' | 'create'; name?: string },
): Promise<Record<string, unknown>> {
  if (input.action === 'list') {
    const result = await runGit(workspace, runner, [
      'branch',
      '--list',
      '--format=%(refname:short)',
    ]);
    assertGitSucceeded(result, 'git branch failed');
    return {
      branches: result.stdout
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean),
    };
  }
  if (input.action === 'current') {
    const result = await runGit(workspace, runner, ['branch', '--show-current']);
    assertGitSucceeded(result, 'git branch failed');
    return { branch: result.stdout.trim() || null };
  }
  if (input.action === 'create') {
    const name = validateBranchName(input.name);
    const result = await runGit(workspace, runner, ['switch', '-c', name]);
    assertGitSucceeded(result, 'git branch create failed');
    return { branch: name, created: true };
  }
  throw new CodingAgentError('invalid', 'Unsupported branch action');
}

export async function gitCommit(
  workspace: CodingWorkspace,
  runner: CommandRunner,
  input: { message: string; files: string[] },
): Promise<{ commit: string | null; files: string[]; output: string }> {
  const message = validateCommitMessage(input.message);
  if (
    !Array.isArray(input.files) ||
    input.files.length === 0 ||
    input.files.length > MAX_COMMIT_FILES
  ) {
    throw new CodingAgentError('invalid', 'At least one file is required to commit');
  }
  const files = [...new Set(input.files.map((file) => normalizeWorkspacePath(file)))];
  const add = await runGit(workspace, runner, ['add', '--', ...files]);
  assertGitSucceeded(add, 'git add failed');
  const commit = await runGit(workspace, runner, ['commit', '-m', message, '--', ...files]);
  assertGitSucceeded(commit, 'git commit failed');
  const rev = await runGit(workspace, runner, ['rev-parse', '--short', 'HEAD']);
  return {
    commit: rev.exitCode === 0 ? rev.stdout.trim() || null : null,
    files,
    output: `${commit.stdout}${commit.stderr}`.trim().slice(0, 4000),
  };
}

export interface GitHubPullRequestConfig {
  token?: string;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  apiBaseUrl?: string;
}

export async function createPullRequest({
  workspace,
  runner,
  input,
  config = {},
}: {
  workspace: CodingWorkspace;
  runner: CommandRunner;
  input: {
    title: string;
    head: string;
    base: string;
    body?: string;
    repo?: string;
    draft?: boolean;
  };
  config?: GitHubPullRequestConfig;
}): Promise<CodingAgentToolResult> {
  const env = config.env ?? process.env;
  const token = (config.token ?? env.GITHUB_TOKEN ?? '').trim();
  if (token.length === 0) {
    return {
      ok: false,
      code: 'not_configured',
      error: 'GITHUB_TOKEN is not configured for pull request creation',
    };
  }
  if (
    typeof input.title !== 'string' ||
    input.title.trim().length === 0 ||
    input.title.length > MAX_PR_TITLE_LENGTH
  ) {
    throw new CodingAgentError('invalid', 'Pull request title is invalid');
  }
  if (/[\0\r\n]/.test(input.title)) {
    throw new CodingAgentError('invalid', 'Pull request title contains control characters');
  }
  const head = validateBranchName(input.head);
  const base = validateBranchName(input.base);
  const body = input.body ?? '';
  if (typeof body !== 'string' || body.length > MAX_PR_BODY_LENGTH) {
    throw new CodingAgentError('invalid', 'Pull request body is invalid or too long');
  }
  let repo: string;
  if (input.repo !== undefined) {
    repo = validateRepoSlug(input.repo);
  } else {
    const remote = await runGit(workspace, runner, ['remote', 'get-url', 'origin']);
    if (remote.exitCode !== 0) {
      return {
        ok: false,
        code: 'not_configured',
        error: 'No GitHub "origin" remote is configured for this workspace',
      };
    }
    const parsed = parseGitHubRemote(remote.stdout);
    if (parsed == null) {
      return {
        ok: false,
        code: 'not_configured',
        error: 'Origin remote is not a github.com repository',
      };
    }
    repo = parsed;
  }
  const apiBase = (config.apiBaseUrl ?? 'https://api.github.com').replace(/\/+$/, '');
  const fetchImpl = config.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await fetchImpl(`${apiBase}/repos/${repo}/pulls`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
        'User-Agent': 'Baanzon-Coding-Agent',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      body: JSON.stringify({
        title: input.title.trim(),
        head,
        base,
        body,
        draft: input.draft === true,
      }),
      signal: AbortSignal.timeout(PR_TIMEOUT_MS),
    });
  } catch (error) {
    const name = error instanceof Error ? error.name : '';
    if (name === 'TimeoutError' || name === 'AbortError') {
      return { ok: false, code: 'timeout', error: 'GitHub pull request request timed out' };
    }
    return { ok: false, code: 'failed', error: 'GitHub pull request request failed' };
  }
  const text = (await response.text().catch(() => '')).slice(0, MAX_PR_RESPONSE_BYTES);
  let payload: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(text) as unknown;
    if (parsed != null && typeof parsed === 'object' && !Array.isArray(parsed)) {
      payload = parsed as Record<string, unknown>;
    }
  } catch {
    payload = {};
  }
  if (!response.ok) {
    const message =
      typeof payload.message === 'string'
        ? payload.message
        : `GitHub pull request creation failed (${response.status})`;
    return {
      ok: false,
      code: response.status === 422 ? 'invalid' : 'failed',
      status: response.status,
      error: message.slice(0, 500),
    };
  }
  return {
    ok: true,
    number: typeof payload.number === 'number' ? payload.number : null,
    url: typeof payload.html_url === 'string' ? payload.html_url : null,
    state: typeof payload.state === 'string' ? payload.state : null,
    title: typeof payload.title === 'string' ? payload.title : input.title.trim(),
    head,
    base,
    repo,
  };
}
