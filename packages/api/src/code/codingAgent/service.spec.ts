import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promises as fs } from 'node:fs';
import type { CodingEnvironmentBridge, CodingEnvironmentSession } from './environmentBridge';
import type { CommandRunner } from './command';
import { createCodingAgentService, resolveCodingAgentSettings } from './service';
import { createLocalCommandRunner } from './command';

jest.setTimeout(60_000);

describe('coding agent service', () => {
  let root: string;

  beforeEach(async () => {
    root = await fs.mkdtemp(join(tmpdir(), 'coding-agent-svc-'));
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it('resolves settings from environment variables', () => {
    expect(resolveCodingAgentSettings({})).toEqual({
      enabled: false,
      workspaceDir: null,
      maxSteps: 25,
    });
    expect(
      resolveCodingAgentSettings({
        CODING_AGENT_WORKSPACE_DIR: root,
        CODING_AGENT_MAX_STEPS: '10',
      }),
    ).toEqual({ enabled: true, workspaceDir: root, maxSteps: 10 });
    expect(
      resolveCodingAgentSettings({
        CODING_AGENT_WORKSPACE_DIR: root,
        CODING_AGENT_ENABLED: 'false',
      }).enabled,
    ).toBe(false);
  });

  it('reports status and exposes tool definitions with approval flags', async () => {
    const service = createCodingAgentService({ workspaceDir: root });
    const status = await service.getStatus();
    expect(status.enabled).toBe(true);
    expect(status.workspaceConfigured).toBe(true);
    expect(status.tools.map((tool) => tool.name)).toContain('coding_read_file');
    expect(status.approvalRequiredTools).toEqual(
      expect.arrayContaining([
        'coding_write_file',
        'coding_delete_file',
        'coding_run_command',
        'coding_git_commit',
        'coding_create_pr',
        'coding_run_tests',
      ]),
    );
    expect(status.approvalRequiredTools).not.toContain('coding_read_file');

    const unconfigured = createCodingAgentService({ workspaceDir: null });
    expect((await unconfigured.getStatus()).enabled).toBe(false);
    await expect(
      unconfigured.executeTool({ name: 'coding_list_files', input: {} }),
    ).resolves.toMatchObject({ ok: false, code: 'not_configured' });
  });

  it('gates write/delete/run/commit/PR tools behind explicit approval', async () => {
    const service = createCodingAgentService({ workspaceDir: root });
    const deniedWrite = await service.executeTool({
      name: 'coding_write_file',
      input: { path: 'a.txt', content: 'hello' },
    });
    expect(deniedWrite).toMatchObject({ ok: false, code: 'approval_required' });

    const written = await service.executeTool({
      name: 'coding_write_file',
      input: { path: 'a.txt', content: 'hello' },
      approved: true,
    });
    expect(written).toMatchObject({ ok: true, path: 'a.txt', bytesWritten: 5 });

    const read = await service.executeTool({ name: 'coding_read_file', input: { path: 'a.txt' } });
    expect(read).toMatchObject({ ok: true, content: 'hello' });

    const deniedCommand = await service.executeTool({
      name: 'coding_run_command',
      input: { command: 'node -v' },
    });
    expect(deniedCommand).toMatchObject({ ok: false, code: 'approval_required' });

    const deniedDelete = await service.executeTool({
      name: 'coding_delete_file',
      input: { path: 'a.txt' },
    });
    expect(deniedDelete).toMatchObject({ ok: false, code: 'approval_required' });
    const deleted = await service.executeTool({
      name: 'coding_delete_file',
      input: { path: 'a.txt' },
      approved: true,
    });
    expect(deleted).toMatchObject({ ok: true, deleted: true });

    const deniedPr = await service.executeTool({
      name: 'coding_create_pr',
      input: { title: 't', head: 'feature/x', base: 'main' },
    });
    expect(deniedPr).toMatchObject({ ok: false, code: 'approval_required' });
  });

  it('executes commands and tests with bounded output and error mapping', async () => {
    const service = createCodingAgentService({ workspaceDir: root });
    const ok = await service.executeTool({
      name: 'coding_run_command',
      input: { command: 'node -e "console.log(1 + 1)"' },
      approved: true,
    });
    expect(ok).toMatchObject({ ok: true, exitCode: 0, environment: 'local' });
    expect(String(ok.stdout).trim()).toBe('2');

    const blocked = await service.executeTool({
      name: 'coding_run_command',
      input: { command: 'rm -rf /' },
      approved: true,
    });
    expect(blocked).toMatchObject({ ok: false, code: 'blocked' });

    const unknown = await service.executeTool({ name: 'coding_nope', input: {} });
    expect(unknown).toMatchObject({ ok: false, code: 'not_found' });

    const noPackage = await service.executeTool({
      name: 'coding_run_tests',
      input: {},
      approved: true,
    });
    expect(noPackage).toMatchObject({ ok: false, code: 'not_configured' });

    await fs.writeFile(
      join(root, 'package.json'),
      JSON.stringify({ scripts: { test: 'node -e "process.exit(0)"' } }),
    );
    const detected = await service.executeTool({ name: 'coding_detect_tests', input: {} });
    expect(detected).toMatchObject({ ok: true, recommended: 'test', packageManager: 'npm' });

    const missingScript = await service.executeTool({
      name: 'coding_run_tests',
      input: { script: 'does-not-exist' },
      approved: true,
    });
    expect(missingScript).toMatchObject({ ok: false, code: 'not_found' });

    const ranTests = await service.executeTool({
      name: 'coding_run_tests',
      input: { script: 'test' },
      approved: true,
    });
    expect(ranTests).toMatchObject({ ok: true, script: 'test', command: 'npm run test' });
    expect(ranTests.exitCode).toBe(0);
  });

  it('runs tasks sequentially with trace, per-step approval and step limits', async () => {
    const service = createCodingAgentService({ workspaceDir: root, maxSteps: 3 });
    const task = await service.runTask({
      approved: true,
      steps: [
        { tool: 'coding_write_file', input: { path: 'b.txt', content: 'two' } },
        { tool: 'coding_read_file', input: { path: 'b.txt' } },
        { tool: 'coding_run_command', input: { command: 'node -e "console.log(\'ok\')"' } },
      ],
    });
    expect(task.ok).toBe(true);
    expect(task.environment).toEqual({ mode: 'local', fallback: false });
    expect(task.steps.map((step) => step.ok)).toEqual([true, true, true]);
    expect(task.trace).toHaveLength(3);
    expect(task.trace[2]).toMatchObject({ index: 2, tool: 'coding_run_command', ok: true });

    const mixed = await service.runTask({
      steps: [
        { tool: 'coding_write_file', input: { path: 'c.txt', content: 'x' } },
        { tool: 'coding_read_file', input: { path: 'c.txt' }, approved: true },
      ],
    });
    expect(mixed.ok).toBe(false);
    expect(mixed.steps[0].result.code).toBe('approval_required');
    expect(mixed.steps[1].ok).toBe(false);

    await expect(
      service.runTask({
        steps: Array.from({ length: 4 }, () => ({ tool: 'coding_list_files', input: {} })),
      }),
    ).rejects.toMatchObject({ code: 'invalid' });
    await expect(service.runTask({ steps: [] })).rejects.toMatchObject({ code: 'invalid' });
  });

  it('uses the stateful environment bridge when configured and closes the session', async () => {
    await fs.mkdir(join(root, 'src'));
    const exec = jest.fn(async (_command: string, _options?: { cwd?: string }) => ({
      stdout: 'remote output\n',
      stderr: '',
      exitCode: 0,
      timedOut: false,
      truncated: false,
      durationMs: 3,
    }));
    const close = jest.fn(async () => undefined);
    const session: CodingEnvironmentSession = { id: 'sess-1', exec, close };
    const bridge: CodingEnvironmentBridge = {
      create: jest.fn(async () => session),
    };
    const service = createCodingAgentService({ workspaceDir: root, bridge });
    const result = await service.executeTool({
      name: 'coding_run_command',
      input: { command: 'node -e "console.log(1)"', cwd: 'src' },
      approved: true,
    });
    expect(result).toMatchObject({ ok: true, environment: 'stateful', stdout: 'remote output\n' });
    expect(exec).toHaveBeenCalledTimes(1);
    expect(exec.mock.calls[0][0]).toBe("'node' '-e' 'console.log(1)'");
    expect(exec.mock.calls[0][1]).toMatchObject({ cwd: 'src' });
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('falls back to the local workspace when bridge session creation fails', async () => {
    const bridge: CodingEnvironmentBridge = {
      create: jest.fn(async () => {
        throw new Error('worker offline');
      }),
    };
    const service = createCodingAgentService({ workspaceDir: root, bridge });
    const task = await service.runTask({
      approved: true,
      steps: [{ tool: 'coding_run_command', input: { command: 'node -e "console.log(1)"' } }],
    });
    expect(task.ok).toBe(true);
    expect(task.environment).toEqual({ mode: 'local', fallback: true });
    expect(String(task.steps[0].result.stdout).trim()).toBe('1');
  });

  it('routes git tools through the injected runner', async () => {
    const calls: string[][] = [];
    const runner: CommandRunner = {
      async run(argv) {
        calls.push(argv);
        if (argv[1] === 'status') {
          return {
            stdout: '## main\n M a.txt\n',
            stderr: '',
            exitCode: 0,
            timedOut: false,
            truncated: false,
            durationMs: 1,
          };
        }
        if (argv[1] === 'diff') {
          return {
            stdout: 'diff-body',
            stderr: '',
            exitCode: 0,
            timedOut: false,
            truncated: false,
            durationMs: 1,
          };
        }
        return {
          stdout: 'ok',
          stderr: '',
          exitCode: 0,
          timedOut: false,
          truncated: false,
          durationMs: 1,
        };
      },
    };
    const service = createCodingAgentService({
      workspaceDir: root,
      runner: runner ?? createLocalCommandRunner(),
      github: { env: {}, fetchImpl: jest.fn() as unknown as typeof fetch },
    });
    expect(await service.executeTool({ name: 'coding_git_status', input: {} })).toMatchObject({
      ok: true,
      branch: 'main',
    });
    expect(
      await service.executeTool({ name: 'coding_git_diff', input: { path: 'a.txt' } }),
    ).toMatchObject({ ok: true, diff: 'diff-body' });
    expect(
      await service.executeTool({
        name: 'coding_git_commit',
        input: { message: 'msg', files: ['a.txt'] },
      }),
    ).toMatchObject({ ok: false, code: 'approval_required' });
    const pr = await service.executeTool({
      name: 'coding_create_pr',
      input: { title: 't', head: 'feature/x', base: 'main', repo: 'acme/repo' },
      approved: true,
    });
    expect(pr).toMatchObject({ ok: false, code: 'not_configured' });
    expect(calls.some((argv) => argv.includes('--force'))).toBe(false);
  });
});
