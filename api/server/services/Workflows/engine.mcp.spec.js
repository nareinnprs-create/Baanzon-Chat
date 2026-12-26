const mockCreateWorkflowEngine = jest.fn((deps) => ({ deps }));
const mockCreateLocalWorkflowExecutor = jest.fn((options) => ({ options }));
const mockCreateWorkflowMcpToolHandler = jest.fn((runtime) => ({ runtime }));
const mockCreateWorkflowMcpRuntime = jest.fn(() => ({ runtime: 'workflow-mcp' }));
const mockCreateWorkflowControllerStore = jest.fn(() => ({
  register: jest.fn(),
  release: jest.fn(),
  pause: jest.fn(),
  resume: jest.fn(),
  cancel: jest.fn(),
  approve: jest.fn(),
  reject: jest.fn(),
}));

jest.mock('@librechat/api', () => ({
  createWorkflowEngine: (...args) => mockCreateWorkflowEngine(...args),
  createLocalWorkflowExecutor: (...args) => mockCreateLocalWorkflowExecutor(...args),
  createWorkflowMcpToolHandler: (...args) => mockCreateWorkflowMcpToolHandler(...args),
  createWorkflowControllerStore: (...args) => mockCreateWorkflowControllerStore(...args),
  cacheConfig: { USE_REDIS: false, REDIS_KEY_PREFIX: '' },
  ioredisClient: null,
  duplicateIoRedisClient: jest.fn(),
  createIoRedisSubscriber: jest.fn(),
}));

jest.mock('./mcpRuntime', () => ({
  createWorkflowMcpRuntime: (...args) => mockCreateWorkflowMcpRuntime(...args),
}));

jest.mock('~/models', () => ({
  getWorkflow: jest.fn(),
  startWorkflowRun: jest.fn(),
  getWorkflowRun: jest.fn(),
  markWorkflowRunRunning: jest.fn(),
  markWorkflowRunPaused: jest.fn(),
  completeWorkflowRun: jest.fn(),
  recordWorkflowRunStep: jest.fn(),
  recordWorkflowApprovalAudit: jest.fn(),
}));

const { getEngine } = require('./engine');

describe('workflow engine MCP wiring', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('wires the user-scoped MCP runtime into the local workflow executor', () => {
    const engine = getEngine();
    expect(mockCreateWorkflowMcpRuntime).toHaveBeenCalledTimes(1);
    expect(mockCreateWorkflowMcpToolHandler).toHaveBeenCalledWith({ runtime: 'workflow-mcp' });
    expect(mockCreateLocalWorkflowExecutor).toHaveBeenCalledWith({
      mcpTool: { runtime: { runtime: 'workflow-mcp' } },
    });
    expect(engine.deps.executor).toEqual({
      options: { mcpTool: { runtime: { runtime: 'workflow-mcp' } } },
    });
  });
});
