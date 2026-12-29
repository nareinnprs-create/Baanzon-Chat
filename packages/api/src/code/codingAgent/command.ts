import { spawn } from 'node:child_process';
import { existsSync, promises as fs, realpathSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve, sep } from 'node:path';
import type { CodingWorkspace } from './workspace';
import { normalizeWorkspacePath } from './workspace';
import { CodingAgentError } from './types';

export const CODING_MAX_COMMAND_LENGTH = 32 * 1024;
export const CODING_DEFAULT_COMMAND_TIMEOUT_MS = 30_000;
export const CODING_MAX_COMMAND_TIMEOUT_MS = 5 * 60_000;
export const CODING_DEFAULT_OUTPUT_BYTES = 256 * 1024;
export const CODING_MAX_OUTPUT_BYTES = 1024 * 1024;
export const CODING_MAX_TEST_OUTPUT_BYTES = 256 * 1024;

export const CODING_COMMAND_ALLOWLIST: readonly string[] = [
  'git',
  'node',
  'npm',
  'npx',
  'pnpm',
  'yarn',
  'bun',
  'python',
  'python3',
  'pytest',
  'ls',
  'cat',
  'echo',
  'grep',
  'rg',
  'find',
  'tsc',
  'jest',
  'vitest',
  'go',
  'cargo',
  'make',
  'head',
  'tail',
  'wc',
  'pwd',
];

export const CODING_COMMAND_BLOCKLIST: readonly string[] = [
  'sudo',
  'su',
  'doas',
  'shutdown',
  'reboot',
  'halt',
  'poweroff',
  'mkfs',
  'dd',
  'mount',
  'umount',
  'chown',
  'chmod',
  'chgrp',
  'kill',
  'pkill',
  'killall',
  'nc',
  'ncat',
  'netcat',
  'ssh',
  'scp',
  'sftp',
  'curl',
  'wget',
  'powershell',
  'pwsh',
  'cmd',
  'reg',
  'regedit',
  'format',
  'diskpart',
  'rm',
  'del',
  'erase',
  'rmdir',
  'rd',
  'shred',
  'truncate',
  'sh',
  'bash',
  'zsh',
  'dash',
  'eval',
  'exec',
];

const BLOCKED_ARG_PATTERNS: RegExp[] = [
  /(?:^|\s)-{0,2}(?:rf|fr)\s+\/(?:\s|$)/i,
  /--no-preserve-root/i,
  /(?:^|[\\/])\.\.(?:[\\/]|$)/,
];

const SCRUBBED_ENV_ALLOWLIST: readonly string[] = [
  'PATH',
  'Path',
  'PATHEXT',
  'SystemRoot',
  'SYSTEMROOT',
  'ComSpec',
  'COMSPEC',
  'HOME',
  'USERPROFILE',
  'TMP',
  'TEMP',
  'TMPDIR',
  'LANG',
  'LC_ALL',
  'TZ',
  'NODE_ENV',
  'TERM',
];

const SHELL_METACHARACTERS = new Set([
  ';',
  '|',
  '&',
  '<',
  '>',
  '`',
  '$',
  '(',
  ')',
  '{',
  '}',
  '\n',
  '\r',
  '\0',
]);

export interface CommandResult {
  stdout: string;
  stderr: string;
  exitCode: number | null;
  signal?: string;
  timedOut: boolean;
  truncated: boolean;
  durationMs: number;
}

export interface CommandRunOptions {
  cwd: string;
  timeoutMs?: number;
  maxOutputBytes?: number;
  signal?: AbortSignal;
  env?: Record<string, string | undefined>;
}

export interface CommandRunner {
  run(argv: string[], options: CommandRunOptions): Promise<CommandResult>;
}

export interface CommandPolicy {
  allowlist?: readonly string[];
  blocklist?: readonly string[];
}

/** Environment forwarded to child processes: no tokens, keys or connection strings. */
export function buildScrubbedEnv(
  source: Record<string, string | undefined> = process.env,
  extra: readonly string[] = [],
): Record<string, string> {
  const env: Record<string, string> = {};
  for (const key of [...SCRUBBED_ENV_ALLOWLIST, ...extra]) {
    const value = source[key];
    if (value !== undefined) env[key] = value;
  }
  env.NO_COLOR = '1';
  env.GIT_TERMINAL_PROMPT = '0';
  return env;
}

function truncateUtf8(value: string, maxBytes: number): string {
  if (maxBytes <= 0) return '';
  return Buffer.from(value, 'utf8').subarray(0, maxBytes).toString('utf8');
}

/** Splits a command line into argv without invoking a shell. */
export function parseCommandLine(command: unknown): string[] {
  if (typeof command !== 'string') {
    throw new CodingAgentError('invalid', 'Command must be a string');
  }
  if (command.length === 0 || command.length > CODING_MAX_COMMAND_LENGTH) {
    throw new CodingAgentError('invalid', 'Command is empty or too long');
  }
  if (/[\0\r\n]/.test(command)) {
    throw new CodingAgentError('invalid', 'Command contains control characters');
  }
  const argv: string[] = [];
  let current = '';
  let hasToken = false;
  let quote: '"' | "'" | null = null;
  for (let index = 0; index < command.length; index += 1) {
    const char = command[index];
    if (quote != null) {
      if (char === quote) {
        quote = null;
      } else if (char === '\\' && quote === '"' && index + 1 < command.length) {
        index += 1;
        current += command[index];
      } else {
        current += char;
      }
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      hasToken = true;
      continue;
    }
    if (SHELL_METACHARACTERS.has(char)) {
      throw new CodingAgentError('blocked', 'Shell operators are not allowed in commands');
    }
    if (char === '\\' && index + 1 < command.length) {
      index += 1;
      current += command[index];
      hasToken = true;
      continue;
    }
    if (/\s/.test(char)) {
      if (hasToken) {
        argv.push(current);
        current = '';
        hasToken = false;
      }
      continue;
    }
    current += char;
    hasToken = true;
  }
  if (quote != null) {
    throw new CodingAgentError('invalid', 'Command has an unterminated quote');
  }
  if (hasToken) argv.push(current);
  if (argv.length === 0) {
    throw new CodingAgentError('invalid', 'Command is empty');
  }
  return argv;
}

function validateArgument(arg: string, root: string): void {
  if (/[\0\r\n]/.test(arg)) {
    throw new CodingAgentError('invalid', 'Command argument contains control characters');
  }
  for (const pattern of BLOCKED_ARG_PATTERNS) {
    if (pattern.test(arg)) {
      throw new CodingAgentError('blocked', 'Command argument is blocked by policy');
    }
  }
  if (arg.startsWith('~')) {
    throw new CodingAgentError('blocked', 'Home-relative paths are not allowed');
  }
  if (!arg.startsWith('-') && (isAbsolute(arg) || /^[A-Za-z]:/.test(arg) || arg.startsWith('/'))) {
    const resolved = resolve(arg);
    const rel = resolved.slice(root.length);
    const inside = resolved === root || (resolved.startsWith(root) && /^[\\/]/.test(rel));
    if (!inside) {
      throw new CodingAgentError('blocked', 'Absolute paths outside the workspace are not allowed');
    }
  }
}

/** Validates argv against allow/block lists, path rules and resolves the cwd. */
export function validateCommand(
  argv: string[],
  workspaceRoot: string,
  cwdRelative: string,
  policy: CommandPolicy = {},
): { executable: string; cwd: string; args: string[] } {
  if (argv.length === 0) {
    throw new CodingAgentError('invalid', 'Command is empty');
  }
  const allowlist = policy.allowlist ?? CODING_COMMAND_ALLOWLIST;
  const blocklist = new Set(policy.blocklist ?? CODING_COMMAND_BLOCKLIST);
  const rawExecutable = argv[0];
  if (!/^[A-Za-z0-9._-]+$/.test(rawExecutable)) {
    throw new CodingAgentError('blocked', 'Executable must be a plain command name');
  }
  const executable = rawExecutable.toLowerCase();
  if (blocklist.has(executable)) {
    throw new CodingAgentError('blocked', `Command "${executable}" is blocked`);
  }
  if (!allowlist.some((allowed) => allowed.toLowerCase() === executable)) {
    throw new CodingAgentError('blocked', `Command "${executable}" is not in the allowlist`);
  }
  const cwd = resolve(workspaceRoot, cwdRelative === '' ? '.' : cwdRelative);
  const inside =
    cwd === workspaceRoot ||
    (cwd.startsWith(workspaceRoot) && /^[\\/]/.test(cwd.slice(workspaceRoot.length)));
  if (!inside) {
    throw new CodingAgentError('forbidden', 'Working directory escapes the workspace');
  }
  let realCwd: string;
  try {
    realCwd = realpathSync(cwd);
  } catch {
    throw new CodingAgentError('invalid', 'Working directory does not exist');
  }
  if (realCwd !== workspaceRoot && !realCwd.startsWith(workspaceRoot + sep)) {
    throw new CodingAgentError('forbidden', 'Working directory symlink escapes the workspace');
  }
  const args = argv.slice(1);
  for (const arg of args) {
    validateArgument(arg, workspaceRoot);
  }
  return { executable: rawExecutable, cwd, args };
}

function resolveSpawn(argv: string[]): string[] {
  const [executable, ...args] = argv;
  if (process.platform !== 'win32') return argv;
  const lower = executable.toLowerCase();
  if (lower === 'npm' || lower === 'npx') {
    const cliName = lower === 'npm' ? 'npm-cli.js' : 'npx-cli.js';
    const candidate = join(dirname(process.execPath), 'node_modules', 'npm', 'bin', cliName);
    if (existsSync(candidate)) {
      return [process.execPath, candidate, ...args];
    }
  }
  return argv;
}

/**
 * Default local runner: spawn without a shell, scrubbed env, timeout and output cap.
 * It is NOT an OS sandbox: the child runs with the API process's user privileges and
 * can read anything that user can read, so use the stateful bridge for real isolation.
 */
export function createLocalCommandRunner(): CommandRunner {
  return {
    run(argv, options) {
      return new Promise<CommandResult>((resolvePromise, rejectPromise) => {
        const timeoutMs = options.timeoutMs ?? CODING_DEFAULT_COMMAND_TIMEOUT_MS;
        const maxOutputBytes = options.maxOutputBytes ?? CODING_DEFAULT_OUTPUT_BYTES;
        const startedAt = Date.now();
        const spawnArgv = resolveSpawn(argv);
        let child;
        try {
          child = spawn(spawnArgv[0], spawnArgv.slice(1), {
            cwd: options.cwd,
            env: options.env ?? buildScrubbedEnv(),
            shell: false,
            windowsHide: true,
            stdio: ['ignore', 'pipe', 'pipe'],
          });
        } catch (error) {
          rejectPromise(
            new CodingAgentError(
              'failed',
              `Failed to start command: ${error instanceof Error ? error.message : 'unknown error'}`,
            ),
          );
          return;
        }
        const stdoutChunks: Buffer[] = [];
        const stderrChunks: Buffer[] = [];
        let stdoutBytes = 0;
        let stderrBytes = 0;
        let truncated = false;
        let timedOut = false;
        let aborted = false;
        let settled = false;
        let killTimer: NodeJS.Timeout | undefined;

        const kill = () => {
          if (child.killed) return;
          try {
            child.kill('SIGKILL');
          } catch {
            // Process already exited.
          }
          killTimer = setTimeout(() => {
            try {
              child.kill('SIGKILL');
            } catch {
              // Ignore.
            }
          }, 1000);
          killTimer.unref?.();
        };

        const timer = setTimeout(() => {
          timedOut = true;
          kill();
        }, timeoutMs);
        timer.unref?.();

        const onAbort = () => {
          aborted = true;
          kill();
        };
        if (options.signal) {
          if (options.signal.aborted) onAbort();
          else options.signal.addEventListener('abort', onAbort, { once: true });
        }

        const append = (chunk: Buffer, target: 'stdout' | 'stderr') => {
          const used = stdoutBytes + stderrBytes;
          const remaining = maxOutputBytes - used;
          if (remaining <= 0) {
            truncated = true;
            kill();
            return;
          }
          const slice = chunk.length > remaining ? chunk.subarray(0, remaining) : chunk;
          if (chunk.length > remaining) {
            truncated = true;
          }
          if (target === 'stdout') {
            stdoutChunks.push(slice);
            stdoutBytes += slice.length;
          } else {
            stderrChunks.push(slice);
            stderrBytes += slice.length;
          }
          if (truncated) kill();
        };

        child.stdout?.on('data', (chunk: Buffer) => append(chunk, 'stdout'));
        child.stderr?.on('data', (chunk: Buffer) => append(chunk, 'stderr'));

        const cleanup = () => {
          clearTimeout(timer);
          if (killTimer) clearTimeout(killTimer);
          options.signal?.removeEventListener('abort', onAbort);
        };

        child.on('error', (error) => {
          if (settled) return;
          settled = true;
          cleanup();
          rejectPromise(
            new CodingAgentError(
              'failed',
              `Failed to start command: ${error instanceof Error ? error.message : 'unknown error'}`,
            ),
          );
        });

        child.on('close', (code, signal) => {
          if (settled) return;
          settled = true;
          cleanup();
          if (aborted) {
            rejectPromise(new CodingAgentError('failed', 'Command was aborted'));
            return;
          }
          const stdout = truncateUtf8(Buffer.concat(stdoutChunks).toString('utf8'), maxOutputBytes);
          const stderrRaw = Buffer.concat(stderrChunks).toString('utf8');
          const stderr = truncateUtf8(
            stderrRaw,
            maxOutputBytes - Buffer.byteLength(stdout, 'utf8'),
          );
          resolvePromise({
            stdout,
            stderr:
              timedOut && stderr.length === 0 ? `Command timed out after ${timeoutMs}ms` : stderr,
            exitCode: code,
            ...(signal != null ? { signal } : {}),
            timedOut,
            truncated,
            durationMs: Date.now() - startedAt,
          });
        });
      });
    },
  };
}

export async function runWorkspaceArgv({
  workspace,
  runner,
  argv,
  cwd,
  timeoutMs,
  maxOutputBytes,
  signal,
  policy,
}: {
  workspace: CodingWorkspace;
  runner: CommandRunner;
  argv: string[];
  cwd?: string;
  timeoutMs?: number;
  maxOutputBytes?: number;
  signal?: AbortSignal;
  policy?: CommandPolicy;
}): Promise<CommandResult & { argv: string[] }> {
  const cwdRelative = cwd === undefined ? '' : normalizeWorkspacePath(cwd, true);
  if (timeoutMs !== undefined) {
    if (
      typeof timeoutMs !== 'number' ||
      !Number.isSafeInteger(timeoutMs) ||
      timeoutMs < 1 ||
      timeoutMs > CODING_MAX_COMMAND_TIMEOUT_MS
    ) {
      throw new CodingAgentError(
        'invalid',
        `timeoutMs must be between 1 and ${CODING_MAX_COMMAND_TIMEOUT_MS}`,
      );
    }
  }
  if (maxOutputBytes !== undefined) {
    if (
      typeof maxOutputBytes !== 'number' ||
      !Number.isSafeInteger(maxOutputBytes) ||
      maxOutputBytes < 1 ||
      maxOutputBytes > CODING_MAX_OUTPUT_BYTES
    ) {
      throw new CodingAgentError(
        'invalid',
        `maxOutputBytes must be between 1 and ${CODING_MAX_OUTPUT_BYTES}`,
      );
    }
  }
  const validated = validateCommand(argv, workspace.root, cwdRelative, policy);
  const result = await runner.run([validated.executable, ...validated.args], {
    cwd: validated.cwd,
    timeoutMs: timeoutMs ?? CODING_DEFAULT_COMMAND_TIMEOUT_MS,
    maxOutputBytes: maxOutputBytes ?? CODING_DEFAULT_OUTPUT_BYTES,
    signal,
    env: buildScrubbedEnv(),
  });
  return { ...result, argv };
}

export async function runWorkspaceCommand(
  params: Omit<Parameters<typeof runWorkspaceArgv>[0], 'argv'> & { command: string },
): Promise<CommandResult & { argv: string[] }> {
  const { command, ...rest } = params;
  return runWorkspaceArgv({ ...rest, argv: parseCommandLine(command) });
}

export type CodingPackageManager = 'npm' | 'pnpm' | 'yarn' | 'bun';

export interface DetectedTestRunner {
  packageManager: CodingPackageManager;
  scripts: Record<string, string>;
  recommended: string | null;
  testScripts: string[];
  hasPackageJson: boolean;
}

const SAFE_SCRIPT_NAME = /^[A-Za-z0-9:_-]{1,64}$/;
const TEST_SCRIPT_PRIORITY = [
  'test',
  'test:unit',
  'test:ci',
  'test:integration',
  'lint',
  'typecheck',
];

export async function detectTestRunner(workspace: CodingWorkspace): Promise<DetectedTestRunner> {
  let packageManager: CodingPackageManager = 'npm';
  const lockfiles: Array<[string, CodingPackageManager]> = [
    ['pnpm-lock.yaml', 'pnpm'],
    ['yarn.lock', 'yarn'],
    ['bun.lockb', 'bun'],
    ['bun.lock', 'bun'],
  ];
  for (const [lockfile, manager] of lockfiles) {
    try {
      await fs.access(join(workspace.root, lockfile));
      packageManager = manager;
      break;
    } catch {
      // Lockfile absent.
    }
  }
  let packageJson: Record<string, unknown> | null = null;
  try {
    const raw = await fs.readFile(join(workspace.root, 'package.json'), 'utf8');
    if (raw.length <= 512 * 1024) {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed != null && typeof parsed === 'object' && !Array.isArray(parsed)) {
        packageJson = parsed as Record<string, unknown>;
      }
    }
  } catch {
    packageJson = null;
  }
  if (packageJson == null) {
    return {
      packageManager,
      scripts: {},
      recommended: null,
      testScripts: [],
      hasPackageJson: false,
    };
  }
  const rawScripts = packageJson.scripts;
  const scripts: Record<string, string> = {};
  if (rawScripts != null && typeof rawScripts === 'object' && !Array.isArray(rawScripts)) {
    for (const [name, value] of Object.entries(rawScripts as Record<string, unknown>)) {
      if (SAFE_SCRIPT_NAME.test(name) && typeof value === 'string') {
        scripts[name] = value;
      }
    }
  }
  const testScripts = Object.keys(scripts).filter((name) =>
    /^(test|lint|typecheck|e2e|vitest|jest)(:|$)/.test(name),
  );
  const recommended =
    TEST_SCRIPT_PRIORITY.find((name) => name in scripts) ?? testScripts[0] ?? null;
  return { packageManager, scripts, recommended, testScripts, hasPackageJson: true };
}

export function testScriptArgv(packageManager: CodingPackageManager, script: string): string[] {
  if (!SAFE_SCRIPT_NAME.test(script)) {
    throw new CodingAgentError('invalid', 'Invalid test script name');
  }
  return [packageManager, 'run', script];
}
