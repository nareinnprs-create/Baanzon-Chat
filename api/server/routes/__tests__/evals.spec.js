const mockCreateEvalInvokers = jest.fn();
const mockCreateEvalHandlers = jest.fn();
const mockCreateEvalService = jest.fn();
const mockLoadAgentTools = jest.fn();
const mockCleanupMCPRequestContextForReq = jest.fn();
const mockCreateRun = jest.fn();
const mockFindAccessibleResources = jest.fn(async () => ['skill-1']);
const mockGetSkillById = jest.fn();
const mockResolveAgentScopedSkillIds = jest.fn(({ accessibleSkillIds }) => accessibleSkillIds);
const mockResolveSkillActive = jest.fn(() => true);
const mockLoadSkillStates = jest.fn(async () => ({
  skillStates: {},
  defaultActiveOnShare: true,
}));

jest.mock('@librechat/api', () => ({
  createEvalInvokers: (...args) => mockCreateEvalInvokers(...args),
  createEvalHandlers: (...args) => mockCreateEvalHandlers(...args),
  createEvalService: (...args) => mockCreateEvalService(...args),
  createRun: (...args) => mockCreateRun(...args),
  getRequestMemories: jest.fn(async () => ({ withKeys: 'Prefers Marathi.' })),
  resolveAgentScopedSkillIds: (...args) => mockResolveAgentScopedSkillIds(...args),
  loadSkillStates: (...args) => mockLoadSkillStates(...args),
  resolveSkillActive: (...args) => mockResolveSkillActive(...args),
}));

jest.mock('~/server/services/PermissionService', () => ({
  findAccessibleResources: (...args) => mockFindAccessibleResources(...args),
}));

jest.mock('~/server/services/Endpoints/agents/skillDeps', () => ({
  getSkillDbMethods: () => ({ getSkillById: (...args) => mockGetSkillById(...args) }),
  withDeploymentSkillIds: (ids) => ids,
}));

jest.mock('~/server/middleware/requireJwtAuth', () => (req, _res, next) => {
  req.user = { id: 'user-1', role: 'USER' };
  next();
});
jest.mock('~/server/middleware/config/app', () => (_req, _res, next) => next());
jest.mock('~/server/middleware/limiters/evalsLimiter', () => ({
  evalsLimiter: (_req, _res, next) => next(),
}));
jest.mock('~/server/services/Workflows/engine', () => ({
  startDetachedRun: jest.fn(),
  newRunId: jest.fn(),
}));
jest.mock('~/server/services/ToolService', () => ({
  loadAgentTools: (...args) => mockLoadAgentTools(...args),
}));
jest.mock('~/server/services/MCPRequestContext', () => ({
  cleanupMCPRequestContextForReq: (...args) => mockCleanupMCPRequestContextForReq(...args),
}));
jest.mock('~/models', () => ({
  createEvalRun: jest.fn(),
  updateEvalRunResult: jest.fn(),
  getEvalRunById: jest.fn(),
  listEvalRuns: jest.fn(),
  getUserKey: jest.fn(),
  getUserKeyValues: jest.fn(),
  getAgent: jest.fn(),
  getUserById: jest.fn(async () => ({ skillStates: {} })),
  getWorkflow: jest.fn(),
  getWorkflowRun: jest.fn(),
  getFormattedMemories: jest.fn(),
  listIndiaRecords: jest.fn(),
}));

const express = require('express');
const request = require('supertest');
const { ResourceType } = require('librechat-data-provider');
const router = require('../evals');

function app() {
  const instance = express();
  instance.use(express.json());
  instance.use('/', router);
  return instance;
}

describe('evals route wiring', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCreateEvalService.mockReturnValue({});
    mockCreateEvalHandlers.mockReturnValue({
      createRun: (req, res) => res.status(201).json({ ok: true }),
      listRuns: (req, res) => res.status(200).json({ runs: [] }),
      getRun: (req, res) => res.status(200).json({ id: req.params.id }),
    });
  });

  it('passes a tool loader to createEvalInvokers that loads and executes agent tools', async () => {
    mockCreateEvalInvokers.mockReturnValue({});
    const res = await request(app())
      .post('/runs')
      .send({ agentId: 'agent-1', datasetName: 'Default', dataset: { cases: [] } });
    expect(res.status).toBe(201);
    expect(mockCreateEvalInvokers).toHaveBeenCalledTimes(1);
    const deps = mockCreateEvalInvokers.mock.calls[0][0];
    expect(typeof deps.loadAgentTools).toBe('function');

    const tool = { name: 'calculator', invoke: jest.fn().mockResolvedValue('42') };
    const toolRegistry = new Map();
    mockLoadAgentTools.mockResolvedValue({
      tools: [tool],
      toolRegistry,
      userMCPAuthMap: { server: { key: 'value' } },
      requestScopedConnections: {},
    });

    const req = { user: { id: 'user-1', role: 'USER' }, body: { datasetName: 'Default' } };
    const signal = AbortSignal.timeout(5000);
    const agent = { id: 'agent-1', tools: ['calculator'] };
    const toolset = await deps.loadAgentTools({
      req,
      agentId: 'agent-1',
      agent,
      provider: 'openAI',
      model: 'gpt-4o',
      signal,
    });

    expect(mockLoadAgentTools).toHaveBeenCalledWith(
      expect.objectContaining({
        req,
        agent: expect.objectContaining({
          id: 'agent-1',
          provider: 'openAI',
          model: 'gpt-4o',
          tools: ['calculator'],
        }),
        signal,
        agentResourceType: ResourceType.AGENT,
        definitionsOnly: false,
      }),
    );
    expect(toolset.tools).toEqual([tool]);

    await expect(
      toolset.execute({
        id: 'call-1',
        name: 'calculator',
        args: { expression: '6*7' },
        signal,
      }),
    ).resolves.toBe('42');
    expect(tool.invoke).toHaveBeenCalledWith(
      { expression: '6*7' },
      expect.objectContaining({
        signal,
        configurable: expect.objectContaining({
          user: req.user,
          user_id: 'user-1',
          toolRegistry,
        }),
        metadata: expect.objectContaining({
          user_id: 'user-1',
          thread_id: 'eval:agent-1',
          provider: 'openAI',
        }),
        toolCall: expect.objectContaining({
          id: 'call-1',
          name: 'calculator',
          args: { expression: '6*7' },
        }),
      }),
    );

    await expect(
      toolset.execute({ id: 'call-2', name: 'missing_tool', args: {}, signal }),
    ).rejects.toThrow('tool "missing_tool" is not available');

    await toolset.dispose();
    expect(mockCleanupMCPRequestContextForReq).toHaveBeenCalledWith(req);
  });

  it('serves the model catalog with cost/latency metadata and gateway health', async () => {
    const res = await request(app()).get('/catalog');
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.models)).toBe(true);
    expect(res.body.models.length).toBeGreaterThan(0);
    expect(res.body.models[0]).toMatchObject({
      slug: expect.any(String),
      costTier: expect.any(String),
      estimatedLatencyMs: expect.any(Number),
      chain: expect.any(Array),
    });
    expect(res.body.health).toEqual(expect.any(Object));
  });

  it('returns null from the tool loader when no tools load', async () => {
    mockCreateEvalInvokers.mockReturnValue({});
    await request(app())
      .post('/runs')
      .send({ agentId: 'agent-1', datasetName: 'Default', dataset: { cases: [] } });
    const deps = mockCreateEvalInvokers.mock.calls[0][0];
    mockLoadAgentTools.mockResolvedValue({ tools: [] });
    const toolset = await deps.loadAgentTools({
      req: { user: { id: 'user-1' }, body: {} },
      agentId: 'agent-1',
      agent: { id: 'agent-1', tools: ['calculator'] },
      provider: 'openAI',
      model: 'gpt-4o',
      signal: AbortSignal.timeout(5000),
    });
    expect(toolset).toBeNull();
  });

  it('wires memory loading for memory-enabled agents', async () => {
    mockCreateEvalInvokers.mockReturnValue({});
    await request(app())
      .post('/runs')
      .send({ agentId: 'agent-1', datasetName: 'Default', dataset: { cases: [] } });
    const deps = mockCreateEvalInvokers.mock.calls[0][0];
    expect(typeof deps.loadAgentMemories).toBe('function');
    const req = { user: { id: 'user-1' }, body: {} };
    await expect(
      deps.loadAgentMemories({
        req,
        agentId: 'agent-1',
        agent: { memory: true, memory_scope: 'agent' },
        signal: AbortSignal.timeout(5000),
      }),
    ).resolves.toBe('Prefers Marathi.');
  });

  it('wires skills, HITL, background and graph capability hooks', async () => {
    mockCreateEvalInvokers.mockReturnValue({});
    await request(app())
      .post('/runs')
      .send({ agentId: 'agent-1', datasetName: 'Default', dataset: { cases: [] } });
    const deps = mockCreateEvalInvokers.mock.calls[0][0];
    expect(typeof deps.loadAgentSkills).toBe('function');
    expect(typeof deps.resolveHitl).toBe('function');
    expect(typeof deps.runBackgroundTask).toBe('function');
    expect(typeof deps.runAgentGraph).toBe('function');

    mockGetSkillById.mockResolvedValue({
      _id: 'skill-1',
      name: 'code-review',
      body: 'Check edge cases.',
      author: 'user-1',
    });
    const req = { user: { id: 'user-1', role: 'USER' }, body: {} };
    await expect(
      deps.loadAgentSkills({
        req,
        agentId: 'agent-1',
        agent: { id: 'agent-1', skills: ['skill-1'], skills_enabled: true },
        signal: AbortSignal.timeout(5000),
      }),
    ).resolves.toEqual([{ name: 'code-review', instructions: 'Check edge cases.' }]);

    await expect(
      deps.resolveHitl({
        req,
        agentId: 'agent-1',
        toolName: 'ask_user_question',
        args: { question: 'Which?', questions: [{ options: [{ label: 'Option A' }] }] },
        signal: AbortSignal.timeout(5000),
      }),
    ).resolves.toEqual({ approved: true, answer: 'Option A' });

    const backgroundTool = { name: 'slow_tool', invoke: jest.fn().mockResolvedValue('done') };
    mockLoadAgentTools.mockResolvedValue({ tools: [backgroundTool] });
    await expect(
      deps.runBackgroundTask({
        req,
        agentId: 'agent-1',
        agent: { id: 'agent-1', provider: 'openAI', model: 'gpt-4o', tools: ['slow_tool'] },
        toolName: 'slow_tool',
        args: { run_in_background: true, value: 1 },
        signal: AbortSignal.timeout(5000),
      }),
    ).resolves.toBe('done');
    expect(backgroundTool.invoke).toHaveBeenCalledWith(
      { value: 1 },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );

    const helperAgent = {
      id: 'helper',
      provider: 'openAI',
      model: 'gpt-4o',
      instructions: 'Help',
    };
    const primaryAgent = {
      id: 'agent-1',
      provider: 'openAI',
      model: 'gpt-4o',
      instructions: 'Lead',
      subagents: { enabled: true, agent_ids: ['helper'] },
    };
    const db = require('~/models');
    db.getAgent.mockImplementation(async ({ id }) => (id === 'helper' ? helperAgent : null));
    mockCreateRun.mockResolvedValue({
      processStream: jest.fn().mockResolvedValue(undefined),
      getRunMessages: () => [{ content: 'graph answer' }],
    });
    await expect(
      deps.runAgentGraph({
        req,
        agentId: 'agent-1',
        agent: primaryAgent,
        input: 'delegate',
        signal: AbortSignal.timeout(5000),
      }),
    ).resolves.toEqual({ output: 'graph answer' });
    expect(mockCreateRun).toHaveBeenCalledWith(
      expect.objectContaining({
        agents: [
          expect.objectContaining({
            id: 'agent-1',
            subagentAgentConfigs: [expect.objectContaining({ id: 'helper' })],
          }),
        ],
        streaming: false,
      }),
    );
  });
});
