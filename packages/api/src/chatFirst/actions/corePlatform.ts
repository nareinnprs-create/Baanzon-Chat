import { randomUUID } from 'crypto';
import {
  CHAT_FIRST_ROLE_PRESETS,
  ENTITLEMENT_PLAN_KEYS,
  isChatFirstRoleId,
} from 'librechat-data-provider';
import type {
  ChatFirstActionContext,
  ChatFirstActionHandler,
  ChatFirstActionHandlerMap,
  ChatFirstActionResult,
} from './types';
import { createPersonalizationHandlers } from '~/personalization';

export interface CorePlatformActionDeps {
  db: any;
  services?: Record<string, any>;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
}

const str = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

const asRecord = (value: unknown): Record<string, unknown> =>
  value != null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

const clampLimit = (value: unknown, fallback: number, max: number): number => {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return Math.min(Math.floor(parsed), max);
};

const notConfigured = (summary: string): ChatFirstActionResult => ({
  ok: false,
  code: 'NOT_CONFIGURED',
  summary,
});

const validation = (summary: string): ChatFirstActionResult => ({
  ok: false,
  code: 'VALIDATION',
  summary,
  error: summary,
});

const unknownAction = (action: unknown): ChatFirstActionResult => ({
  ok: false,
  code: 'VALIDATION',
  summary: `Unknown action ${String(action ?? '').trim()}`,
});

function guarded(fn: ChatFirstActionHandler): ChatFirstActionHandler {
  return async (input, ctx) => {
    try {
      return await fn(input, ctx);
    } catch (error: any) {
      const message = error?.message || 'Action failed.';
      return {
        ok: false,
        code: typeof error?.code === 'string' ? error.code : 'TOOL_ERROR',
        summary: message,
        error: message,
      };
    }
  };
}

interface FakeHttpResult {
  status: number;
  body: any;
}

async function callHttpHandler(handler: any, req: any): Promise<FakeHttpResult> {
  let status = 200;
  let body: any;
  const res: any = {
    headersSent: false,
    status(code: number) {
      status = code;
      return res;
    },
    json(value: unknown) {
      body = value;
      res.headersSent = true;
      return res;
    },
    send(value: unknown) {
      body = value;
      res.headersSent = true;
      return res;
    },
    setHeader() {
      return res;
    },
    end() {
      res.headersSent = true;
      return res;
    },
    once() {
      return res;
    },
    off() {
      return res;
    },
  };
  await handler(req, res);
  return { status, body };
}

function requestUser(ctx: ChatFirstActionContext): Record<string, any> {
  const req = asRecord(ctx.req);
  const user = asRecord(req.user);
  return { ...req, user: { ...user, id: user.id ?? ctx.userId } };
}

function parseRangeStart(range: unknown, now: Date): Date | undefined {
  const text = str(range).toLowerCase();
  const days = /^(\d{1,3})d$/.exec(text);
  if (days) {
    return new Date(now.getTime() - Number(days[1]) * 24 * 60 * 60 * 1000);
  }
  if (text === 'today') {
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    return start;
  }
  return undefined;
}

function agentIdOf(agent: any): string {
  return String(agent?.id ?? agent?._id?.toString?.() ?? agent?._id ?? '');
}

function agentAuthorId(agent: any): string {
  const author = agent?.author;
  if (author && typeof author === 'object') {
    return String(author._id ?? author.id ?? '');
  }
  return String(author ?? '');
}

function serializeAgent(agent: any): Record<string, unknown> {
  return {
    id: agentIdOf(agent),
    name: agent?.name ?? null,
    description: agent?.description ?? null,
    provider: agent?.provider ?? null,
    model: agent?.model ?? null,
    instructions: agent?.instructions ?? null,
    tools: Array.isArray(agent?.tools) ? agent.tools : [],
  };
}

function sanitizeUser(user: any): Record<string, unknown> {
  return {
    id: String(user?.id ?? user?._id?.toString?.() ?? user?._id ?? ''),
    name: user?.name ?? null,
    email: user?.email ?? null,
    username: user?.username ?? null,
    role: user?.role ?? null,
  };
}

function isAdmin(ctx: ChatFirstActionContext): boolean {
  const user = asRecord(asRecord(ctx.req).user);
  return user.role === 'ADMIN' || user.isAdmin === true;
}

function normalizeWebResults(raw: any, limit: number): Record<string, unknown>[] {
  const list = Array.isArray(raw)
    ? raw
    : Array.isArray(raw?.results)
      ? raw.results
      : Array.isArray(raw?.items)
        ? raw.items
        : [];
  return list.slice(0, limit).map((item: any) => ({
    title: String(item?.title ?? item?.name ?? ''),
    url: String(item?.url ?? item?.link ?? ''),
    snippet: String(item?.snippet ?? item?.content ?? item?.description ?? ''),
  }));
}

export function createCorePlatformActionHandlers(
  deps: CorePlatformActionDeps,
): ChatFirstActionHandlerMap {
  const { db, services } = deps;

  const personalization = createPersonalizationHandlers({
    getUserPersonalizationProfile: (userId) => db.getUserPersonalizationProfile(userId),
    updateUserPersonalizationProfile: (userId, update) =>
      db.updateUserPersonalizationProfile(userId, update),
  });

  const callPersonalization = async (
    handler: any,
    ctx: ChatFirstActionContext,
    body: Record<string, unknown> = {},
    params: Record<string, unknown> = {},
  ) => {
    if (
      typeof db.getUserPersonalizationProfile !== 'function' ||
      typeof db.updateUserPersonalizationProfile !== 'function'
    ) {
      return null;
    }
    const req: any = {
      user: { id: ctx.userId },
      body,
      params,
      query: {},
      config: {},
    };
    return await callHttpHandler(handler, req);
  };

  const personalizationResult = (
    http: FakeHttpResult | null,
    onSuccess: (body: any) => ChatFirstActionResult,
  ): ChatFirstActionResult => {
    if (!http) {
      return notConfigured('Personalization is not configured on this deployment.');
    }
    if (http.status >= 400) {
      const message = http.body?.message || http.body?.error || 'Personalization request failed.';
      const code =
        typeof http.body?.code === 'string'
          ? http.body.code
          : http.status === 401
            ? 'UNAUTHORIZED'
            : http.status === 404
              ? 'NOT_FOUND'
              : http.status === 400 || http.status === 409
                ? 'VALIDATION'
                : 'TOOL_ERROR';
      return { ok: false, code, summary: message, error: message };
    }
    return onSuccess(http.body ?? {});
  };

  const insightsActions = guarded(async (input, ctx) => {
    const action = str(input.action).toLowerCase();
    if (action !== 'usage' && action !== 'breakdown') {
      return unknownAction(input.action);
    }
    const now = ctx.now?.() ?? new Date();
    const from = parseRangeStart(input.range, now);
    const hasSummary = typeof db.getMessageUsageSummary === 'function';
    const hasRecords = typeof db.listUsageRecords === 'function';
    if (!hasSummary && !hasRecords) {
      return notConfigured('Usage reporting is not configured on this deployment.');
    }

    let totals: Record<string, number> | undefined;
    if (hasSummary) {
      const usage = await db.getMessageUsageSummary(ctx.userId);
      const tokensIn = Number(usage?.tokensIn) || 0;
      const tokensOut = Number(usage?.tokensOut) || 0;
      totals = {
        messages: Number(usage?.messages) || 0,
        tokensIn,
        tokensOut,
        totalTokens: Number(usage?.totalTokens) || tokensIn + tokensOut,
      };
    }

    if (action === 'usage') {
      const data: Record<string, unknown> = { ...(totals ?? {}) };
      if (input.range !== undefined) {
        data.range = input.range;
      }
      const summary = totals
        ? `${totals.messages} message(s), ${totals.totalTokens} token(s) used.`
        : 'No usage totals are available.';
      return { ok: true, title: 'Usage', summary, data, url: '/insights' };
    }

    if (!hasRecords) {
      return {
        ok: true,
        title: 'Usage Breakdown',
        summary: 'Detailed usage breakdown is not available; showing totals.',
        data: {
          ...(totals ?? {}),
          note: 'Detailed usage breakdown is not available on this deployment.',
        },
        url: '/insights',
      };
    }

    const records = await db.listUsageRecords({
      userId: ctx.userId,
      ...(from ? { from } : {}),
    });
    const byKey = new Map<
      string,
      { key: string; total: number; unit: string | null; count: number }
    >();
    for (const record of Array.isArray(records) ? records : []) {
      const key = String(record?.key ?? 'unknown');
      const entry = byKey.get(key) ?? {
        key,
        total: 0,
        unit: record?.unit ?? null,
        count: 0,
      };
      entry.total += Number(record?.value) || 0;
      entry.count += 1;
      byKey.set(key, entry);
    }
    const breakdown = [...byKey.values()];
    return {
      ok: true,
      title: 'Usage Breakdown',
      summary:
        breakdown.length > 0
          ? `Usage breakdown across ${breakdown.length} meter(s).`
          : 'No metered usage records found.',
      data: {
        ...(totals ? { totals } : {}),
        breakdown,
        ...(input.range !== undefined ? { range: input.range } : {}),
      },
      url: '/insights',
    };
  });

  const personalizationActions = guarded(async (input, ctx) => {
    const action = str(input.action).toLowerCase();
    if (action === 'get_profile') {
      const http = await callPersonalization(personalization.getProfile, ctx);
      return personalizationResult(http, (body) => ({
        ok: true,
        title: 'Personalization',
        summary: 'Loaded personalization profile.',
        data: { profile: body.profile ?? {}, styles: body.styles ?? {} },
        url: '/personalization',
      }));
    }
    if (action === 'update_profile') {
      const { action: _action, ...body } = input;
      const http = await callPersonalization(personalization.updateProfile, ctx, body);
      return personalizationResult(http, (resBody) => ({
        ok: true,
        title: 'Personalization',
        summary: 'Updated personalization profile.',
        data: { profile: resBody.profile ?? {}, styles: resBody.styles ?? {} },
        url: '/personalization',
      }));
    }
    if (action === 'list_styles') {
      const http = await callPersonalization(personalization.listStyles, ctx);
      return personalizationResult(http, (body) => {
        const styles = body.styles ?? {};
        const customCount = Array.isArray(styles.custom) ? styles.custom.length : 0;
        return {
          ok: true,
          title: 'Response Styles',
          summary: `${customCount} custom style(s) available.`,
          data: { styles },
          url: '/personalization',
        };
      });
    }
    if (action === 'create_style') {
      const name = str(input.name);
      const instructions = str(input.instructions) || str(input.prompt);
      if (!name || !instructions) {
        return validation('Provide a style name and instructions.');
      }
      const body: Record<string, unknown> = { name, instructions };
      if (input.description !== undefined) {
        body.description = input.description;
      }
      const http = await callPersonalization(personalization.createStyle, ctx, body);
      return personalizationResult(http, (resBody) => ({
        ok: true,
        title: 'Response Style Created',
        summary: `Created response style "${resBody.style?.name ?? name}".`,
        data: { style: resBody.style ?? null, styles: resBody.styles ?? {} },
        url: '/personalization',
      }));
    }
    if (action === 'preview') {
      const text = str(input.text);
      const profileKeys = [
        'customInstructions',
        'responseStyle',
        'customStyleId',
        'applyToNewChats',
        'savedInfo',
        'pronunciation',
        'customStyles',
      ];
      const body: Record<string, unknown> = {};
      for (const key of profileKeys) {
        if (input[key] !== undefined) {
          body[key] = input[key];
        }
      }
      const http = await callPersonalization(personalization.previewPrompt, ctx, body);
      return personalizationResult(http, (resBody) => ({
        ok: true,
        title: 'Personalization Preview',
        summary: 'Previewed the personalization prompt.',
        data: {
          prompt: resBody.prompt ?? '',
          ...(text ? { text } : {}),
        },
        url: '/personalization',
      }));
    }
    return unknownAction(input.action);
  });

  const findAccessibleAgent = async (
    agentId: string,
    ctx: ChatFirstActionContext,
  ): Promise<{ agent?: any; error?: ChatFirstActionResult }> => {
    if (typeof db.getAgent !== 'function') {
      return { error: notConfigured('Agents are not configured on this deployment.') };
    }
    const agent = await db.getAgent({ id: agentId });
    if (!agent) {
      return { error: { ok: false, code: 'NOT_FOUND', summary: 'Agent not found.' } };
    }
    const ownsAgent = agentAuthorId(agent) === String(ctx.userId);
    const allowedByService =
      typeof services?.canAccessAgent === 'function'
        ? await services.canAccessAgent(agent, ctx)
        : false;
    if (!ownsAgent && !allowedByService) {
      return {
        error: {
          ok: false,
          code: 'FORBIDDEN',
          summary: 'You do not have access to that agent.',
        },
      };
    }
    return { agent };
  };

  const agentsActions = guarded(async (input, ctx) => {
    const action = str(input.action).toLowerCase();
    if (action === 'list_agents') {
      if (typeof db.getAgents !== 'function') {
        return notConfigured('Agents are not configured on this deployment.');
      }
      const agents = await db.getAgents({ author: ctx.userId });
      const list = (Array.isArray(agents) ? agents : []).map(serializeAgent);
      return {
        ok: true,
        title: 'Agents',
        summary: `Found ${list.length} agent(s).`,
        data: { agents: list },
        url: '/agents',
      };
    }
    if (action === 'get_agent') {
      const agentId = str(input.agentId);
      if (!agentId) {
        return validation('Provide an agent id.');
      }
      const { agent, error } = await findAccessibleAgent(agentId, ctx);
      if (error) {
        return error;
      }
      return {
        ok: true,
        title: 'Agent',
        summary: `Loaded agent "${agent?.name ?? agentId}".`,
        data: { agent: serializeAgent(agent) },
        url: '/agents',
      };
    }
    if (action === 'create_agent') {
      const name = str(input.name);
      const instructions = str(input.instructions);
      if (!name || !instructions) {
        return validation('Provide an agent name and instructions.');
      }
      if (typeof db.createAgent !== 'function') {
        return notConfigured('Agents are not configured on this deployment.');
      }
      const provider = str(input.provider) || 'agents';
      const model = str(input.model) || deps.env?.DEFAULT_AGENT_MODEL || 'baanzon-intelligence';
      const agentData: Record<string, unknown> = {
        id: `agent_${randomUUID().replace(/-/g, '').slice(0, 16)}`,
        name,
        description: str(input.description) || undefined,
        instructions,
        provider,
        model,
        tools: [],
        author: ctx.userId,
      };
      const authorName = str(asRecord(asRecord(ctx.req).user).name);
      if (authorName) {
        agentData.authorName = authorName;
      }
      const created = await db.createAgent(agentData);
      if (!created) {
        return { ok: false, code: 'TOOL_ERROR', summary: 'Could not create the agent.' };
      }
      return {
        ok: true,
        title: 'Agent Created',
        summary: `Created agent "${created.name ?? name}".`,
        data: { agent: serializeAgent(created) },
        url: '/agents',
      };
    }
    if (action === 'run_agent') {
      const agentId = str(input.agentId);
      if (!agentId) {
        return validation('Provide an agent id.');
      }
      const { agent, error } = await findAccessibleAgent(agentId, ctx);
      if (error) {
        return error;
      }
      const prompt = str(input.prompt);
      return {
        ok: true,
        title: 'Run Agent',
        summary: `Ready to run agent ${agent?.name ?? agentId}.`,
        data: { agentId, prompt },
        url: `/c/new?agent_id=${encodeURIComponent(agentId)}`,
        clientAction: { type: 'runAgent', agentId, prompt },
      };
    }
    if (action === 'list_skills') {
      let list: any[] | undefined;
      if (typeof services?.listSkills === 'function') {
        const raw = await services.listSkills({
          userId: ctx.userId,
          limit: input.limit,
          req: ctx.req,
        });
        list = Array.isArray(raw) ? raw : Array.isArray(raw?.skills) ? raw.skills : [];
      } else if (typeof db.listSkills === 'function') {
        const raw = await db.listSkills({ userId: ctx.userId, limit: input.limit });
        list = Array.isArray(raw) ? raw : Array.isArray(raw?.skills) ? raw.skills : [];
      } else if (typeof db.getSkills === 'function') {
        const raw = await db.getSkills({ userId: ctx.userId });
        list = Array.isArray(raw) ? raw : Array.isArray(raw?.skills) ? raw.skills : [];
      } else if (typeof db.listSkillsByAccess === 'function') {
        const raw = await db.listSkillsByAccess({ accessibleIds: [] });
        list = Array.isArray(raw?.skills) ? raw.skills : [];
      }
      if (!list) {
        return notConfigured('Skills are not configured on this deployment.');
      }
      const skills = list.map((skill: any) => ({
        id: String(skill?.id ?? skill?._id?.toString?.() ?? skill?._id ?? ''),
        name: skill?.name ?? null,
        displayTitle: skill?.displayTitle ?? null,
        description: skill?.description ?? null,
        category: skill?.category ?? null,
      }));
      return {
        ok: true,
        title: 'Skills',
        summary: `Found ${skills.length} skill(s).`,
        data: { skills },
        url: '/agents',
      };
    }
    if (action === 'enable_skill') {
      const skillId = str(input.skillId);
      if (!skillId) {
        return validation('Provide a skill id.');
      }
      const enabled = input.enabled !== false;
      if (typeof services?.setSkillEnabled === 'function') {
        const result = await services.setSkillEnabled({
          userId: ctx.userId,
          skillId,
          enabled,
          req: ctx.req,
        });
        return {
          ok: true,
          title: enabled ? 'Skill Enabled' : 'Skill Disabled',
          summary: `Skill ${enabled ? 'enabled' : 'disabled'}.`,
          data: { skillId, enabled, ...(result && typeof result === 'object' ? { result } : {}) },
          url: '/agents',
        };
      }
      if (typeof db.getUserById !== 'function' || typeof db.updateUser !== 'function') {
        return notConfigured('Skill preferences are not configured on this deployment.');
      }
      const user = await db.getUserById(ctx.userId, 'skillStates');
      if (!user) {
        return { ok: false, code: 'NOT_FOUND', summary: 'User not found.' };
      }
      const rawStates = user.skillStates;
      const states: Record<string, boolean> =
        rawStates instanceof Map
          ? Object.fromEntries(rawStates)
          : rawStates && typeof rawStates === 'object'
            ? { ...(rawStates as Record<string, boolean>) }
            : {};
      states[skillId] = enabled;
      const updated = await db.updateUser(ctx.userId, { skillStates: states });
      if (!updated) {
        return { ok: false, code: 'TOOL_ERROR', summary: 'Could not update skill preference.' };
      }
      return {
        ok: true,
        title: enabled ? 'Skill Enabled' : 'Skill Disabled',
        summary: `Skill ${enabled ? 'enabled' : 'disabled'}.`,
        data: { skillId, enabled, skillStates: states },
        url: '/agents',
      };
    }
    return unknownAction(input.action);
  });

  const readUserForBilling = async (ctx: ChatFirstActionContext): Promise<any> => {
    let user: any = asRecord(ctx.req).user;
    if (!user?.subscriptionTier && typeof db.getUserById === 'function') {
      try {
        user = (await db.getUserById(ctx.userId)) ?? user;
      } catch {
        // Keep the request user when the lookup fails; billing still reports defaults.
      }
    }
    return user;
  };

  const billingActions = guarded(async (input, ctx) => {
    const action = str(input.action).toLowerCase();
    if (action === 'status') {
      const user = await readUserForBilling(ctx);
      const tier = String(user?.subscriptionTier || user?.tier || 'free').toLowerCase();
      const status = String(user?.subscriptionStatus || 'active').toLowerCase();
      const effectiveTier = status === 'canceled' || status === 'expired' ? 'free' : tier;
      const data: Record<string, unknown> = {
        tier,
        effectiveTier,
        status,
        product: user?.subscriptionProduct ?? null,
        cancelAtPeriodEnd: user?.subscriptionCancelAtPeriodEnd === true,
        currentPeriodEnd: user?.subscriptionCurrentPeriodEnd ?? null,
        packCredits: Number(user?.packCredits) || 0,
        studentStatus: user?.studentStatus ?? null,
        studentVerifiedUntil: user?.studentVerifiedUntil ?? null,
      };
      if (typeof db.findBalanceByUser === 'function') {
        try {
          const balance = await db.findBalanceByUser(ctx.userId);
          if (balance) {
            data.tokenCredits = Number(balance.tokenCredits) || 0;
          }
        } catch {
          // Balance is supplementary; omit it rather than failing the status.
        }
      }
      if (typeof db.listPlanEntitlements === 'function') {
        try {
          const entitlements = await db.listPlanEntitlements();
          if (Array.isArray(entitlements)) {
            data.entitlements = entitlements;
          }
        } catch {
          // Entitlements are supplementary; omit when unavailable.
        }
      }
      return {
        ok: true,
        title: 'Billing',
        summary: `You are on the ${effectiveTier} plan (${status}).`,
        data,
        url: '/billing',
      };
    }
    if (action === 'plans') {
      let plans: unknown;
      if (typeof services?.getPlans === 'function') {
        plans = await services.getPlans({ userId: ctx.userId, req: ctx.req });
      }
      const data: Record<string, unknown> = {
        plans: plans ?? [...ENTITLEMENT_PLAN_KEYS],
        pricingUrl: '/billing',
      };
      const user = await readUserForBilling(ctx);
      if (user?.subscriptionTier) {
        data.currentTier = String(user.subscriptionTier).toLowerCase();
      }
      return {
        ok: true,
        title: 'Plans',
        summary: 'View plan details and pricing in Billing.',
        data,
        url: '/billing',
      };
    }
    return unknownAction(input.action);
  });

  const mcpActions = guarded(async (input, ctx) => {
    const action = str(input.action).toLowerCase();
    if (action === 'list_servers') {
      const service = services?.getMCPServersList ?? services?.listMcpServers;
      if (typeof service !== 'function') {
        return notConfigured('MCP servers are not configured on this deployment.');
      }
      const { status, body } = await callHttpHandler(service, requestUser(ctx));
      if (status >= 400 || body?.error) {
        const message = body?.error || body?.message || 'Could not load MCP servers.';
        return {
          ok: false,
          code: status === 401 ? 'UNAUTHORIZED' : 'MCP_ERROR',
          summary: message,
          error: message,
        };
      }
      let servers: Array<Record<string, unknown>>;
      if (Array.isArray(body)) {
        servers = body.map((server: any) => ({
          name: String(server?.name ?? ''),
          title: server?.title ?? null,
          description: server?.description ?? null,
          icon: server?.iconPath ?? server?.icon ?? '',
        }));
      } else if (Array.isArray(body?.servers)) {
        servers = body.servers.map((server: any) => ({
          name: String(server?.name ?? ''),
          title: server?.title ?? null,
          description: server?.description ?? null,
          icon: server?.iconPath ?? server?.icon ?? '',
        }));
      } else if (body && typeof body === 'object') {
        servers = Object.entries(body).map(([name, config]: [string, any]) => ({
          name,
          title: config?.title ?? null,
          description: config?.description ?? null,
          icon: config?.iconPath ?? config?.icon ?? '',
        }));
      } else {
        servers = [];
      }
      return {
        ok: true,
        title: 'MCP Servers',
        summary: `Found ${servers.length} MCP server(s).`,
        data: { servers },
        url: '/mcp',
      };
    }
    if (action === 'list_tools') {
      const service = services?.getMCPTools ?? services?.listMcpTools;
      if (typeof service !== 'function') {
        return notConfigured('MCP tools are not configured on this deployment.');
      }
      const { status, body } = await callHttpHandler(service, requestUser(ctx));
      if (status >= 400 || body?.error) {
        const message = body?.error || body?.message || 'Could not load MCP tools.';
        return {
          ok: false,
          code: status === 401 ? 'UNAUTHORIZED' : 'MCP_ERROR',
          summary: message,
          error: message,
        };
      }
      const rawServers = body?.servers && typeof body.servers === 'object' ? body.servers : {};
      let toolCount = 0;
      const servers = Object.entries(rawServers).map(([serverName, server]: [string, any]) => {
        const tools = Array.isArray(server?.tools)
          ? server.tools.map((tool: any) => ({
              name: String(tool?.name ?? ''),
              description: tool?.description ?? '',
            }))
          : [];
        toolCount += tools.length;
        return {
          name: String(server?.name ?? serverName),
          icon: server?.icon ?? '',
          authenticated: server?.authenticated !== false,
          tools,
        };
      });
      return {
        ok: true,
        title: 'MCP Tools',
        summary: `Found ${toolCount} MCP tool(s) across ${servers.length} server(s).`,
        data: { servers },
        url: '/mcp',
      };
    }
    if (action === 'run_tool') {
      const serverName = str(input.serverName);
      const toolName = str(input.toolName);
      if (!serverName || !toolName) {
        return validation('Provide a server name and tool name.');
      }
      const runMcpTool = services?.runMcpTool;
      if (typeof runMcpTool !== 'function') {
        return notConfigured('MCP tool execution is not configured on this deployment.');
      }
      const args = asRecord(input.args);
      const raw = await runMcpTool({
        userId: ctx.userId,
        serverName,
        toolName,
        args,
        req: ctx.req,
      });
      if (raw?.ok === false) {
        const message = raw.summary || raw.error || 'MCP tool failed.';
        const oauthUrl =
          typeof raw.oauth_url === 'string'
            ? raw.oauth_url
            : typeof raw.oauthUrl === 'string'
              ? raw.oauthUrl
              : undefined;
        const oauthRequired = raw.code === 'OAUTH_REQUIRED' || Boolean(oauthUrl);
        const clientAction =
          raw.clientAction && typeof raw.clientAction === 'object'
            ? raw.clientAction
            : oauthRequired
              ? { type: 'open_mcp', url: oauthUrl ?? '/mcp' }
              : undefined;
        return {
          ok: false,
          code: typeof raw.code === 'string' ? raw.code : 'MCP_TOOL_ERROR',
          summary: message,
          error: message,
          ...(oauthUrl ? { oauth_url: oauthUrl, oauthUrl } : {}),
          ...(clientAction ? { clientAction } : {}),
          ...(typeof raw.action === 'string' ? { action: raw.action } : {}),
          ...(typeof raw.serverName === 'string' ? { serverName: raw.serverName } : {}),
          ...(typeof raw.toolName === 'string' ? { toolName: raw.toolName } : {}),
          ...(typeof raw.url === 'string' ? { url: raw.url } : {}),
          ...(raw.data !== undefined ? { data: raw.data } : {}),
        };
      }
      const result = raw && typeof raw === 'object' && 'result' in raw ? raw.result : raw;
      return {
        ok: true,
        title: 'MCP Tool',
        summary: `Ran MCP tool ${toolName} on ${serverName}.`,
        data: { serverName, toolName, args, result },
        url: '/mcp',
      };
    }
    return unknownAction(input.action);
  });

  const roleActions = guarded(async (input, ctx) => {
    const action = str(input.action).toLowerCase();
    if (action === 'list') {
      const roles = CHAT_FIRST_ROLE_PRESETS.map((preset) => ({
        id: preset.id,
        title: preset.fallbackTitle,
        description: preset.fallbackDescription,
        workspacePath: preset.workspacePath,
      }));
      return {
        ok: true,
        title: 'Roles',
        summary: `Available roles: ${roles.map((role) => role.id).join(', ')}.`,
        data: { roles, currentRole: str(asRecord(ctx.body).role) || null },
        url: '/tools',
      };
    }
    if (action === 'set') {
      const role = str(input.role).toLowerCase();
      if (!isChatFirstRoleId(role)) {
        return validation(
          `Unknown role. Choose one of: ${CHAT_FIRST_ROLE_PRESETS.map((preset) => preset.id).join(', ')}.`,
        );
      }
      const preset = CHAT_FIRST_ROLE_PRESETS.find((entry) => entry.id === role);
      return {
        ok: true,
        title: 'Role Switched',
        summary: `Switched role to ${preset?.fallbackTitle ?? role}.`,
        data: { role },
        url: '/tools',
        clientAction: { type: 'setRole', role },
      };
    }
    return unknownAction(input.action);
  });

  const adminActions = guarded(async (input, ctx) => {
    if (!isAdmin(ctx)) {
      return { ok: false, code: 'FORBIDDEN', summary: 'Admin role required.' };
    }
    const action = str(input.action).toLowerCase();
    const tenantId = str(asRecord(ctx.req).tenantId) || undefined;

    if (action === 'audit_summary') {
      const limit = clampLimit(input.limit, 20, 100);
      let entries: any[];
      let total: number;
      let nextCursor: number | null | undefined;
      if (typeof services?.listAdminAuditLogs === 'function') {
        const raw = await services.listAdminAuditLogs({
          limit,
          tenantId,
          req: ctx.req,
          userId: ctx.userId,
        });
        entries = Array.isArray(raw) ? raw : Array.isArray(raw?.entries) ? raw.entries : [];
        total = Number(raw?.total ?? entries.length);
        nextCursor = raw?.nextCursor ?? null;
      } else if (typeof db.listAuditLogPage === 'function') {
        const page = await db.listAuditLogPage(tenantId, { limit });
        entries = Array.isArray(page?.entries) ? page.entries : [];
        total = Number(page?.total ?? entries.length);
        nextCursor = page?.nextCursor ?? null;
      } else if (typeof db.listAuditLogs === 'function') {
        const raw = await db.listAuditLogs({ limit });
        entries = Array.isArray(raw) ? raw : Array.isArray(raw?.entries) ? raw.entries : [];
        total = Number(raw?.total ?? entries.length);
      } else if (typeof db.getAuditLogs === 'function') {
        const raw = await db.getAuditLogs({ limit });
        entries = Array.isArray(raw) ? raw : Array.isArray(raw?.entries) ? raw.entries : [];
        total = Number(raw?.total ?? entries.length);
      } else {
        return notConfigured('Audit logs are not configured on this deployment.');
      }
      return {
        ok: true,
        title: 'Audit Summary',
        summary: `Audit log has ${total} entr${total === 1 ? 'y' : 'ies'}.`,
        data: {
          entries: entries.slice(0, limit),
          total,
          limit,
          ...(nextCursor !== undefined ? { nextCursor } : {}),
        },
        url: '/admin',
      };
    }

    if (action === 'users_lookup') {
      const q = str(input.q) || str(input.query);
      if (!q) {
        return validation('Provide a user name, email or username to look up.');
      }
      const limit = clampLimit(input.limit, 10, 25);
      let raw: any;
      if (typeof services?.findUser === 'function') {
        raw = await services.findUser({ q, limit, req: ctx.req });
      } else if (typeof services?.searchUsers === 'function') {
        raw = await services.searchUsers({ searchPattern: q, limit });
      } else if (typeof db.searchUsers === 'function') {
        raw = await db.searchUsers({
          searchPattern: q,
          limit,
          fieldsToSelect: 'name email username role',
        });
      } else if (typeof db.findUsers === 'function' || typeof db.findUser === 'function') {
        const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const criteria = {
          $or: [
            { email: { $regex: escaped, $options: 'i' } },
            { username: { $regex: escaped, $options: 'i' } },
            { name: { $regex: escaped, $options: 'i' } },
          ],
        };
        if (typeof db.findUsers === 'function') {
          raw = await db.findUsers(criteria, 'name email username role', { limit });
        } else {
          const single = await db.findUser(criteria, 'name email username role');
          raw = single ? [single] : [];
        }
      } else {
        return notConfigured('User lookup is not configured on this deployment.');
      }
      const rows = Array.isArray(raw) ? raw : raw ? [raw] : [];
      const users = rows.slice(0, limit).map(sanitizeUser);
      return {
        ok: true,
        title: 'User Lookup',
        summary: `Found ${users.length} user(s) matching "${q}".`,
        data: { users, query: q },
        url: '/admin',
      };
    }

    if (action === 'retention_status') {
      let policies: any[];
      if (typeof services?.listRetentionPolicies === 'function') {
        const raw = await services.listRetentionPolicies({ tenantId, req: ctx.req });
        policies = Array.isArray(raw) ? raw : Array.isArray(raw?.policies) ? raw.policies : [];
      } else if (typeof services?.getRetentionPolicy === 'function') {
        const raw = await services.getRetentionPolicy({ tenantId, req: ctx.req });
        policies = Array.isArray(raw) ? raw : raw ? [raw] : [];
      } else if (typeof db.listRetentionPolicies === 'function') {
        const raw = await db.listRetentionPolicies(tenantId);
        policies = Array.isArray(raw) ? raw : [];
      } else if (typeof db.getRetentionPolicy === 'function') {
        const raw = await db.getRetentionPolicy(tenantId, 'default');
        policies = raw ? [raw] : [];
      } else {
        return notConfigured('Retention policies are not configured on this deployment.');
      }
      return {
        ok: true,
        title: 'Retention Status',
        summary: `${policies.length} retention polic${policies.length === 1 ? 'y' : 'ies'} configured.`,
        data: { policies, tenantId: tenantId ?? null },
        url: '/admin',
      };
    }

    return unknownAction(input.action);
  });

  const webSearchRun = guarded(async (input, ctx) => {
    const action = str(input.action).toLowerCase();
    if (action !== 'search') {
      return unknownAction(input.action);
    }
    const query = str(input.query);
    if (!query) {
      return validation('Provide a search query.');
    }
    const webSearch = services?.webSearch;
    if (typeof webSearch !== 'function') {
      return notConfigured('Web search is not configured on this deployment.');
    }
    const limit = clampLimit(input.limit, 5, 10);
    const raw = await webSearch({ query, limit, userId: ctx.userId, req: ctx.req });
    if (raw?.ok === false) {
      const message = raw.summary || raw.error || 'Web search failed.';
      return {
        ok: false,
        code: typeof raw.code === 'string' ? raw.code : 'SEARCH_FAILED',
        summary: message,
        error: message,
      };
    }
    const results = normalizeWebResults(raw, limit);
    return {
      ok: true,
      title: 'Web Search',
      summary: `Found ${results.length} result(s) for "${query}".`,
      data: { query, results },
      url: '/search',
    };
  });

  const codeRun = guarded(async (input, ctx) => {
    const action = str(input.action).toLowerCase();
    if (action !== 'run') {
      return unknownAction(input.action);
    }
    const code = typeof input.code === 'string' ? input.code : '';
    if (!code.trim()) {
      return validation('Provide code to run.');
    }
    const runCode = services?.runCode;
    if (typeof runCode !== 'function') {
      return notConfigured('Code execution sandbox is not configured on this deployment.');
    }
    const language = str(input.language) || undefined;
    const raw = await runCode({
      code,
      language,
      input: input.input,
      userId: ctx.userId,
      req: ctx.req,
    });
    if (raw?.ok === false) {
      const message = raw.summary || raw.error || 'Code execution failed.';
      return {
        ok: false,
        code: typeof raw.code === 'string' ? raw.code : 'CODE_EXECUTION_FAILED',
        summary: message,
        error: message,
      };
    }
    const stdout =
      typeof raw === 'string' ? raw : typeof raw?.stdout === 'string' ? raw.stdout : '';
    const stderr = typeof raw?.stderr === 'string' ? raw.stderr : '';
    const rawExitCode = raw?.exitCode;
    const exitCode =
      rawExitCode === undefined || rawExitCode === null
        ? null
        : Number.isFinite(Number(rawExitCode))
          ? Number(rawExitCode)
          : null;
    return {
      ok: true,
      title: 'Code Execution',
      summary:
        exitCode === null
          ? 'Code executed.'
          : exitCode === 0
            ? 'Code executed successfully.'
            : `Code exited with code ${exitCode}.`,
      data: {
        stdout,
        stderr,
        exitCode,
        ...(language ? { language } : {}),
      },
      url: '/code',
    };
  });

  const fileSearchRun = guarded(async (input, ctx) => {
    const action = str(input.action).toLowerCase();
    if (action !== 'search') {
      return unknownAction(input.action);
    }
    const query = str(input.query);
    if (!query) {
      return validation('Provide a file search query.');
    }
    const fileSearch = services?.fileSearch;
    if (typeof fileSearch !== 'function') {
      return notConfigured('File search is not configured on this deployment.');
    }
    const limit = clampLimit(input.limit, 5, 20);
    const fileIds = Array.isArray(input.fileIds)
      ? input.fileIds.filter((id): id is string => typeof id === 'string' && id.length > 0)
      : undefined;
    const raw = await fileSearch({
      query,
      fileIds,
      limit,
      userId: ctx.userId,
      req: ctx.req,
    });
    if (raw?.ok === false) {
      const message = raw.summary || raw.error || 'File search failed.';
      return {
        ok: false,
        code: typeof raw.code === 'string' ? raw.code : 'FILE_SEARCH_FAILED',
        summary: message,
        error: message,
      };
    }
    const rawResults = Array.isArray(raw)
      ? raw
      : Array.isArray(raw?.results)
        ? raw.results
        : Array.isArray(raw?.items)
          ? raw.items
          : [];
    const results = rawResults.slice(0, limit);
    return {
      ok: true,
      title: 'File Search',
      summary: `Found ${results.length} result(s) for "${query}".`,
      data: {
        query,
        results,
        ...(fileIds ? { fileIds } : {}),
      },
      url: '/files-search',
    };
  });

  return {
    insights_actions: insightsActions,
    personalization_actions: personalizationActions,
    agents_actions: agentsActions,
    billing_actions: billingActions,
    mcp_actions: mcpActions,
    role_actions: roleActions,
    admin_actions: adminActions,
    web_search_run: webSearchRun,
    code_run: codeRun,
    file_search_run: fileSearchRun,
  };
}
