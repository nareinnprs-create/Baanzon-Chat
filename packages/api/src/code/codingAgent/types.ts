export const CODING_AGENT_TOOL_NAMES = {
  listFiles: 'coding_list_files',
  readFile: 'coding_read_file',
  writeFile: 'coding_write_file',
  deleteFile: 'coding_delete_file',
  search: 'coding_search',
  runCommand: 'coding_run_command',
  gitStatus: 'coding_git_status',
  gitDiff: 'coding_git_diff',
  gitBranch: 'coding_git_branch',
  gitCommit: 'coding_git_commit',
  createPullRequest: 'coding_create_pr',
  detectTests: 'coding_detect_tests',
  runTests: 'coding_run_tests',
} as const;

export type CodingAgentToolName =
  (typeof CODING_AGENT_TOOL_NAMES)[keyof typeof CODING_AGENT_TOOL_NAMES];

export const CODING_AGENT_TOOL_NAME_LIST: readonly CodingAgentToolName[] = Object.values(
  CODING_AGENT_TOOL_NAMES,
);

const CODING_AGENT_TOOL_NAME_SET: ReadonlySet<string> = new Set(CODING_AGENT_TOOL_NAME_LIST);

export function isCodingAgentToolName(value: unknown): value is CodingAgentToolName {
  return typeof value === 'string' && CODING_AGENT_TOOL_NAME_SET.has(value);
}

/** Tools that mutate the workspace, run processes, commit or open PRs. */
export const CODING_AGENT_APPROVAL_REQUIRED: ReadonlySet<CodingAgentToolName> = new Set([
  CODING_AGENT_TOOL_NAMES.writeFile,
  CODING_AGENT_TOOL_NAMES.deleteFile,
  CODING_AGENT_TOOL_NAMES.runCommand,
  CODING_AGENT_TOOL_NAMES.gitBranch,
  CODING_AGENT_TOOL_NAMES.gitCommit,
  CODING_AGENT_TOOL_NAMES.createPullRequest,
  CODING_AGENT_TOOL_NAMES.runTests,
]);

export function requiresCodingAgentApproval(toolName: string): boolean {
  return (
    isCodingAgentToolName(toolName) && CODING_AGENT_APPROVAL_REQUIRED.has(toolName)
  );
}

export type CodingAgentErrorCode =
  | 'not_configured'
  | 'invalid'
  | 'forbidden'
  | 'approval_required'
  | 'not_found'
  | 'timeout'
  | 'blocked'
  | 'limit_exceeded'
  | 'failed';

export class CodingAgentError extends Error {
  constructor(
    public readonly code: CodingAgentErrorCode,
    message: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'CodingAgentError';
  }
}

export interface CodingAgentToolDefinition {
  name: CodingAgentToolName;
  description: string;
  parameters: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
    additionalProperties?: boolean;
  };
  requiresApproval: boolean;
}

export interface CodingAgentToolResult {
  ok: boolean;
  tool?: CodingAgentToolName;
  code?: CodingAgentErrorCode | string;
  error?: string;
  [key: string]: unknown;
}

export interface CodingAgentTraceEntry {
  index: number;
  tool: string;
  ok: boolean;
  code?: string;
  durationMs: number;
}

export interface CodingAgentTaskStep {
  tool: string;
  input?: Record<string, unknown>;
  approved?: boolean;
}

export interface CodingAgentTaskResult {
  ok: boolean;
  steps: Array<{
    index: number;
    tool: string;
    ok: boolean;
    result: CodingAgentToolResult;
    durationMs: number;
  }>;
  trace: CodingAgentTraceEntry[];
  environment: {
    mode: 'stateful' | 'local';
    fallback: boolean;
  };
}
