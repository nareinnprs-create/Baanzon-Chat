import { describe, expect, it, jest } from '@jest/globals';
import type { WorkflowExecutionContext, WorkflowMcpToolCall, WorkflowStep } from './types';
import type { WorkflowMcpRuntime } from './mcpTool';
import { createLocalWorkflowExecutor } from './localExecutor';
import { createWorkflowMcpToolHandler } from './mcpTool';

function makeContext(overrides: Partial<WorkflowExecutionContext> = {}): WorkflowExecutionContext {
  return {
    runId: 'run-1',
    workflowId: 'wf-1',
    userId: 'user-1',
    step: { id: 'call', type: 'tool', input: { name: 'search' } } as WorkflowStep,
    steps: {},
    variables: {},
    attempt: 1,
    signal: new AbortController().signal,
    ...overrides,
  };
}

function makeRuntime(overrides: Partial<WorkflowMcpRuntime> = {}): WorkflowMcpRuntime {
  return {
    resolveUser: jest.fn(async (userId: string) => ({ id: userId, role: 'USER' })),
    canUseServers: jest.fn(async () => true),
    resolveServers: jest.fn(async () => ({ docs: { url: 'http://mcp.test' } })),
    execute: jest.fn(async () => ({ content: 'ok' })),
    normalizeServerName: (name: string) => name.toLowerCase().replace(/\s+/g, '_'),
    findShadowedServerNames: () => new Set<string>(),
    ...overrides,
  };
}

const call: WorkflowMcpToolCall = { server: 'docs', tool: 'find', args: { q: 'x' } };

describe('createWorkflowMcpToolHandler', () => {
  it('fails with a clear NOT_CONFIGURED error when no runtime is wired', async () => {
    const handler = createWorkflowMcpToolHandler();
    await expect(handler(call, makeContext())).rejects.toThrow(
      /^NOT_CONFIGURED: Workflow MCP runtime is not configured/,
    );

    const incomplete = createWorkflowMcpToolHandler({} as WorkflowMcpRuntime);
    await expect(incomplete(call, makeContext())).rejects.toThrow(/^NOT_CONFIGURED:/);
  });

  it('resolves the run user, checks permission and delegates to the runtime', async () => {
    const execute = jest.fn(async (_input: unknown) => ({ content: 'found' }));
    const runtime = makeRuntime({ execute });
    const context = makeContext();
    const handler = createWorkflowMcpToolHandler(runtime);

    await expect(handler(call, context)).resolves.toEqual({ content: 'found' });
    expect(runtime.resolveUser).toHaveBeenCalledWith('user-1');
    expect(runtime.canUseServers).toHaveBeenCalledWith({ id: 'user-1', role: 'USER' });
    expect(execute).toHaveBeenCalledWith({
      user: { id: 'user-1', role: 'USER' },
      userId: 'user-1',
      serverName: 'docs',
      serverConfig: { url: 'http://mcp.test' },
      toolName: 'find',
      args: { q: 'x' },
      signal: context.signal,
      context,
    });
  });

  it('maps missing users, forbidden users and unconfigured servers to coded errors', async () => {
    const noUser = makeRuntime({ resolveUser: () => null });
    await expect(createWorkflowMcpToolHandler(noUser)(call, makeContext())).rejects.toThrow(
      /^NOT_CONFIGURED: Workflow MCP runtime could not resolve user "user-1"/,
    );

    const forbidden = makeRuntime({ canUseServers: () => false });
    await expect(createWorkflowMcpToolHandler(forbidden)(call, makeContext())).rejects.toThrow(
      /^FORBIDDEN: You do not have permission to use MCP servers\./,
    );

    const missingServer = makeRuntime({ resolveServers: async () => ({ other: {} }) });
    await expect(createWorkflowMcpToolHandler(missingServer)(call, makeContext())).rejects.toThrow(
      /^NOT_CONFIGURED: MCP server "docs" is not configured\./,
    );
  });

  it('matches normalized server aliases and rejects shadowed servers', async () => {
    const execute = jest.fn(async (_input: unknown) => 'ok');
    const runtime = makeRuntime({
      resolveServers: async () => ({ 'Docs Server': { url: 'http://mcp.test' } }),
      execute,
    });
    await expect(
      createWorkflowMcpToolHandler(runtime)(
        { server: 'docs server', tool: 'find', args: {} },
        makeContext(),
      ),
    ).resolves.toBe('ok');
    expect(execute).toHaveBeenCalledWith(
      expect.objectContaining({ serverName: 'Docs Server', toolName: 'find' }),
    );

    const shadowed = makeRuntime({
      findShadowedServerNames: () => new Set(['docs']),
    });
    await expect(createWorkflowMcpToolHandler(shadowed)(call, makeContext())).rejects.toThrow(
      /^MCP_ERROR: MCP server "docs" is shadowed/,
    );
  });

  it('wraps runtime failures as MCP_TOOL_ERROR and preserves coded errors', async () => {
    const failing = makeRuntime({
      execute: async () => {
        throw new Error('upstream exploded');
      },
    });
    await expect(createWorkflowMcpToolHandler(failing)(call, makeContext())).rejects.toThrow(
      /^MCP_TOOL_ERROR: upstream exploded$/,
    );

    const coded = makeRuntime({
      execute: async () => {
        throw new Error('NOT_CONFIGURED: missing token');
      },
    });
    await expect(createWorkflowMcpToolHandler(coded)(call, makeContext())).rejects.toThrow(
      /^NOT_CONFIGURED: missing token$/,
    );
  });

  it('surfaces coded errors as failed workflow steps through the local executor', async () => {
    const executor = createLocalWorkflowExecutor({
      mcpTool: createWorkflowMcpToolHandler(),
    });
    const result = await executor.execute({
      ...makeContext(),
      step: { id: 'call', type: 'tool', input: { name: 'search' } } as WorkflowStep,
      tools: [{ name: 'search', type: 'mcp', server: 'docs', tool: 'find' }],
    });
    expect(result.status).toBe('failed');
    expect(result.error).toContain('NOT_CONFIGURED: Workflow MCP runtime is not configured');
  });
});
