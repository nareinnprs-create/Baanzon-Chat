export interface CodingAgentToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  requiresApproval: boolean;
}

export interface CodingAgentStatus {
  enabled: boolean;
  workspaceConfigured: boolean;
  workspaceName: string | null;
  tools: CodingAgentToolDefinition[];
  approvalRequiredTools: string[];
}

export interface CodingAgentToolResult {
  ok: boolean;
  tool?: string;
  code?: string;
  error?: string;
  [key: string]: unknown;
}

export interface CodingWorkspaceEntry {
  path: string;
  type: 'file' | 'dir';
  size?: number;
}

export interface CodingCommandResult extends CodingAgentToolResult {
  stdout?: string;
  stderr?: string;
  exitCode?: number | null;
  timedOut?: boolean;
  truncated?: boolean;
  command?: string;
  script?: string;
}

export interface CodingPullRequestResult extends CodingAgentToolResult {
  number?: number | null;
  url?: string | null;
  state?: string | null;
  title?: string;
}

export interface CodingAgentTaskStepInput {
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
  trace: Array<{
    index: number;
    tool: string;
    ok: boolean;
    code?: string;
    durationMs: number;
  }>;
  environment: { mode: 'stateful' | 'local'; fallback: boolean };
}
