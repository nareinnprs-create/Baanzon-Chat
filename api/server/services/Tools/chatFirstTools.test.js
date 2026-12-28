const mockRateCheck = jest.fn(() => ({
  allowed: true,
  limit: 60,
  remaining: 59,
  retryAfterMs: 0,
}));
const mockActionHandlerDeps = [];
const mockCodeInvoke = jest.fn();
const mockCreateCodeExecutionTool = jest.fn(() => ({ invoke: mockCodeInvoke }));
const mockResolveAllMcpConfigs = jest.fn(async () => ({}));

jest.mock('@librechat/agents', () => ({
  createCodeExecutionTool: (...args) => mockCreateCodeExecutionTool(...args),
}));

jest.mock('~/server/services/MCP', () => ({
  createMCPPermissionContext: jest.fn(() => ({ canUseServers: jest.fn(async () => true) })),
  resolveAllMcpConfigs: (...args) => mockResolveAllMcpConfigs(...args),
  createMCPTool: jest.fn(),
}));

jest.mock('~/server/services/OpenIDSessionRefresh', () => ({
  createOpenIDSessionTokenProvider: jest.fn(() => async () => null),
}));

jest.mock('~/server/services/MCPRequestContext', () => ({
  getMCPRequestContext: jest.fn(() => undefined),
}));

jest.mock('~/server/services/Config', () => ({
  getMCPServerTools: jest.fn(async () => undefined),
}));

jest.mock('@librechat/api', () => ({
  createConnectorService: jest.fn(() => ({})),
  createConnectorToolProvider: jest.fn(() => ({ loadTools: jest.fn(async () => []) })),
  createBrowserAgentService: jest.fn(() => ({})),
  createDiskBrowserArtifactStore: jest.fn(() => ({})),
  createPlaywrightBrowserEngine: jest.fn(() => ({})),
  resolveBrowserAgentSettings: jest.fn(() => ({ screenshotDir: 'tmp' })),
  createBrowserAgentTools: jest.fn(() => []),
  generateStudyPlan: jest.fn(async () => ({
    title: 'Plan',
    steps: [{ id: 'step-1' }],
    objectives: [],
  })),
  generateStudyQuiz: jest.fn(async () => ({ id: 'quiz', questions: [] })),
  generateStudyFlashcards: jest.fn(async () => [{ id: 'card-1' }]),
  createOfficeAssist: jest.fn(() => async () => ({
    content: { blocks: [] },
    source: 'deterministic',
  })),
  createDeepResearchLlm: jest.fn(() => undefined),
  createAudioOverviewLlm: jest.fn(() => undefined),
  generateAudioOverviewScript: jest.fn(async () => ({
    title: 'Audio',
    description: 'desc',
    language: 'en',
    segments: [{ speaker: 'host', text: 'Hello', startMs: 0, endMs: 1000 }],
    sources: [],
    engine: 'template',
  })),
  synthesizeAudioOverview: jest.fn(async () => ({
    buffer: Buffer.from('audio'),
    mime: 'audio/wav',
    segments: [],
    durationMs: 1000,
    engine: 'silent',
  })),
  prepareImageEditRequest: jest.fn(),
  editImage: jest.fn(),
  createImageEditProviderFromEnv: jest.fn(() => null),
  createGeneratedImageLoader: jest.fn(() => async () => null),
  ImageEditError: class ImageEditError extends Error {},
  resolveResearchTemplate: jest.fn((id) => ({
    id: id || 'market',
    label: id === 'academic' ? 'Academic' : 'Market',
    description: 'desc',
    sections: ['Scope', 'Findings', 'References'],
    guidance: '',
  })),
  createDataLabPythonRunner: jest.fn(() => undefined),
  capToolResult: jest.fn((value) => (typeof value === 'string' ? value : JSON.stringify(value))),
  resolveCodeExecutionContext: jest.fn(() => ({
    baseUrl: 'http://code.test/v1',
    codeSessionKey: 'execute_code',
    executionProfile: 'default',
    statefulSessions: false,
  })),
  codeExecutionAuthHeaders: jest.fn(async (authHeaders, context) => ({
    ...(await authHeaders(context?.bridgeWorkerId)),
    'X-CodeAPI-Expected-Profile': context?.executionProfile,
  })),
  getCodeApiAuthHeaders: jest.fn(async () => ({})),
  createChatFirstActionHandlers: jest.fn((deps) => {
    mockActionHandlerDeps.push(deps);
    return {
      today_actions: async (input, ctx) => ({
        ok: true,
        title: 'Today',
        summary: `Planned ${input.action}.`,
        data: { action: input.action, userId: ctx.userId },
        url: '/today',
      }),
    };
  }),
  createRateLimiter: jest.fn(() => ({ check: mockRateCheck, reset: jest.fn() })),
  recordChatFirstAudit: jest.fn(async () => undefined),
}));

jest.mock('~/server/services/Images/persistGeneratedImage', () => ({
  persistGeneratedImage: jest.fn(async () => ({ fileId: 'file-1' })),
  IMAGES_ROOT: 'tmp/images',
}));

jest.mock('~/server/services/Voice/ttsLadder', () => ({
  synthesize: jest.fn(async () => ({ buffer: Buffer.from('speech'), mime: 'audio/mpeg' })),
}));

jest.mock('~/models', () => ({
  createStudySet: jest.fn(async (input) => ({ _id: 'set-1', title: input.title })),
  listStudySets: jest.fn(async () => [
    { id: 'set-1', title: 'Plan', topic: 'Maths', progress: { mastery: 50 } },
  ]),
  createTask: jest.fn(async (input) => ({ id: 'task-1', title: input.title, dueAt: input.dueAt })),
  listTasks: jest.fn(async () => [
    { id: 'task-1', title: 'Task', status: 'open', priority: 'medium' },
  ]),
  completeTask: jest.fn(async () => ({ id: 'task-1', title: 'Task', status: 'completed' })),
  createOfficeDocument: jest.fn(async (input) => ({ _id: 'doc-1', title: input.title })),
  listOfficeDocuments: jest.fn(async () => [{ _id: 'doc-1', kind: 'doc', title: 'Doc' }]),
  createAudioOverview: jest.fn(async () => ({ _id: 'audio-1' })),
  listAudioOverviews: jest.fn(async () => [{ _id: 'audio-1', title: 'Audio', status: 'ready' }]),
  getFiles: jest.fn(),
  createFile: jest.fn(),
  createCollabRoom: jest.fn(async (owner, input) => ({ _id: 'room-1', name: input.name, owner })),
  listCollabRooms: jest.fn(async () => [{ _id: 'room-1', name: 'Room', owner: 'user-1' }]),
  getCollabRoomForUser: jest.fn(async () => ({ _id: 'room-1' })),
  createCollabComment: jest.fn(async () => ({ _id: 'comment-1' })),
  createIndiaRecord: jest.fn(async (user, kind, data) => ({
    id: 'draft-1',
    user,
    kind,
    data,
  })),
  createArtifact: jest.fn(async (input) => ({
    _id: 'artifact-1',
    title: input.title,
    type: input.type,
  })),
  createArtifactVersion: jest.fn(async (input) => ({
    _id: 'version-1',
    artifactId: input.artifactId,
    version: 1,
    content: input.content,
  })),
  listWorkflows: jest.fn(async () => [
    { _id: 'wf-1', name: 'Nightly digest', slug: 'nightly-digest', enabled: true },
  ]),
  createWorkflow: jest.fn(async (input) => ({
    _id: 'wf-2',
    name: input.name,
    slug: 'new-workflow',
  })),
  listAgentApiKeys: jest.fn(async () => [
    {
      id: 'key-1',
      name: 'Default',
      keyPrefix: 'sk-1',
      createdAt: '2026-01-01T00:00:00.000Z',
      expiresAt: null,
    },
  ]),
  getMessageUsageSummary: jest.fn(async () => ({
    messages: 12,
    tokensIn: 100,
    tokensOut: 50,
    totalTokens: 150,
  })),
}));

const { CHAT_FIRST_TOOL_NAMES } = require('librechat-data-provider');
const { createChatFirstTools } = require('./chatFirstTools');
const mcpService = require('~/server/services/MCP');
const api = require('@librechat/api');
const db = require('~/models');

const req = {
  user: { id: 'user-1' },
  body: { timezone: 'Asia/Kolkata', conversationId: 'convo-1' },
};

async function invoke(toolName, input) {
  const [instance] = await createChatFirstTools({ toolNames: [toolName], userId: 'user-1', req });
  return JSON.parse(await instance.invoke(input));
}

describe('chatFirstTools', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockResolveAllMcpConfigs.mockResolvedValue({});
  });

  async function actionServicesForTest() {
    await createChatFirstTools({ toolNames: ['today_actions'], userId: 'user-1', req });
    return mockActionHandlerDeps.at(-1).services;
  }

  it('creates and lists study sets', async () => {
    const created = await invoke(CHAT_FIRST_TOOL_NAMES.studyCreateSet, {
      topic: 'Photosynthesis',
      sourceText: 'Plants make food.',
    });
    expect(created.ok).toBe(true);
    expect(created.toolId).toBe('study');
    expect(created.data.setId).toBe('set-1');
    expect(db.createStudySet).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'user-1', topic: 'Photosynthesis', sourceType: 'notes' }),
    );

    const listed = await invoke(CHAT_FIRST_TOOL_NAMES.studyListSets, {});
    expect(listed.ok).toBe(true);
    expect(listed.data.sets).toHaveLength(1);
  });

  it('creates, lists and completes tasks', async () => {
    const created = await invoke(CHAT_FIRST_TOOL_NAMES.taskCreate, {
      title: 'Submit assignment',
      dueAt: '2026-12-22T10:00:00.000Z',
    });
    expect(created.ok).toBe(true);
    expect(created.data.taskId).toBe('task-1');
    expect(db.createTask).toHaveBeenCalledWith(
      expect.objectContaining({ user: 'user-1', timezone: 'Asia/Kolkata' }),
    );

    const listed = await invoke(CHAT_FIRST_TOOL_NAMES.taskList, { status: 'open' });
    expect(listed.data.tasks[0].id).toBe('task-1');

    const completed = await invoke(CHAT_FIRST_TOOL_NAMES.taskComplete, { taskId: 'task-1' });
    expect(completed.data.status).toBe('completed');
  });

  it('creates and lists office documents', async () => {
    const created = await invoke(CHAT_FIRST_TOOL_NAMES.officeCreateDocument, {
      kind: 'slides',
      prompt: 'Climate change',
    });
    expect(created.ok).toBe(true);
    expect(created.data.documentId).toBe('doc-1');
    const listed = await invoke(CHAT_FIRST_TOOL_NAMES.officeListDocuments, {});
    expect(listed.data.documents).toHaveLength(1);
  });

  it('creates and lists audio overviews', async () => {
    const created = await invoke(CHAT_FIRST_TOOL_NAMES.audioOverviewCreate, {
      prompt: 'Explain photosynthesis',
    });
    expect(created.ok).toBe(true);
    expect(created.data.overviewId).toBe('audio-1');
    const listed = await invoke(CHAT_FIRST_TOOL_NAMES.audioOverviewList, {});
    expect(listed.data.overviews).toHaveLength(1);
  });

  it('creates rooms, lists rooms and adds comments', async () => {
    const listed = await invoke(CHAT_FIRST_TOOL_NAMES.collabListRooms, {});
    expect(listed.data.rooms[0].id).toBe('room-1');

    const created = await invoke(CHAT_FIRST_TOOL_NAMES.collabCreateRoom, { name: 'Thesis' });
    expect(created.data.roomId).toBe('room-1');

    const comment = await invoke(CHAT_FIRST_TOOL_NAMES.collabAddComment, {
      roomId: 'room-1',
      body: 'Looks good',
    });
    expect(comment.data.commentId).toBe('comment-1');
  });

  it('reports image editing as unconfigured instead of throwing', async () => {
    const result = await invoke(CHAT_FIRST_TOOL_NAMES.imageEdit, { prompt: 'remove background' });
    expect(result.ok).toBe(false);
    expect(result.code).toBe('NOT_CONFIGURED');
  });

  it('runs a configured image edit and returns its persisted file id', async () => {
    api.createImageEditProviderFromEnv.mockReturnValueOnce({});
    api.prepareImageEditRequest.mockResolvedValueOnce({ conversationId: 'convo-1' });
    api.editImage.mockResolvedValueOnce({
      model: 'image-model',
      provider: 'test',
      images: [{ buffer: Buffer.from('image'), mime: 'image/png', width: 10, height: 10 }],
    });

    const result = await invoke(CHAT_FIRST_TOOL_NAMES.imageEdit, {
      prompt: 'change the background',
      operation: 'replace_background',
    });
    expect(result.ok).toBe(true);
    expect(result.data.fileId).toBe('file-1');
    expect(result.data.images).toBe(1);
  });

  it('returns validation and not-found errors for bad input', async () => {
    expect((await invoke(CHAT_FIRST_TOOL_NAMES.studyCreateSet, { topic: '   ' })).code).toBe(
      'VALIDATION',
    );
    expect((await invoke(CHAT_FIRST_TOOL_NAMES.taskCreate, { title: '   ' })).code).toBe(
      'VALIDATION',
    );
    expect(
      (await invoke(CHAT_FIRST_TOOL_NAMES.officeCreateDocument, { kind: 'doc', prompt: '   ' }))
        .code,
    ).toBe('VALIDATION');
    expect((await invoke(CHAT_FIRST_TOOL_NAMES.audioOverviewCreate, { prompt: '   ' })).code).toBe(
      'VALIDATION',
    );
    expect((await invoke(CHAT_FIRST_TOOL_NAMES.collabCreateRoom, { name: '   ' })).code).toBe(
      'VALIDATION',
    );
    db.completeTask.mockResolvedValueOnce(null);
    expect((await invoke(CHAT_FIRST_TOOL_NAMES.taskComplete, { taskId: 'missing' })).code).toBe(
      'NOT_FOUND',
    );
    db.getCollabRoomForUser.mockResolvedValueOnce(null);
    expect(
      (
        await invoke(CHAT_FIRST_TOOL_NAMES.collabAddComment, {
          roomId: 'missing',
          body: 'hello',
        })
      ).code,
    ).toBe('NOT_FOUND');
  });

  it('routes connector and browser tool requests through their providers', async () => {
    const connector = await createChatFirstTools({
      toolNames: ['connector_gmail_list_mail'],
      userId: 'user-1',
      req,
    });
    expect(connector).toEqual([]);

    const browser = await createChatFirstTools({
      toolNames: ['browser_navigate'],
      userId: 'user-1',
      req,
    });
    expect(browser).toEqual([]);
  });

  it('analyzes CSV data deterministically', async () => {
    const result = await invoke(CHAT_FIRST_TOOL_NAMES.dataLabAnalyze, {
      text: 'name,score\nAsha,90\nRavi,80\n',
    });
    expect(result.ok).toBe(true);
    expect(result.toolId).toBe('data-lab');
    expect(result.data.rows).toBe(2);
    expect(result.data.engine).toBe('csv');
    expect(result.data.columns).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'score', type: 'number', mean: 85, sum: 170 }),
      ]),
    );
    expect((await invoke(CHAT_FIRST_TOOL_NAMES.dataLabAnalyze, { text: '   ' })).code).toBe(
      'VALIDATION',
    );
  });

  it('uses the Python sandbox for data_lab_analyze when configured and falls back on failure', async () => {
    const pythonRunner = jest.fn(async () => ({
      stdout: '{"rows": 2, "columns": {"score": {"mean": 85}}}',
      stderr: '',
      exitCode: 0,
    }));
    api.createDataLabPythonRunner.mockReturnValueOnce(pythonRunner);
    const result = await invoke(CHAT_FIRST_TOOL_NAMES.dataLabAnalyze, {
      text: 'name,score\nAsha,90\nRavi,80\n',
    });
    expect(result.ok).toBe(true);
    expect(result.data.engine).toBe('python');
    expect(result.data.pythonSummary).toEqual({ rows: 2, columns: { score: { mean: 85 } } });
    expect(pythonRunner).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        table: {
          columns: ['name', 'score'],
          rows: [
            ['Asha', '90'],
            ['Ravi', '80'],
          ],
        },
      }),
    );

    api.createDataLabPythonRunner.mockReturnValueOnce(
      jest.fn(async () => {
        throw new Error('sandbox down');
      }),
    );
    const fallback = await invoke(CHAT_FIRST_TOOL_NAMES.dataLabAnalyze, {
      text: 'name,score\nAsha,90\n',
    });
    expect(fallback.ok).toBe(true);
    expect(fallback.data.engine).toBe('csv');
  });

  it('creates deep research plans, canvas drafts and voice guides', async () => {
    const plan = await invoke(CHAT_FIRST_TOOL_NAMES.deepResearchCreate, {
      topic: 'Solar cells',
      templateId: 'academic',
    });
    expect(plan.ok).toBe(true);
    expect(plan.data.steps).toHaveLength(3);
    expect(plan.data.templateId).toBe('academic');
    expect(plan.data.runId).toBe('draft-1');
    expect(plan.data.status).toBe('plan_ready');
    expect(plan.url).toBe('/deep-research?runId=draft-1');
    expect(db.createIndiaRecord).toHaveBeenCalledWith(
      'user-1',
      'deep_research_run',
      expect.objectContaining({
        topic: 'Solar cells',
        templateId: 'academic',
        status: 'plan_ready',
      }),
    );

    const draft = await invoke(CHAT_FIRST_TOOL_NAMES.canvasCreateDraft, {
      prompt: 'Write a blog intro',
    });
    expect(draft.ok).toBe(true);
    expect(draft.data.artifactId).toBe('artifact-1');
    expect(draft.data.draftId).toBe('artifact-1');
    expect(draft.url).toBe('/canvas?artifactId=artifact-1');
    expect(db.createArtifact).toHaveBeenCalledWith(
      expect.objectContaining({
        user: 'user-1',
        type: 'document',
        metadata: expect.objectContaining({ prompt: 'Write a blog intro' }),
      }),
    );
    expect(db.createArtifactVersion).toHaveBeenCalledWith(
      expect.objectContaining({
        artifactId: 'artifact-1',
        language: 'canvas',
        createdBy: 'user-1',
        expectedVersion: 0,
      }),
    );

    const voice = await invoke(CHAT_FIRST_TOOL_NAMES.voiceOpenGuide, { topic: 'Physics' });
    expect(voice.ok).toBe(true);
    expect(voice.url).toBe('/voice');
    expect(voice.summary).toContain('Physics');
    expect(voice.data.modes).toEqual(['voice-conversation']);
    expect(voice.data.capabilities.length).toBeGreaterThan(0);
  });

  it('lists and creates workflows and developer resources', async () => {
    const listed = await invoke(CHAT_FIRST_TOOL_NAMES.workflowList, {});
    expect(listed.data.workflows[0].name).toBe('Nightly digest');
    const created = await invoke(CHAT_FIRST_TOOL_NAMES.workflowCreate, { name: 'Digest' });
    expect(created.ok).toBe(true);
    expect(created.data.workflowId).toBe('wf-2');
    expect(db.createWorkflow).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Digest', createdBy: 'user-1' }),
    );
    expect((await invoke(CHAT_FIRST_TOOL_NAMES.workflowCreate, { name: '  ' })).code).toBe(
      'VALIDATION',
    );

    const keys = await invoke(CHAT_FIRST_TOOL_NAMES.developerListApiKeys, {});
    expect(keys.ok).toBe(true);
    expect(keys.data.keys[0].keyPrefix).toBe('sk-1');
    expect(keys.data.keys[0].key).toBeUndefined();

    const usage = await invoke(CHAT_FIRST_TOOL_NAMES.developerGetUsage, {});
    expect(usage.ok).toBe(true);
    expect(usage.data.totalTokens).toBe(150);
  });

  it('rate limits tool calls with a structured error', async () => {
    mockRateCheck.mockReturnValueOnce({
      allowed: false,
      limit: 60,
      remaining: 0,
      retryAfterMs: 5000,
    });
    const result = await invoke(CHAT_FIRST_TOOL_NAMES.studyListSets, {});
    expect(result.ok).toBe(false);
    expect(result.code).toBe('RATE_LIMITED');
  });

  it('runs generic action tools through the shared handler map', async () => {
    const result = await invoke('today_actions', { action: 'summary' });
    expect(result).toMatchObject({
      ok: true,
      toolId: 'today',
      toolName: 'today_actions',
      title: 'Today',
      summary: 'Planned summary.',
      data: { action: 'summary', userId: 'user-1' },
      url: '/today',
    });
  });

  it('runs code_run through the code execution tool when configured and reports NOT_CONFIGURED otherwise', async () => {
    const services = await actionServicesForTest();
    const keys = [
      'LIBRECHAT_CODE_BASEURL',
      'BAANZON_CODE_BASEURL',
      'BAANZON_CODE_BASEURL_STATEFUL',
      'BAANZON_CODE_API_KEY',
      'CODEAPI_AUTH_PROVIDER',
      'CODEAPI_JWT_ENABLED',
    ];
    const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
    try {
      for (const key of keys) {
        delete process.env[key];
      }
      await expect(
        services.runCode({ code: 'print(1)', language: 'py', userId: 'user-1', req }),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_CONFIGURED' });

      process.env.LIBRECHAT_CODE_BASEURL = 'http://code.test/v1';
      mockCodeInvoke.mockResolvedValueOnce('stdout:\n42\nstderr:\nwarn\n');
      const result = await services.runCode({
        code: 'print(42)',
        language: 'python',
        userId: 'user-1',
        req,
      });
      expect(result).toEqual({ stdout: '42', stderr: 'warn', exitCode: 0 });
      expect(mockCreateCodeExecutionTool).toHaveBeenCalledWith(
        expect.objectContaining({
          user_id: 'user-1',
          baseUrl: 'http://code.test/v1',
          statefulSessions: false,
        }),
      );
      expect(mockCodeInvoke).toHaveBeenCalledWith({ lang: 'py', code: 'print(42)' });

      await expect(
        services.runCode({ code: 'x', language: 'cobol', userId: 'user-1', req }),
      ).resolves.toMatchObject({ ok: false, code: 'VALIDATION' });
    } finally {
      for (const key of keys) {
        if (previous[key] === undefined) {
          delete process.env[key];
        } else {
          process.env[key] = previous[key];
        }
      }
    }
  });

  it('runs MCP tools through the MCP service and reports unconfigured servers', async () => {
    const services = await actionServicesForTest();
    await expect(
      services.runMcpTool({
        userId: 'user-1',
        serverName: 'demo',
        toolName: 'echo',
        args: {},
        req,
      }),
    ).resolves.toMatchObject({ ok: false, code: 'NOT_FOUND' });

    mockResolveAllMcpConfigs.mockResolvedValueOnce({ demo: { url: 'http://mcp.test' } });
    const invoke = jest.fn(async () => ({ content: 'ok' }));
    mcpService.createMCPTool.mockResolvedValueOnce({ invoke });
    const result = await services.runMcpTool({
      userId: 'user-1',
      serverName: 'demo',
      toolName: 'echo',
      args: { text: 'hi' },
      req,
    });
    expect(result).toEqual({ result: { content: 'ok' } });
    expect(mcpService.createMCPTool).toHaveBeenCalledWith(
      expect.objectContaining({ serverName: 'demo', provider: 'agents' }),
    );
    expect(invoke).toHaveBeenCalledWith(
      { text: 'hi' },
      expect.objectContaining({ metadata: {}, configurable: expect.any(Object) }),
    );
  });

  it('returns OAuth handoff guidance when an MCP tool needs authorization', async () => {
    const services = await actionServicesForTest();
    mockResolveAllMcpConfigs.mockResolvedValueOnce({ demo: { url: 'http://mcp.test' } });
    mcpService.createMCPTool.mockResolvedValueOnce({
      invoke: jest.fn(async () => {
        throw Object.assign(new Error('OAuth authentication required'), {
          code: 'MCP_OAUTH_REQUIRED',
        });
      }),
    });
    const result = await services.runMcpTool({
      userId: 'user-1',
      serverName: 'demo',
      toolName: 'echo',
      args: {},
      req,
    });
    expect(result).toMatchObject({
      ok: false,
      code: 'OAUTH_REQUIRED',
      serverName: 'demo',
      toolName: 'echo',
      oauth_url: '/mcp?server=demo&connect=oauth',
      action: 'open_mcp',
    });
    expect(result.summary).toContain('/mcp?server=demo&connect=oauth');
  });

  it('ignores unknown tool names', async () => {
    await expect(
      createChatFirstTools({ toolNames: ['unknown_tool'], userId: 'user-1', req }),
    ).resolves.toEqual([]);
  });
});
