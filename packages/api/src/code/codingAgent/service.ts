import { basename } from 'node:path';
import type {
  CodingAgentTaskResult,
  CodingAgentTaskStep,
  CodingAgentToolName,
  CodingAgentToolResult,
  CodingAgentTraceEntry,
} from './types';
import type { CodingEnvironmentBridge, CodingEnvironmentSession } from './environmentBridge';
import type { CommandPolicy, CommandRunner } from './command';
import type { GitHubPullRequestConfig } from './git';
import type { CodingWorkspace } from './workspace';
import {
  CODING_DEFAULT_COMMAND_TIMEOUT_MS,
  CODING_DEFAULT_OUTPUT_BYTES,
  CODING_MAX_TEST_OUTPUT_BYTES,
  CODING_MAX_OUTPUT_BYTES,
  createLocalCommandRunner,
  detectTestRunner,
  parseCommandLine,
  runWorkspaceArgv,
  runWorkspaceCommand,
  testScriptArgv,
  validateCommand,
} from './command';
import {
  CODING_AGENT_TOOL_NAME_LIST,
  isCodingAgentToolName,
  requiresCodingAgentApproval,
} from './types';
import { createPullRequest, gitBranch, gitCommit, gitDiff, gitStatus } from './git';
import { createLocalWorkspace, normalizeWorkspacePath } from './workspace';
import { getCodingAgentToolDefinitions } from './toolDefinitions';
import { CodingAgentError } from './types';

const DEFAULT_MAX_STEPS = 25;
const MAX_STEPS_LIMIT = 50;
const MAX_TEST_TIMEOUT_MS = 5 * 60_000;
const DEFAULT_TEST_TIMEOUT_MS = 120_000;

export interface CodingAgentSettings {
  enabled: boolean;
  workspaceDir: string | null;
  maxSteps: number;
}

export function resolveCodingAgentSettings(
  env: Record<string, string | undefined> = process.env,
): CodingAgentSettings {
  const workspaceDir = env.CODING_AGENT_WORKSPACE_DIR?.trim() || null;
  const rawMaxSteps = Number(env.CODING_AGENT_MAX_STEPS);
  const maxSteps =
    Number.isSafeInteger(rawMaxSteps) && rawMaxSteps > 0
      ? Math.min(rawMaxSteps, MAX_STEPS_LIMIT)
      : DEFAULT_MAX_STEPS;
  return {
    enabled: workspaceDir != null && env.CODING_AGENT_ENABLED !== 'false',
    workspaceDir,
    maxSteps,
  };
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'"'"'`)}'`;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

export interface CreateCodingAgentServiceOptions {
  workspaceDir?: string | null;
  workspace?: CodingWorkspace;
  runner?: CommandRunner;
  bridge?: CodingEnvironmentBridge | null;
  bridgeFactory?:
    | (() => Promise<CodingEnvironmentBridge | null> | CodingEnvironmentBridge | null)
    | null;
  github?: GitHubPullRequestConfig;
  commandPolicy?: CommandPolicy;
  maxSteps?: number;
}

export interface CodingAgentService {
  getStatus(): Promise<{
    enabled: boolean;
    workspaceConfigured: boolean;
    workspaceName: string | null;
    tools: ReturnType<typeof getCodingAgentToolDefinitions>;
    approvalRequiredTools: string[];
  }>;
  executeTool(input: {
    name: string;
    input?: Record<string, unknown>;
    approved?: boolean;
    userId?: string;
    signal?: AbortSignal;
  }): Promise<CodingAgentToolResult>;
  runTask(input: {
    steps: CodingAgentTaskStep[];
    approved?: boolean;
    userId?: string;
    signal?: AbortSignal;
  }): Promise<CodingAgentTaskResult>;
}

export function createCodingAgentService(
  options: CreateCodingAgentServiceOptions = {},
): CodingAgentService {
  const settings = resolveCodingAgentSettings();
  const workspaceDir = options.workspaceDir ?? settings.workspaceDir;
  const runner = options.runner ?? createLocalCommandRunner();
  const maxSteps = Math.min(
    options.maxSteps ?? settings.maxSteps ?? DEFAULT_MAX_STEPS,
    MAX_STEPS_LIMIT,
  );
  let workspacePromise: Promise<CodingWorkspace> | null = options.workspace
    ? Promise.resolve(options.workspace)
    : null;

  async function getWorkspace(): Promise<CodingWorkspace> {
    if (options.workspace) return options.workspace;
    if (workspaceDir == null || workspaceDir.trim().length === 0) {
      throw new CodingAgentError(
        'not_configured',
        'Coding agent workspace is not configured (set CODING_AGENT_WORKSPACE_DIR)',
      );
    }
    if (workspacePromise == null) {
      workspacePromise = createLocalWorkspace(workspaceDir);
    }
    try {
      return await workspacePromise;
    } catch (error) {
      workspacePromise = null;
      if (error instanceof CodingAgentError) throw error;
      throw new CodingAgentError(
        'not_configured',
        `Coding agent workspace is unavailable: ${error instanceof Error ? error.message : 'unknown error'}`,
      );
    }
  }

  async function openBridgeSession(signal?: AbortSignal): Promise<{
    session: CodingEnvironmentSession | null;
    fallback: boolean;
  }> {
    let bridge: CodingEnvironmentBridge | null = options.bridge ?? null;
    if (bridge == null && options.bridgeFactory != null) {
      try {
        bridge = await options.bridgeFactory();
      } catch {
        return { session: null, fallback: true };
      }
    }
    if (bridge == null) return { session: null, fallback: false };
    try {
      const session = await bridge.create({ signal });
      return { session, fallback: false };
    } catch {
      return { session: null, fallback: true };
    }
  }

  async function runCommandWithSession({
    workspace,
    session,
    command,
    argv,
    cwd,
    timeoutMs,
    maxOutputBytes,
    signal,
  }: {
    workspace: CodingWorkspace;
    session: CodingEnvironmentSession | null;
    command?: string;
    argv?: string[];
    cwd?: string;
    timeoutMs?: number;
    maxOutputBytes?: number;
    signal?: AbortSignal;
  }): Promise<Record<string, unknown>> {
    const parsedArgv = argv ?? parseCommandLine(command);
    const cwdRelative = cwd === undefined ? '' : normalizeWorkspacePath(cwd, true);
    const validated = validateCommand(
      parsedArgv,
      workspace.root,
      cwdRelative,
      options.commandPolicy,
    );
    const effectiveTimeout = timeoutMs ?? CODING_DEFAULT_COMMAND_TIMEOUT_MS;
    if (
      typeof effectiveTimeout !== 'number' ||
      !Number.isSafeInteger(effectiveTimeout) ||
      effectiveTimeout < 1 ||
      effectiveTimeout > MAX_TEST_TIMEOUT_MS
    ) {
      throw new CodingAgentError('invalid', 'timeoutMs is out of range');
    }
    if (maxOutputBytes !== undefined && maxOutputBytes !== CODING_MAX_OUTPUT_BYTES) {
      // Bounds are enforced by runWorkspaceArgv; reject out-of-range values early.
      if (
        typeof maxOutputBytes !== 'number' ||
        !Number.isSafeInteger(maxOutputBytes) ||
        maxOutputBytes < 1 ||
        maxOutputBytes > CODING_MAX_OUTPUT_BYTES
      ) {
        throw new CodingAgentError('invalid', 'maxOutputBytes is out of range');
      }
    }
    const outputCap = maxOutputBytes ?? CODING_DEFAULT_OUTPUT_BYTES;
    if (session != null) {
      const remoteCommand = [validated.executable, ...validated.args].map(shellQuote).join(' ');
      const result = await session.exec(remoteCommand, {
        cwd: cwdRelative === '' ? undefined : cwdRelative,
        timeoutMs: effectiveTimeout,
        maxOutputBytes: outputCap,
        signal,
      });
      return {
        ...result,
        argv: [validated.executable, ...validated.args],
        environment: 'stateful',
      };
    }
    const result = await runWorkspaceArgv({
      workspace,
      runner,
      argv: [validated.executable, ...validated.args],
      cwd: cwdRelative,
      timeoutMs: effectiveTimeout,
      maxOutputBytes: outputCap,
      signal,
      policy: options.commandPolicy,
    });
    return { ...result, environment: 'local' };
  }

  async function executeToolInternal({
    name,
    input = {},
    approved,
    session,
    signal,
  }: {
    name: string;
    input?: Record<string, unknown>;
    approved?: boolean;
    session: CodingEnvironmentSession | null;
    signal?: AbortSignal;
  }): Promise<CodingAgentToolResult> {
    if (!isCodingAgentToolName(name)) {
      return { ok: false, code: 'not_found', error: `Unknown coding agent tool: ${name}` };
    }
    if (!isPlainObject(input)) {
      return { ok: false, tool: name, code: 'invalid', error: 'Tool input must be an object' };
    }
    if (requiresCodingAgentApproval(name) && approved !== true) {
      return {
        ok: false,
        tool: name,
        code: 'approval_required',
        error: `Tool "${name}" requires explicit approval before it can run`,
      };
    }
    const tool: CodingAgentToolName = name;
    try {
      const workspace = await getWorkspace();
      switch (tool) {
        case 'coding_list_files': {
          const result = await workspace.listFiles({
            path: input.path as string | undefined,
            maxResults: input.maxResults as number | undefined,
          });
          return { ok: true, tool, ...result };
        }
        case 'coding_read_file': {
          const result = await workspace.readFile({
            path: input.path as string,
            startLine: input.startLine as number | undefined,
            maxLines: input.maxLines as number | undefined,
          });
          return { ok: true, tool, ...result };
        }
        case 'coding_write_file': {
          const result = await workspace.writeFile({
            path: input.path as string,
            content: input.content as string,
            overwrite: input.overwrite as boolean | undefined,
          });
          return { ok: true, tool, ...result };
        }
        case 'coding_delete_file': {
          const result = await workspace.deleteFile({ path: input.path as string });
          return { ok: true, tool, ...result };
        }
        case 'coding_search': {
          const result = await workspace.search({
            query: input.query as string,
            path: input.path as string | undefined,
            regex: input.regex as boolean | undefined,
            maxResults: input.maxResults as number | undefined,
          });
          return { ok: true, tool, ...result };
        }
        case 'coding_run_command': {
          const result = await runCommandWithSession({
            workspace,
            session,
            command: input.command as string,
            cwd: input.cwd as string | undefined,
            timeoutMs: input.timeoutMs as number | undefined,
            maxOutputBytes: input.maxOutputBytes as number | undefined,
            signal,
          });
          return { ok: true, tool, ...result };
        }
        case 'coding_git_status': {
          const result = await gitStatus(workspace, runner);
          return { ok: true, tool, ...result };
        }
        case 'coding_git_diff': {
          const result = await gitDiff(workspace, runner, {
            path: input.path as string | undefined,
            staged: input.staged === true,
          });
          return { ok: true, tool, ...result };
        }
        case 'coding_git_branch': {
          const action = input.action;
          if (action !== 'list' && action !== 'current' && action !== 'create') {
            throw new CodingAgentError('invalid', 'action must be list, current or create');
          }
          const result = await gitBranch(workspace, runner, {
            action,
            name: input.name as string | undefined,
          });
          return { ok: true, tool, ...result };
        }
        case 'coding_git_commit': {
          const result = await gitCommit(workspace, runner, {
            message: input.message as string,
            files: input.files as string[],
          });
          return { ok: true, tool, ...result };
        }
        case 'coding_create_pr': {
          const result = await createPullRequest({
            workspace,
            runner,
            input: {
              title: input.title as string,
              head: input.head as string,
              base: input.base as string,
              body: input.body as string | undefined,
              repo: input.repo as string | undefined,
              draft: input.draft === true,
            },
            config: options.github,
          });
          return { ...result, tool };
        }
        case 'coding_detect_tests': {
          const detected = await detectTestRunner(workspace);
          return { ok: true, tool, ...detected };
        }
        case 'coding_run_tests': {
          const detected = await detectTestRunner(workspace);
          if (!detected.hasPackageJson) {
            throw new CodingAgentError('not_configured', 'No package.json found in the workspace');
          }
          const requested =
            input.script === undefined ? (detected.recommended ?? 'test') : String(input.script);
          if (!(requested in detected.scripts)) {
            throw new CodingAgentError(
              'not_found',
              `Script "${requested}" is not defined in package.json`,
            );
          }
          const argv = testScriptArgv(detected.packageManager, requested);
          const timeoutMs =
            input.timeoutMs === undefined ? DEFAULT_TEST_TIMEOUT_MS : (input.timeoutMs as number);
          if (
            typeof timeoutMs !== 'number' ||
            !Number.isSafeInteger(timeoutMs) ||
            timeoutMs < 1 ||
            timeoutMs > MAX_TEST_TIMEOUT_MS
          ) {
            throw new CodingAgentError('invalid', 'timeoutMs is out of range');
          }
          const result = await runCommandWithSession({
            workspace,
            session,
            argv,
            timeoutMs,
            maxOutputBytes: CODING_MAX_TEST_OUTPUT_BYTES,
            signal,
          });
          return {
            ok: true,
            tool,
            packageManager: detected.packageManager,
            script: requested,
            command: `${detected.packageManager} run ${requested}`,
            ...result,
          };
        }
        default:
          return { ok: false, tool, code: 'not_found', error: `Unsupported tool: ${tool}` };
      }
    } catch (error) {
      if (error instanceof CodingAgentError) {
        return {
          ok: false,
          tool,
          code: error.code,
          error: error.message,
          ...(error.details ? { details: error.details } : {}),
        };
      }
      return {
        ok: false,
        tool,
        code: 'failed',
        error: error instanceof Error ? error.message.slice(0, 500) : 'Coding agent tool failed',
      };
    }
  }

  return {
    async getStatus() {
      const hasWorkspace =
        options.workspace != null || (workspaceDir != null && workspaceDir.trim().length > 0);
      let workspaceName: string | null = null;
      if (hasWorkspace) {
        try {
          workspaceName = basename((await getWorkspace()).root);
        } catch {
          workspaceName = null;
        }
      }
      const tools = getCodingAgentToolDefinitions();
      return {
        enabled: hasWorkspace && workspaceName != null,
        workspaceConfigured: hasWorkspace,
        workspaceName,
        tools,
        approvalRequiredTools: tools
          .filter((tool) => tool.requiresApproval)
          .map((tool) => tool.name),
      };
    },

    async executeTool({ name, input, approved, signal }) {
      const needsSession = name === 'coding_run_command' || name === 'coding_run_tests';
      if (!needsSession) {
        return executeToolInternal({ name, input, approved, session: null, signal });
      }
      const bridgeState = await openBridgeSession(signal);
      const session = bridgeState.session;
      try {
        return await executeToolInternal({
          name,
          input,
          approved,
          session,
          signal,
        });
      } finally {
        if (session != null) {
          await session.close().catch(() => undefined);
        }
      }
    },

    async runTask({ steps, approved, signal }) {
      if (!Array.isArray(steps) || steps.length === 0) {
        throw new CodingAgentError('invalid', 'At least one step is required');
      }
      if (steps.length > maxSteps) {
        throw new CodingAgentError('invalid', `A task may contain at most ${maxSteps} steps`);
      }
      const normalizedSteps: CodingAgentTaskStep[] = steps.map((step, index) => {
        if (!isPlainObject(step) || typeof step.tool !== 'string') {
          throw new CodingAgentError('invalid', `Step ${index} is invalid`);
        }
        if (step.input !== undefined && !isPlainObject(step.input)) {
          throw new CodingAgentError('invalid', `Step ${index} input must be an object`);
        }
        return {
          tool: step.tool,
          input: (step.input as Record<string, unknown> | undefined) ?? {},
          ...(typeof step.approved === 'boolean' ? { approved: step.approved } : {}),
        };
      });
      const needsSession = normalizedSteps.some(
        (step) => step.tool === 'coding_run_command' || step.tool === 'coding_run_tests',
      );
      const bridgeState = needsSession
        ? await openBridgeSession(signal)
        : { session: null, fallback: false };
      const session = bridgeState.session;
      const results: CodingAgentTaskResult['steps'] = [];
      const trace: CodingAgentTraceEntry[] = [];
      try {
        for (let index = 0; index < normalizedSteps.length; index += 1) {
          if (signal?.aborted) break;
          const step = normalizedSteps[index];
          const startedAt = Date.now();
          const result = await executeToolInternal({
            name: step.tool,
            input: step.input,
            approved: step.approved === true || approved === true,
            session,
            signal,
          });
          const durationMs = Date.now() - startedAt;
          results.push({
            index,
            tool: step.tool,
            ok: result.ok,
            result,
            durationMs,
          });
          trace.push({
            index,
            tool: step.tool,
            ok: result.ok,
            ...(result.code ? { code: String(result.code) } : {}),
            durationMs,
          });
        }
      } finally {
        if (session != null) {
          await session.close().catch(() => undefined);
        }
      }
      return {
        ok: results.length === normalizedSteps.length && results.every((step) => step.ok),
        steps: results,
        trace,
        environment: {
          mode: session != null ? 'stateful' : 'local',
          fallback: bridgeState.fallback,
        },
      };
    },
  };
}

export { CODING_AGENT_TOOL_NAME_LIST, runWorkspaceCommand };
