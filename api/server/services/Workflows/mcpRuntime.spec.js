const mockGetUserById = jest.fn();
const mockFindPluginAuthsByKeys = jest.fn();
const mockCreateMCPPermissionContext = jest.fn();
const mockResolveAllMcpConfigs = jest.fn();
const mockCreateMCPTool = jest.fn();
const mockCreateOpenIDSessionTokenProvider = jest.fn(() => async () => null);
const mockCreateMCPRequestContext = jest.fn(() => ({
  connections: new Map(),
  pending: new Map(),
  cleanupStarted: false,
}));
const mockCleanupMCPRequestContext = jest.fn(async () => undefined);
const mockGetMCPServerTools = jest.fn(async () => undefined);
const mockGetUserMCPAuthMap = jest.fn(async () => ({ mcp_docs: { token: 'secret' } }));
const mockCreateSafeUser = jest.fn((user) => ({
  id: String(user._id ?? user.id ?? ''),
  role: user.role,
  name: user.name,
}));
const mockNormalizeServerName = jest.fn((name) => String(name).trim().toLowerCase());
const mockFindShadowedServerNames = jest.fn(() => new Set());

jest.mock('@librechat/api', () => ({
  createSafeUser: (...args) => mockCreateSafeUser(...args),
  normalizeServerName: (...args) => mockNormalizeServerName(...args),
  findShadowedServerNames: (...args) => mockFindShadowedServerNames(...args),
  getUserMCPAuthMap: (...args) => mockGetUserMCPAuthMap(...args),
}));

jest.mock('~/models', () => ({
  getUserById: (...args) => mockGetUserById(...args),
  findPluginAuthsByKeys: (...args) => mockFindPluginAuthsByKeys(...args),
}));

jest.mock('~/server/services/MCP', () => ({
  createMCPPermissionContext: (...args) => mockCreateMCPPermissionContext(...args),
  resolveAllMcpConfigs: (...args) => mockResolveAllMcpConfigs(...args),
  createMCPTool: (...args) => mockCreateMCPTool(...args),
}));

jest.mock('~/server/services/OpenIDSessionRefresh', () => ({
  createOpenIDSessionTokenProvider: (...args) => mockCreateOpenIDSessionTokenProvider(...args),
}));

jest.mock('~/server/services/MCPRequestContext', () => ({
  createMCPRequestContext: (...args) => mockCreateMCPRequestContext(...args),
  cleanupMCPRequestContext: (...args) => mockCleanupMCPRequestContext(...args),
}));

jest.mock('~/server/services/Config', () => ({
  getMCPServerTools: (...args) => mockGetMCPServerTools(...args),
}));

const { createWorkflowMcpRuntime } = require('./mcpRuntime');

describe('createWorkflowMcpRuntime', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCreateMCPPermissionContext.mockReturnValue({
      canUseServers: jest.fn(async () => true),
    });
  });

  it('resolves the run user from the database and enforces MCP server permission', async () => {
    const runtime = createWorkflowMcpRuntime();
    mockGetUserById.mockResolvedValueOnce({ _id: 'user-1', role: 'USER', name: 'Ada' });

    await expect(runtime.resolveUser('user-1')).resolves.toEqual({
      id: 'user-1',
      role: 'USER',
      name: 'Ada',
    });
    expect(mockGetUserById).toHaveBeenCalledWith('user-1');

    const canUseServers = jest.fn(async () => true);
    mockCreateMCPPermissionContext.mockReturnValueOnce({ canUseServers });
    await expect(runtime.canUseServers({ id: 'user-1', role: 'USER' })).resolves.toBe(true);
    expect(canUseServers).toHaveBeenCalledWith({ id: 'user-1', role: 'USER' });

    mockGetUserById.mockResolvedValueOnce(null);
    await expect(runtime.resolveUser('missing')).resolves.toBeNull();
  });

  it('resolves configured servers and server alias helpers', async () => {
    const runtime = createWorkflowMcpRuntime();
    const user = { id: 'user-1', role: 'USER' };
    mockResolveAllMcpConfigs.mockResolvedValueOnce({ docs: { url: 'http://mcp.test' } });
    await expect(runtime.resolveServers(user)).resolves.toEqual({
      docs: { url: 'http://mcp.test' },
    });
    expect(mockResolveAllMcpConfigs).toHaveBeenCalledWith('user-1', user);
    expect(runtime.normalizeServerName('Docs Server')).toBe('docs server');
    expect(runtime.findShadowedServerNames(['docs'])).toEqual(new Set());
  });

  it('invokes MCP tools through createMCPTool with user auth and cleans up request connections', async () => {
    const runtime = createWorkflowMcpRuntime();
    const invoke = jest.fn(async () => ({ content: 'ok' }));
    mockCreateMCPTool.mockResolvedValueOnce({ invoke });
    const user = { id: 'user-1', role: 'USER' };
    const serverConfig = { url: 'http://mcp.test', customUserVars: { token: 'T' } };
    const signal = new AbortController().signal;
    const context = { runId: 'run-1', workflowId: 'wf-1', userId: 'user-1' };

    const result = await runtime.execute({
      user,
      userId: 'user-1',
      serverName: 'docs',
      serverConfig,
      toolName: 'find',
      args: { q: 'hello' },
      signal,
      context,
    });

    expect(result).toEqual({ content: 'ok' });
    expect(mockGetUserMCPAuthMap).toHaveBeenCalledWith({
      userId: 'user-1',
      servers: ['docs'],
      findPluginAuthsByKeys: expect.any(Function),
    });
    expect(mockGetMCPServerTools).toHaveBeenCalledWith('user-1', 'docs', serverConfig);
    expect(mockCreateMCPTool).toHaveBeenCalledWith(
      expect.objectContaining({
        user,
        provider: 'agents',
        serverName: 'docs',
        config: serverConfig,
        signal,
        toolKey: 'find_mcp_docs',
        userMCPAuthMap: { mcp_docs: { token: 'secret' } },
        requestScopedConnections: expect.any(Object),
      }),
    );
    expect(invoke).toHaveBeenCalledWith(
      { q: 'hello' },
      {
        metadata: {},
        signal,
        configurable: {
          user,
          user_id: 'user-1',
          userMCPAuthMap: { mcp_docs: { token: 'secret' } },
          requestBody: {},
        },
      },
    );
    expect(mockCleanupMCPRequestContext).toHaveBeenCalledTimes(1);
  });

  it('fails clearly when the tool is unavailable and still cleans up connections', async () => {
    const runtime = createWorkflowMcpRuntime();
    mockCreateMCPTool.mockResolvedValueOnce(undefined);

    await expect(
      runtime.execute({
        user: { id: 'user-1', role: 'USER' },
        userId: 'user-1',
        serverName: 'docs',
        serverConfig: { url: 'http://mcp.test' },
        toolName: 'missing',
        args: {},
        signal: new AbortController().signal,
        context: {},
      }),
    ).rejects.toThrow('MCP tool "missing" is not available on server "docs".');
    expect(mockCleanupMCPRequestContext).toHaveBeenCalledTimes(1);
  });
});
