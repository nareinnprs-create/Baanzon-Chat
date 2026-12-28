const mockResolveCodingAgentSettings = jest.fn(() => ({
  enabled: true,
  workspaceDir: 'C:/workspace',
  maxSteps: 25,
}));
const mockCreateCodingAgentService = jest.fn((options) => ({ options }));
const mockCreateCodingAgentLangChainTools = jest.fn((args) => [
  { name: args.toolNames[0], args },
]);
const mockCreateStatefulBridgeFromConfig = jest.fn(() => null);
const mockGetCodeApiAuthHeaders = jest.fn(async () => ({ Authorization: 'Bearer token' }));
const mockGetAppConfig = jest.fn(async () => ({ endpoints: {} }));

jest.mock('@librechat/api', () => ({
  createCodingAgentLangChainTools: (...args) => mockCreateCodingAgentLangChainTools(...args),
  createCodingAgentService: (...args) => mockCreateCodingAgentService(...args),
  createStatefulBridgeFromConfig: (...args) => mockCreateStatefulBridgeFromConfig(...args),
  getCodeApiAuthHeaders: (...args) => mockGetCodeApiAuthHeaders(...args),
  isCodingAgentToolName: (name) =>
    typeof name === 'string' && name.startsWith('coding_'),
  resolveCodingAgentSettings: (...args) => mockResolveCodingAgentSettings(...args),
}));
jest.mock('~/server/services/Config', () => ({
  getAppConfig: (...args) => mockGetAppConfig(...args),
}));

const {
  createCodingAgentTools,
  isCodingAgentEnabled,
  isCodingAgentToolName,
} = require('./codingAgentTools');

describe('coding agent tool registration', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockResolveCodingAgentSettings.mockReturnValue({
      enabled: true,
      workspaceDir: 'C:/workspace',
      maxSteps: 25,
    });
  });

  it('recognizes coding agent tool names and enabled state', () => {
    expect(isCodingAgentToolName('coding_read_file')).toBe(true);
    expect(isCodingAgentToolName('dalle')).toBe(false);
    expect(isCodingAgentEnabled()).toBe(true);
    mockResolveCodingAgentSettings.mockReturnValueOnce({
      enabled: false,
      workspaceDir: null,
      maxSteps: 25,
    });
    expect(isCodingAgentEnabled()).toBe(false);
  });

  it('returns no tools when disabled or no coding tool names are requested', async () => {
    await expect(
      createCodingAgentTools({ toolNames: ['coding_read_file'], userId: 'user-1' }),
    ).resolves.toHaveLength(1);

    mockResolveCodingAgentSettings.mockReturnValueOnce({
      enabled: false,
      workspaceDir: null,
      maxSteps: 25,
    });
    await expect(
      createCodingAgentTools({ toolNames: ['coding_read_file'], userId: 'user-1' }),
    ).resolves.toEqual([]);

    await expect(
      createCodingAgentTools({ toolNames: ['dalle'], userId: 'user-1' }),
    ).resolves.toEqual([]);
    expect(mockCreateCodingAgentLangChainTools).toHaveBeenCalledTimes(1);
  });

  it('passes workspace settings and explicit approval to the LangChain wrappers', async () => {
    const req = {
      user: { id: 'user-1' },
      body: { conversationId: 'c1', environmentId: 'env-1', codingAgentApproved: true },
    };
    await createCodingAgentTools({
      toolNames: ['coding_run_command'],
      userId: 'user-1',
      req,
    });
    expect(mockCreateCodingAgentService).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceDir: 'C:/workspace',
        maxSteps: 25,
        bridgeFactory: expect.any(Function),
      }),
    );
    expect(mockCreateCodingAgentLangChainTools).toHaveBeenCalledWith(
      expect.objectContaining({
        toolNames: ['coding_run_command'],
        approved: true,
      }),
    );

    await createCodingAgentTools({ toolNames: ['coding_read_file'], userId: 'user-1' });
    expect(mockCreateCodingAgentLangChainTools).toHaveBeenLastCalledWith(
      expect.objectContaining({ approved: false }),
    );
    expect(mockCreateCodingAgentLangChainTools).toHaveBeenLastCalledWith(
      expect.objectContaining({ approved: false }),
    );
  });

  it('builds the stateful bridge factory from app config and request auth', async () => {
    const req = {
      user: { id: 'user-1' },
      body: { conversationId: 'c1', environmentId: 'env-1' },
    };
    await createCodingAgentTools({ toolNames: ['coding_run_command'], userId: 'user-1', req });
    const serviceOptions = mockCreateCodingAgentService.mock.calls.at(-1)[0];
    await expect(serviceOptions.bridgeFactory()).resolves.toBeNull();
    expect(mockGetAppConfig).toHaveBeenCalledWith({ baseOnly: true });
    expect(mockCreateStatefulBridgeFromConfig).toHaveBeenCalledWith(
      expect.objectContaining({
        appConfig: { endpoints: {} },
        userId: 'user-1',
        conversationId: 'c1',
        environmentId: 'env-1',
        authHeaders: expect.any(Function),
      }),
    );
    const bridgeArgs = mockCreateStatefulBridgeFromConfig.mock.calls.at(-1)[0];
    await expect(bridgeArgs.authHeaders()).resolves.toEqual({
      Authorization: 'Bearer token',
    });
  });

  it('falls back to a null app config when config loading fails', async () => {
    mockGetAppConfig.mockRejectedValueOnce(new Error('config down'));
    await createCodingAgentTools({ toolNames: ['coding_run_command'], userId: 'user-1' });
    const serviceOptions = mockCreateCodingAgentService.mock.calls.at(-1)[0];
    await serviceOptions.bridgeFactory();
    expect(mockCreateStatefulBridgeFromConfig).toHaveBeenLastCalledWith(
      expect.objectContaining({ appConfig: null }),
    );
  });
});
