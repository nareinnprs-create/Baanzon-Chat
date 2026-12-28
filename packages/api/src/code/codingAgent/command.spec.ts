import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  buildScrubbedEnv,
  createLocalCommandRunner,
  detectTestRunner,
  parseCommandLine,
  runWorkspaceCommand,
  testScriptArgv,
  validateCommand,
} from './command';
import { createLocalWorkspace } from './workspace';
import { CodingAgentError } from './types';

jest.setTimeout(60_000);

describe('coding agent command policy', () => {
  let root: string;
  let workspace: Awaited<ReturnType<typeof createLocalWorkspace>>;

  beforeEach(async () => {
    root = await fs.mkdtemp(join(tmpdir(), 'coding-agent-cmd-'));
    workspace = await createLocalWorkspace(root);
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it('parses quoted argv without a shell and rejects shell operators', () => {
    expect(parseCommandLine('node -e "console.log(\'hi\')"')).toEqual([
      'node',
      '-e',
      "console.log('hi')",
    ]);
    expect(parseCommandLine("echo 'a b' c")).toEqual(['echo', 'a b', 'c']);
    for (const command of [
      'echo hi; rm -rf /',
      'echo hi && whoami',
      'cat file | grep x',
      'echo $(whoami)',
      'echo `whoami`',
      'echo hi > out.txt',
      'echo "unterminated',
    ]) {
      expect(() => parseCommandLine(command)).toThrow(CodingAgentError);
    }
  });

  it('blocks blocklisted, non-allowlisted and path-escaping commands', () => {
    expect(() => validateCommand(['rm', '-rf', '/'], root, '')).toThrow(
      expect.objectContaining({ code: 'blocked' }),
    );
    expect(() => validateCommand(['sudo', 'ls'], root, '')).toThrow(
      expect.objectContaining({ code: 'blocked' }),
    );
    expect(() => validateCommand(['curl', 'https://example.com'], root, '')).toThrow(
      expect.objectContaining({ code: 'blocked' }),
    );
    expect(() => validateCommand(['node', '../outside.js'], root, '')).toThrow(
      expect.objectContaining({ code: 'blocked' }),
    );
    expect(() => validateCommand(['node', 'C:/Windows/system32/x.js'], root, '')).toThrow(
      expect.objectContaining({ code: 'blocked' }),
    );
    expect(() => validateCommand(['node', '--no-preserve-root'], root, '')).toThrow(
      expect.objectContaining({ code: 'blocked' }),
    );
    expect(() => validateCommand(['node', '-v'], root, '../')).toThrow(CodingAgentError);
    expect(validateCommand(['node', '-v'], root, '')).toMatchObject({
      executable: 'node',
      cwd: root,
      args: ['-v'],
    });
  });

  it('scrubs secrets from the child environment', () => {
    const env = buildScrubbedEnv({
      PATH: '/usr/bin',
      GITHUB_TOKEN: 'ghp_secret',
      OPENAI_API_KEY: 'sk-secret',
      DATABASE_URL: 'postgres://secret',
      LANG: 'en_US.UTF-8',
    });
    expect(env.PATH).toBe('/usr/bin');
    expect(env.LANG).toBe('en_US.UTF-8');
    expect(env.GITHUB_TOKEN).toBeUndefined();
    expect(env.OPENAI_API_KEY).toBeUndefined();
    expect(env.DATABASE_URL).toBeUndefined();
    expect(env.GIT_TERMINAL_PROMPT).toBe('0');
  });

  it('runs an allowed command with real child_process and caps output', async () => {
    const runner = createLocalCommandRunner();
    const ok = await runWorkspaceCommand({
      workspace,
      runner,
      command: 'node -e "console.log(\'hello\')"',
    });
    expect(ok.exitCode).toBe(0);
    expect(ok.stdout.trim()).toBe('hello');
    expect(ok.timedOut).toBe(false);

    const capped = await runWorkspaceCommand({
      workspace,
      runner,
      command: 'node -e "console.log(\'x\'.repeat(200000))"',
      maxOutputBytes: 1000,
    });
    expect(capped.truncated).toBe(true);
    expect(Buffer.byteLength(capped.stdout, 'utf8')).toBeLessThanOrEqual(1000);

    const envResult = await runWorkspaceCommand({
      workspace,
      runner,
      command: 'node -e "console.log(process.env.GITHUB_TOKEN || \'none\')"',
    });
    expect(envResult.stdout.trim()).toBe('none');
  });

  it('times out a long-running command', async () => {
    const runner = createLocalCommandRunner();
    const result = await runWorkspaceCommand({
      workspace,
      runner,
      command: 'node -e "setTimeout(() => {}, 10000)"',
      timeoutMs: 150,
    });
    expect(result.timedOut).toBe(true);
    expect(result.exitCode).toBeNull();
    expect(result.stderr).toContain('timed out');
  });

  it('detects package manager and test scripts from package.json', async () => {
    await workspace.writeFile({
      path: 'package.json',
      content: JSON.stringify({
        scripts: { test: 'jest', 'test:unit': 'jest src', lint: 'eslint .', 'bad name': 'x' },
      }),
    });
    const npm = await detectTestRunner(workspace);
    expect(npm).toMatchObject({
      packageManager: 'npm',
      recommended: 'test',
      testScripts: ['test', 'test:unit', 'lint'],
      hasPackageJson: true,
    });
    expect(npm.scripts['bad name']).toBeUndefined();

    await fs.writeFile(join(root, 'pnpm-lock.yaml'), 'lockfileVersion: 9\n');
    const pnpm = await detectTestRunner(workspace);
    expect(pnpm.packageManager).toBe('pnpm');
    expect(testScriptArgv('pnpm', 'test:unit')).toEqual(['pnpm', 'run', 'test:unit']);
    expect(() => testScriptArgv('npm', 'test; rm -rf /')).toThrow(CodingAgentError);
  });

  it('reports no package.json gracefully', async () => {
    const detected = await detectTestRunner(workspace);
    expect(detected.hasPackageJson).toBe(false);
    expect(detected.recommended).toBeNull();
  });
});
