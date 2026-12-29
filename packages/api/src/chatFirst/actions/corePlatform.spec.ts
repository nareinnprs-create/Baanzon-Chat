import { createCorePlatformActionHandlers } from './corePlatform';

const ctx = { userId: 'user-1' };

describe('createCorePlatformActionHandlers', () => {
  describe('insights_actions', () => {
    it('returns usage totals and aggregates metered breakdown records', async () => {
      const db = {
        getMessageUsageSummary: jest.fn().mockResolvedValue({
          messages: 12,
          tokensIn: 100,
          tokensOut: 50,
          totalTokens: 150,
        }),
        listUsageRecords: jest.fn().mockResolvedValue([
          { key: 'messages', value: 2, unit: 'count' },
          { key: 'messages', value: 3, unit: 'count' },
          { key: 'tokens', value: 70, unit: 'tokens' },
        ]),
      };
      const handlers = createCorePlatformActionHandlers({ db });

      const usage = await handlers.insights_actions({ action: 'usage' }, ctx);
      expect(usage).toMatchObject({
        ok: true,
        url: '/insights',
        data: { messages: 12, tokensIn: 100, tokensOut: 50, totalTokens: 150 },
      });

      const breakdown = await handlers.insights_actions(
        { action: 'breakdown', range: '7d' },
        { ...ctx, now: () => new Date('2026-12-25T00:00:00.000Z') },
      );
      expect(db.listUsageRecords).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'user-1',
          from: new Date('2026-12-18T00:00:00.000Z'),
        }),
      );
      expect(breakdown).toMatchObject({
        ok: true,
        url: '/insights',
        data: {
          totals: { messages: 12, tokensIn: 100, tokensOut: 50, totalTokens: 150 },
          breakdown: [
            { key: 'messages', total: 5, unit: 'count', count: 2 },
            { key: 'tokens', total: 70, unit: 'tokens', count: 1 },
          ],
        },
      });
    });

    it('returns totals with a note when no breakdown method exists', async () => {
      const db = {
        getMessageUsageSummary: jest.fn().mockResolvedValue({
          messages: 3,
          tokensIn: 10,
          tokensOut: 5,
          totalTokens: 15,
        }),
      };
      const handlers = createCorePlatformActionHandlers({ db });
      const result = await handlers.insights_actions({ action: 'breakdown' }, ctx);
      expect(result).toMatchObject({
        ok: true,
        data: {
          messages: 3,
          totalTokens: 15,
          note: 'Detailed usage breakdown is not available on this deployment.',
        },
      });
    });

    it('returns NOT_CONFIGURED when no usage methods exist', async () => {
      const handlers = createCorePlatformActionHandlers({ db: {} });
      await expect(handlers.insights_actions({ action: 'usage' }, ctx)).resolves.toMatchObject({
        ok: false,
        code: 'NOT_CONFIGURED',
      });
    });
  });

  describe('personalization_actions', () => {
    function setupPersonalization() {
      let stored: any = {
        customInstructions: '',
        responseStyle: 'default',
        customStyleId: null,
        applyToNewChats: true,
        savedInfo: [],
        pronunciation: [],
        customStyles: [],
      };
      const db = {
        getUserPersonalizationProfile: jest.fn(async () => stored),
        updateUserPersonalizationProfile: jest.fn(async (_userId: string, update: any) => {
          stored = { ...stored, ...update };
          return stored;
        }),
      };
      return { db, handlers: createCorePlatformActionHandlers({ db }) };
    }

    it('gets, updates, previews and lists styles through the existing handlers', async () => {
      const { handlers, db } = setupPersonalization();

      const got = await handlers.personalization_actions({ action: 'get_profile' }, ctx);
      expect(got).toMatchObject({
        ok: true,
        url: '/personalization',
        data: { profile: { responseStyle: 'default' } },
      });

      const updated = await handlers.personalization_actions(
        { action: 'update_profile', customInstructions: 'Be concise.' },
        ctx,
      );
      expect(db.updateUserPersonalizationProfile).toHaveBeenCalledWith('user-1', {
        customInstructions: 'Be concise.',
      });
      expect(updated).toMatchObject({
        ok: true,
        data: { profile: { customInstructions: 'Be concise.' } },
      });

      const preview = await handlers.personalization_actions(
        { action: 'preview', text: 'Hello world' },
        ctx,
      );
      expect(preview).toMatchObject({
        ok: true,
        data: { text: 'Hello world' },
      });
      expect(String(preview.data?.prompt)).toContain('Be concise.');

      const listed = await handlers.personalization_actions({ action: 'list_styles' }, ctx);
      expect(listed).toMatchObject({
        ok: true,
        data: { styles: { custom: [] } },
      });
    });

    it('creates a custom style from name and prompt and validates input', async () => {
      const { handlers } = setupPersonalization();

      const created = await handlers.personalization_actions(
        {
          action: 'create_style',
          name: 'Editor',
          prompt: 'Edit for clarity.',
        },
        ctx,
      );
      expect(created).toMatchObject({
        ok: true,
        data: { style: { name: 'Editor', instructions: 'Edit for clarity.' } },
      });

      const missing = await handlers.personalization_actions(
        { action: 'create_style', name: 'Editor' },
        ctx,
      );
      expect(missing).toMatchObject({ ok: false, code: 'VALIDATION' });
    });

    it('returns NOT_CONFIGURED without db personalization methods', async () => {
      const handlers = createCorePlatformActionHandlers({ db: {} });
      await expect(
        handlers.personalization_actions({ action: 'get_profile' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_CONFIGURED' });
    });
  });

  describe('agents_actions', () => {
    const agent = {
      id: 'agent_1',
      name: 'Study Buddy',
      description: 'Helps study',
      instructions: 'Be helpful',
      provider: 'agents',
      model: 'baanzon-intelligence',
      author: 'user-1',
      tools: [],
    };

    function setupAgents() {
      const db = {
        getAgents: jest.fn().mockResolvedValue([agent]),
        getAgent: jest.fn(async ({ id }: { id: string }) => (id === agent.id ? agent : null)),
        createAgent: jest.fn(async (data: any) => ({ ...data, _id: 'mongo-1' })),
        listSkills: jest.fn().mockResolvedValue({
          skills: [{ _id: 'skill-1', name: 'notes', description: 'Notes skill' }],
        }),
        getUserById: jest.fn().mockResolvedValue({ skillStates: { 'skill-1': false } }),
        updateUser: jest.fn(async (_userId: string, update: any) => ({ ...update })),
      };
      return { db, handlers: createCorePlatformActionHandlers({ db }) };
    }

    it('lists, gets, creates and runs agents', async () => {
      const { handlers, db } = setupAgents();

      const listed = await handlers.agents_actions({ action: 'list_agents' }, ctx);
      expect(db.getAgents).toHaveBeenCalledWith({ author: 'user-1' });
      expect(listed).toMatchObject({
        ok: true,
        url: '/agents',
        data: { agents: [{ id: 'agent_1', name: 'Study Buddy' }] },
      });

      const got = await handlers.agents_actions({ action: 'get_agent', agentId: 'agent_1' }, ctx);
      expect(got).toMatchObject({ ok: true, data: { agent: { id: 'agent_1' } } });

      const created = await handlers.agents_actions(
        {
          action: 'create_agent',
          name: 'New Agent',
          instructions: 'Do things',
          description: 'A description',
        },
        ctx,
      );
      expect(db.createAgent).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'New Agent',
          instructions: 'Do things',
          provider: 'agents',
          model: 'baanzon-intelligence',
          tools: [],
          author: 'user-1',
        }),
      );
      expect(created).toMatchObject({
        ok: true,
        data: { agent: { name: 'New Agent', instructions: 'Do things' } },
      });

      const run = await handlers.agents_actions(
        { action: 'run_agent', agentId: 'agent_1', prompt: 'Quiz me' },
        ctx,
      );
      expect(run).toMatchObject({
        ok: true,
        url: '/c/new?agent_id=agent_1',
        data: { agentId: 'agent_1', prompt: 'Quiz me' },
        clientAction: { type: 'runAgent', agentId: 'agent_1', prompt: 'Quiz me' },
      });
    });

    it('rejects access to another user agent and missing agents', async () => {
      const db = {
        getAgent: jest.fn().mockResolvedValue({ ...agent, author: 'other-user' }),
      };
      const handlers = createCorePlatformActionHandlers({ db });
      await expect(
        handlers.agents_actions({ action: 'run_agent', agentId: 'agent_1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'FORBIDDEN' });

      db.getAgent.mockResolvedValue(null);
      await expect(
        handlers.agents_actions({ action: 'get_agent', agentId: 'agent_1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_FOUND' });
    });

    it('validates create_agent input', async () => {
      const { handlers } = setupAgents();
      await expect(
        handlers.agents_actions({ action: 'create_agent', name: 'Only name' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'VALIDATION' });
    });

    it('lists skills and toggles skill preferences', async () => {
      const { handlers, db } = setupAgents();

      const listed = await handlers.agents_actions({ action: 'list_skills' }, ctx);
      expect(listed).toMatchObject({
        ok: true,
        data: { skills: [{ id: 'skill-1', name: 'notes' }] },
      });

      const enabled = await handlers.agents_actions(
        { action: 'enable_skill', skillId: 'skill-2', enabled: true },
        ctx,
      );
      expect(db.updateUser).toHaveBeenCalledWith('user-1', {
        skillStates: { 'skill-1': false, 'skill-2': true },
      });
      expect(enabled).toMatchObject({
        ok: true,
        data: { skillId: 'skill-2', enabled: true },
      });
    });

    it('returns NOT_CONFIGURED for enable_skill without db preference methods', async () => {
      const handlers = createCorePlatformActionHandlers({ db: {} });
      await expect(
        handlers.agents_actions({ action: 'enable_skill', skillId: 'skill-1' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_CONFIGURED' });
    });
  });

  describe('billing_actions', () => {
    it('reports subscription status, credits and entitlements', async () => {
      const db = {
        getUserById: jest.fn().mockResolvedValue({
          subscriptionTier: 'PRO',
          subscriptionStatus: 'active',
          subscriptionProduct: 'pro',
          packCredits: 50,
          studentStatus: 'verified',
        }),
        findBalanceByUser: jest.fn().mockResolvedValue({ tokenCredits: 1200 }),
        listPlanEntitlements: jest
          .fn()
          .mockResolvedValue([{ plan: 'pro', resource: 'agentCompute' }]),
      };
      const handlers = createCorePlatformActionHandlers({ db });
      const result = await handlers.billing_actions({ action: 'status' }, ctx);
      expect(result).toMatchObject({
        ok: true,
        url: '/billing',
        data: {
          tier: 'pro',
          effectiveTier: 'pro',
          status: 'active',
          product: 'pro',
          packCredits: 50,
          tokenCredits: 1200,
          studentStatus: 'verified',
          entitlements: [{ plan: 'pro', resource: 'agentCompute' }],
        },
      });
    });

    it('uses the request user when provided and lists plans', async () => {
      const getPlans = jest.fn().mockResolvedValue([{ id: 'lite', price: 299 }]);
      const handlers = createCorePlatformActionHandlers({
        db: {},
        services: { getPlans },
      });
      const status = await handlers.billing_actions(
        { action: 'status' },
        {
          userId: 'user-1',
          req: { user: { subscriptionTier: 'lite', subscriptionStatus: 'canceled' } },
        },
      );
      expect(status).toMatchObject({
        ok: true,
        data: { tier: 'lite', effectiveTier: 'free', status: 'canceled' },
      });

      const plans = await handlers.billing_actions({ action: 'plans' }, ctx);
      expect(getPlans).toHaveBeenCalledWith({ userId: 'user-1', req: undefined });
      expect(plans).toMatchObject({
        ok: true,
        url: '/billing',
        data: { plans: [{ id: 'lite', price: 299 }], pricingUrl: '/billing' },
      });
    });
  });

  describe('mcp_actions', () => {
    it('lists servers and tools through injected controller-style services', async () => {
      const getMCPServersList = jest.fn(async (_req: any, res: any) =>
        res.json({
          files: {
            title: 'Files',
            description: 'File server',
            iconPath: 'file.svg',
            headers: { Authorization: 'secret' },
          },
        }),
      );
      const getMCPTools = jest.fn(async (_req: any, res: any) =>
        res.json({
          servers: {
            files: {
              name: 'files',
              authenticated: true,
              tools: [{ name: 'list_files', description: 'List files' }],
            },
          },
        }),
      );
      const handlers = createCorePlatformActionHandlers({
        db: {},
        services: { getMCPServersList, getMCPTools },
      });

      const servers = await handlers.mcp_actions({ action: 'list_servers' }, ctx);
      expect(getMCPServersList.mock.calls[0][0].user.id).toBe('user-1');
      expect(servers).toMatchObject({
        ok: true,
        url: '/mcp',
        data: {
          servers: [
            { name: 'files', title: 'Files', description: 'File server', icon: 'file.svg' },
          ],
        },
      });
      expect(JSON.stringify(servers)).not.toContain('secret');

      const tools = await handlers.mcp_actions({ action: 'list_tools' }, ctx);
      expect(tools).toMatchObject({
        ok: true,
        data: {
          servers: [
            {
              name: 'files',
              tools: [{ name: 'list_files', description: 'List files' }],
            },
          ],
        },
      });
    });

    it('runs a tool via runMcpTool and returns NOT_CONFIGURED when absent', async () => {
      const runMcpTool = jest.fn().mockResolvedValue({ result: { files: ['a.txt'] } });
      const configured = createCorePlatformActionHandlers({
        db: {},
        services: { runMcpTool },
      });
      const result = await configured.mcp_actions(
        { action: 'run_tool', serverName: 'files', toolName: 'list_files', args: { dir: '/' } },
        ctx,
      );
      expect(runMcpTool).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'user-1',
          serverName: 'files',
          toolName: 'list_files',
          args: { dir: '/' },
        }),
      );
      expect(result).toMatchObject({
        ok: true,
        data: { serverName: 'files', toolName: 'list_files', result: { files: ['a.txt'] } },
      });

      const unconfigured = createCorePlatformActionHandlers({ db: {} });
      await expect(
        unconfigured.mcp_actions(
          { action: 'run_tool', serverName: 'files', toolName: 'list_files' },
          ctx,
        ),
      ).resolves.toEqual({
        ok: false,
        code: 'NOT_CONFIGURED',
        summary: 'MCP tool execution is not configured on this deployment.',
      });
      await expect(
        unconfigured.mcp_actions({ action: 'list_servers' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_CONFIGURED' });
    });

    it('preserves OAuth handoff fields from a failed MCP tool call', async () => {
      const oauthUrl = '/mcp?server=demo&connect=oauth';
      const runMcpTool = jest.fn().mockResolvedValue({
        ok: false,
        code: 'OAUTH_REQUIRED',
        summary: 'demo needs you to connect your account.',
        oauth_url: oauthUrl,
        oauthUrl,
        serverName: 'demo',
        toolName: 'echo',
        action: 'open_mcp',
        url: oauthUrl,
        clientAction: { type: 'open_mcp', url: oauthUrl },
      });
      const handlers = createCorePlatformActionHandlers({
        db: {},
        services: { runMcpTool },
      });

      const result = await handlers.mcp_actions(
        { action: 'run_tool', serverName: 'demo', toolName: 'echo' },
        ctx,
      );

      expect(result).toMatchObject({
        ok: false,
        code: 'OAUTH_REQUIRED',
        oauth_url: oauthUrl,
        oauthUrl,
        action: 'open_mcp',
        url: oauthUrl,
        clientAction: { type: 'open_mcp', url: oauthUrl },
        serverName: 'demo',
        toolName: 'echo',
      });
    });

    it('derives the open_mcp clientAction when only oauth_url is returned', async () => {
      const runMcpTool = jest.fn().mockResolvedValue({
        ok: false,
        code: 'OAUTH_REQUIRED',
        summary: 'Connect your account.',
        oauth_url: '/mcp?server=demo&connect=oauth',
      });
      const handlers = createCorePlatformActionHandlers({
        db: {},
        services: { runMcpTool },
      });

      const result = await handlers.mcp_actions(
        { action: 'run_tool', serverName: 'demo', toolName: 'echo' },
        ctx,
      );

      expect(result.clientAction).toEqual({
        type: 'open_mcp',
        url: '/mcp?server=demo&connect=oauth',
      });
    });
  });

  describe('role_actions', () => {
    it('lists roles and switches to a valid role', async () => {
      const handlers = createCorePlatformActionHandlers({ db: {} });
      const list = await handlers.role_actions({ action: 'list' }, ctx);
      expect(list).toMatchObject({ ok: true, url: '/tools' });
      expect((list.data?.roles as any[]).map((role) => role.id)).toEqual([
        'student',
        'medical',
        'engineering',
        'research',
        'business',
        'sme',
      ]);

      const set = await handlers.role_actions({ action: 'set', role: 'student' }, ctx);
      expect(set).toMatchObject({
        ok: true,
        url: '/tools',
        data: { role: 'student' },
        clientAction: { type: 'setRole', role: 'student' },
      });

      await expect(
        handlers.role_actions({ action: 'set', role: 'astronaut' }, ctx),
      ).resolves.toMatchObject({ ok: false, code: 'VALIDATION' });
    });
  });

  describe('admin_actions', () => {
    const adminCtx = { userId: 'admin-1', req: { user: { id: 'admin-1', role: 'ADMIN' } } };

    it('forbids non-admin callers for every admin action', async () => {
      const handlers = createCorePlatformActionHandlers({
        db: { listAuditLogPage: jest.fn() },
      });
      for (const action of ['audit_summary', 'users_lookup', 'retention_status']) {
        await expect(handlers.admin_actions({ action, q: 'someone' }, ctx)).resolves.toEqual({
          ok: false,
          code: 'FORBIDDEN',
          summary: 'Admin role required.',
        });
      }
    });

    it('returns audit summary and retention status for admins', async () => {
      const db = {
        listAuditLogPage: jest.fn().mockResolvedValue({
          entries: [{ id: 'e1', action: 'login' }],
          total: 42,
          nextCursor: 7,
        }),
        listRetentionPolicies: jest.fn().mockResolvedValue([{ id: 'p1', conversationDays: 30 }]),
      };
      const handlers = createCorePlatformActionHandlers({ db });

      const audit = await handlers.admin_actions({ action: 'audit_summary', limit: 5 }, adminCtx);
      expect(db.listAuditLogPage).toHaveBeenCalledWith(undefined, { limit: 5 });
      expect(audit).toMatchObject({
        ok: true,
        url: '/admin',
        data: { entries: [{ id: 'e1' }], total: 42, nextCursor: 7, limit: 5 },
      });

      const retention = await handlers.admin_actions({ action: 'retention_status' }, adminCtx);
      expect(retention).toMatchObject({
        ok: true,
        data: { policies: [{ id: 'p1', conversationDays: 30 }] },
      });
    });

    it('looks up users without leaking sensitive fields', async () => {
      const db = {
        searchUsers: jest.fn().mockResolvedValue([
          {
            _id: 'u1',
            id: 'u1',
            name: 'Asha',
            email: 'asha@example.com',
            username: 'asha',
            role: 'USER',
            password: 'hashed-password',
            totpSecret: 'secret',
          },
        ]),
      };
      const handlers = createCorePlatformActionHandlers({ db });
      const result = await handlers.admin_actions({ action: 'users_lookup', q: 'asha' }, adminCtx);
      expect(result).toMatchObject({
        ok: true,
        data: {
          users: [
            {
              id: 'u1',
              name: 'Asha',
              email: 'asha@example.com',
              username: 'asha',
              role: 'USER',
            },
          ],
        },
      });
      expect(JSON.stringify(result)).not.toContain('password');
      expect(JSON.stringify(result)).not.toContain('totpSecret');
    });

    it('returns NOT_CONFIGURED when no admin data method exists', async () => {
      const handlers = createCorePlatformActionHandlers({ db: {} });
      await expect(
        handlers.admin_actions({ action: 'audit_summary' }, adminCtx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_CONFIGURED' });
      await expect(
        handlers.admin_actions({ action: 'users_lookup', q: 'a' }, adminCtx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_CONFIGURED' });
      await expect(
        handlers.admin_actions({ action: 'retention_status' }, adminCtx),
      ).resolves.toMatchObject({ ok: false, code: 'NOT_CONFIGURED' });
    });
  });

  describe('web_search_run', () => {
    it('returns NOT_CONFIGURED without a search service', async () => {
      const handlers = createCorePlatformActionHandlers({ db: {} });
      await expect(
        handlers.web_search_run({ action: 'search', query: 'gst rates' }, ctx),
      ).resolves.toEqual({
        ok: false,
        code: 'NOT_CONFIGURED',
        summary: 'Web search is not configured on this deployment.',
      });
    });

    it('returns normalized results from an injected web search service', async () => {
      const webSearch = jest.fn().mockResolvedValue({
        results: [
          { title: 'GST', link: 'https://example.com/gst', content: 'GST rates' },
          { title: 'Extra', url: 'https://example.com/extra', snippet: 'Ignored by limit' },
        ],
      });
      const handlers = createCorePlatformActionHandlers({
        db: {},
        services: { webSearch },
      });
      const result = await handlers.web_search_run(
        { action: 'search', query: 'gst rates', limit: 1 },
        ctx,
      );
      expect(webSearch).toHaveBeenCalledWith(
        expect.objectContaining({ query: 'gst rates', limit: 1, userId: 'user-1' }),
      );
      expect(result).toMatchObject({
        ok: true,
        url: '/search',
        data: {
          query: 'gst rates',
          results: [{ title: 'GST', url: 'https://example.com/gst', snippet: 'GST rates' }],
        },
      });
    });
  });

  describe('code_run', () => {
    it('returns NOT_CONFIGURED without a code execution service', async () => {
      const handlers = createCorePlatformActionHandlers({ db: {} });
      await expect(handlers.code_run({ action: 'run', code: 'print(1)' }, ctx)).resolves.toEqual({
        ok: false,
        code: 'NOT_CONFIGURED',
        summary: 'Code execution sandbox is not configured on this deployment.',
      });
    });

    it('returns stdout, stderr and exit code from an injected runner', async () => {
      const runCode = jest.fn().mockResolvedValue({
        stdout: '1\n',
        stderr: '',
        exitCode: 0,
      });
      const handlers = createCorePlatformActionHandlers({
        db: {},
        services: { runCode },
      });
      const result = await handlers.code_run(
        { action: 'run', code: 'print(1)', language: 'python' },
        ctx,
      );
      expect(runCode).toHaveBeenCalledWith(
        expect.objectContaining({
          code: 'print(1)',
          language: 'python',
          userId: 'user-1',
        }),
      );
      expect(result).toMatchObject({
        ok: true,
        url: '/code',
        data: { stdout: '1\n', stderr: '', exitCode: 0, language: 'python' },
      });
      await expect(handlers.code_run({ action: 'run', code: '   ' }, ctx)).resolves.toMatchObject({
        ok: false,
        code: 'VALIDATION',
      });
    });
  });

  describe('file_search_run', () => {
    it('returns NOT_CONFIGURED without a file search service', async () => {
      const handlers = createCorePlatformActionHandlers({ db: {} });
      await expect(
        handlers.file_search_run({ action: 'search', query: 'invoice total' }, ctx),
      ).resolves.toEqual({
        ok: false,
        code: 'NOT_CONFIGURED',
        summary: 'File search is not configured on this deployment.',
      });
    });

    it('returns results from an injected file search service', async () => {
      const fileSearch = jest.fn().mockResolvedValue({
        results: [{ fileId: 'file-1', filename: 'invoice.pdf', content: 'Total: 500', score: 0.9 }],
      });
      const handlers = createCorePlatformActionHandlers({
        db: {},
        services: { fileSearch },
      });
      const result = await handlers.file_search_run(
        { action: 'search', query: 'invoice total', fileIds: ['file-1'], limit: 3 },
        ctx,
      );
      expect(fileSearch).toHaveBeenCalledWith(
        expect.objectContaining({
          query: 'invoice total',
          fileIds: ['file-1'],
          limit: 3,
          userId: 'user-1',
        }),
      );
      expect(result).toMatchObject({
        ok: true,
        url: '/files-search',
        data: {
          query: 'invoice total',
          fileIds: ['file-1'],
          results: [
            { fileId: 'file-1', filename: 'invoice.pdf', content: 'Total: 500', score: 0.9 },
          ],
        },
      });
    });
  });

  it('returns VALIDATION for unknown actions on every tool', async () => {
    const handlers = createCorePlatformActionHandlers({ db: {} });
    for (const toolName of [
      'insights_actions',
      'personalization_actions',
      'agents_actions',
      'billing_actions',
      'mcp_actions',
      'role_actions',
      'web_search_run',
      'code_run',
      'file_search_run',
    ]) {
      await expect(handlers[toolName]({ action: 'nope' }, ctx)).resolves.toMatchObject({
        ok: false,
        code: 'VALIDATION',
      });
    }
  });
});
