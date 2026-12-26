import type {
  WorkflowExecutionContext,
  WorkflowMcpToolCall,
  WorkflowMcpToolHandler,
} from './types';

export interface WorkflowMcpUser {
  id: string;
  role?: string;
  [key: string]: unknown;
}

export interface WorkflowMcpExecutionInput {
  user: WorkflowMcpUser;
  userId: string;
  serverName: string;
  serverConfig: unknown;
  toolName: string;
  args: unknown;
  signal: AbortSignal;
  context: WorkflowExecutionContext;
}

/**
 * Port the workflow executor uses to reach the deployment's MCP runtime.
 * Everything request-scoped (Express req/res, session tokens) is resolved by
 * the caller; detached workflow runs only carry a userId.
 */
export interface WorkflowMcpRuntime {
  resolveUser(userId: string): Promise<WorkflowMcpUser | null> | WorkflowMcpUser | null;
  canUseServers(user: WorkflowMcpUser): Promise<boolean> | boolean;
  resolveServers(user: WorkflowMcpUser): Promise<Record<string, unknown>> | Record<string, unknown>;
  execute(input: WorkflowMcpExecutionInput): Promise<unknown> | unknown;
  normalizeServerName?(name: string): string;
  findShadowedServerNames?(names: string[]): Set<string> | undefined;
}

const CODED_ERROR = /^(NOT_CONFIGURED|FORBIDDEN|MCP_ERROR|MCP_TOOL_ERROR|VALIDATION):/;

function codedError(code: string, message: string): Error {
  return new Error(`${code}: ${message}`);
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function hasRuntime(runtime: WorkflowMcpRuntime | undefined): runtime is WorkflowMcpRuntime {
  return (
    runtime != null &&
    typeof runtime.resolveUser === 'function' &&
    typeof runtime.canUseServers === 'function' &&
    typeof runtime.resolveServers === 'function' &&
    typeof runtime.execute === 'function'
  );
}

/**
 * Builds the `mcpTool` seam consumed by `createLocalWorkflowExecutor`. Workflow
 * `type: 'mcp'` tools resolve the run's user, enforce MCP server permission,
 * resolve the configured server (including normalized aliases) and delegate
 * the actual tool call to the injected MCP runtime.
 */
export function createWorkflowMcpToolHandler(runtime?: WorkflowMcpRuntime): WorkflowMcpToolHandler {
  return async (call: WorkflowMcpToolCall, context: WorkflowExecutionContext) => {
    if (!hasRuntime(runtime)) {
      throw codedError(
        'NOT_CONFIGURED',
        'Workflow MCP runtime is not configured on this deployment.',
      );
    }

    const server = typeof call.server === 'string' ? call.server.trim() : '';
    const toolName = typeof call.tool === 'string' ? call.tool.trim() : '';
    if (!server || !toolName) {
      throw codedError('VALIDATION', 'Workflow MCP tool requires a server and tool name.');
    }

    let user: WorkflowMcpUser | null;
    try {
      user = await runtime.resolveUser(context.userId);
    } catch (error) {
      throw codedError(
        'MCP_TOOL_ERROR',
        errorMessage(error, 'Failed to resolve the workflow MCP user.'),
      );
    }
    if (user == null || !user.id) {
      throw codedError(
        'NOT_CONFIGURED',
        `Workflow MCP runtime could not resolve user "${context.userId}".`,
      );
    }

    let allowed: boolean;
    try {
      allowed = await runtime.canUseServers(user);
    } catch (error) {
      throw codedError(
        'MCP_TOOL_ERROR',
        errorMessage(error, 'Failed to check MCP server permission.'),
      );
    }
    if (!allowed) {
      throw codedError('FORBIDDEN', 'You do not have permission to use MCP servers.');
    }

    let configs: Record<string, unknown>;
    try {
      configs = (await runtime.resolveServers(user)) ?? {};
    } catch (error) {
      throw codedError(
        'MCP_TOOL_ERROR',
        errorMessage(error, 'Failed to resolve configured MCP servers.'),
      );
    }

    let resolvedServerName = configs[server] != null ? server : undefined;
    if (resolvedServerName == null && typeof runtime.normalizeServerName === 'function') {
      const target = runtime.normalizeServerName(server);
      resolvedServerName = Object.keys(configs).find(
        (name) => runtime.normalizeServerName?.(name) === target,
      );
    }
    if (resolvedServerName == null) {
      throw codedError('NOT_CONFIGURED', `MCP server "${server}" is not configured.`);
    }

    if (typeof runtime.findShadowedServerNames === 'function') {
      const shadowed = runtime.findShadowedServerNames(Object.keys(configs));
      if (shadowed?.has?.(resolvedServerName)) {
        throw codedError(
          'MCP_ERROR',
          `MCP server "${resolvedServerName}" is shadowed by a name collision.`,
        );
      }
    }

    try {
      return await runtime.execute({
        user,
        userId: context.userId,
        serverName: resolvedServerName,
        serverConfig: configs[resolvedServerName],
        toolName,
        args: call.args,
        signal: context.signal,
        context,
      });
    } catch (error) {
      const message = errorMessage(error, 'MCP tool failed.');
      if (CODED_ERROR.test(message)) {
        throw error;
      }
      throw codedError('MCP_TOOL_ERROR', message);
    }
  };
}
