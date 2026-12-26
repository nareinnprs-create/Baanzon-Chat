import {
  BROWSER_AGENT_TOOL_NAMES,
  CHAT_FIRST_ACTION_TOOL_NAMES,
  CHAT_FIRST_TOOL_NAMES,
  CONNECTOR_TOOL_NAMES,
} from 'librechat-data-provider';
import { CHAT_FIRST_APPROVAL_HOOK_MATCHER, createChatFirstApprovalHook } from './approvalHook';
import { getChatFirstToolDefinition, getChatFirstToolDefinitions } from './toolDefinitions';
import { buildChatFirstInstructions } from './instructions';

const signal = new AbortController().signal;

describe('chat-first approval hook', () => {
  const hook = createChatFirstApprovalHook();

  it('asks before browser, write, share and destructive chat-first actions', async () => {
    await expect(
      hook(
        { toolName: 'browser_navigate', toolInput: { url: 'https://example.com' } } as never,
        signal,
      ),
    ).resolves.toMatchObject({ decision: 'ask', allowedDecisions: ['approve', 'reject', 'edit'] });

    await expect(
      hook(
        {
          toolName: 'connector_google_calendar_create_event',
          toolInput: { summary: 'Meeting' },
        } as never,
        signal,
      ),
    ).resolves.toMatchObject({ decision: 'ask' });

    await expect(
      hook({ toolName: 'task_delete', toolInput: { id: 'task-1' } } as never, signal),
    ).resolves.toMatchObject({
      decision: 'ask',
      allowedDecisions: ['approve', 'reject'],
    });

    await expect(
      hook(
        {
          toolName: CHAT_FIRST_TOOL_NAMES.officeCreateDocument,
          toolInput: { kind: 'doc', prompt: 'Pay the vendor by UPI' },
        } as never,
        signal,
      ),
    ).resolves.toMatchObject({ decision: 'ask', allowedDecisions: ['approve', 'reject'] });
  });

  it('assesses action tools by their action argument', async () => {
    await expect(
      hook(
        {
          toolName: CHAT_FIRST_ACTION_TOOL_NAMES.messaging,
          toolInput: { action: 'send', channel: 'whatsapp', to: '+91', text: 'Hi' },
        } as never,
        signal,
      ),
    ).resolves.toMatchObject({
      decision: 'ask',
      allowedDecisions: ['approve', 'reject', 'edit'],
    });

    await expect(
      hook(
        {
          toolName: CHAT_FIRST_ACTION_TOOL_NAMES.payments,
          toolInput: { action: 'upi_create', planId: 'student' },
        } as never,
        signal,
      ),
    ).resolves.toMatchObject({ decision: 'ask', allowedDecisions: ['approve', 'reject'] });

    await expect(
      hook(
        {
          toolName: CHAT_FIRST_ACTION_TOOL_NAMES.share,
          toolInput: { action: 'create', conversationId: 'c1' },
        } as never,
        signal,
      ),
    ).resolves.toMatchObject({
      decision: 'ask',
      allowedDecisions: ['approve', 'reject', 'edit'],
    });

    await expect(
      hook(
        {
          toolName: CHAT_FIRST_ACTION_TOOL_NAMES.projects,
          toolInput: { action: 'delete', projectId: 'p1' },
        } as never,
        signal,
      ),
    ).resolves.toMatchObject({ decision: 'ask', allowedDecisions: ['approve', 'reject'] });

    await expect(
      hook(
        {
          toolName: CHAT_FIRST_ACTION_TOOL_NAMES.business,
          toolInput: { action: 'invoice_list' },
        } as never,
        signal,
      ),
    ).resolves.toEqual({});

    await expect(
      hook(
        {
          toolName: CHAT_FIRST_ACTION_TOOL_NAMES.today,
          toolInput: { action: 'summary' },
        } as never,
        signal,
      ),
    ).resolves.toEqual({});
  });

  it('keeps asking for risky action names across action tools', async () => {
    const risky: Array<[string, Record<string, unknown>]> = [
      [CHAT_FIRST_ACTION_TOOL_NAMES.payments, { action: 'upi_verify', transactionId: 't1' }],
      [
        CHAT_FIRST_ACTION_TOOL_NAMES.business,
        { action: 'invoice_payment', invoiceId: 'i1', amount: 500 },
      ],
      [CHAT_FIRST_ACTION_TOOL_NAMES.experts, { action: 'book', expertId: 'e1' }],
      [CHAT_FIRST_ACTION_TOOL_NAMES.business, { action: 'udhaar_reminder', customerId: 'c1' }],
      [CHAT_FIRST_ACTION_TOOL_NAMES.share, { action: 'update', shareId: 's1' }],
      [CHAT_FIRST_ACTION_TOOL_NAMES.projects, { action: 'remove_member', projectId: 'p1' }],
      [CHAT_FIRST_ACTION_TOOL_NAMES.today, { action: 'habit_reset' }],
      [CHAT_FIRST_ACTION_TOOL_NAMES.today, { action: 'cache_clear' }],
      [CHAT_FIRST_ACTION_TOOL_NAMES.templates, { action: 'delete', templateId: 'tpl-1' }],
      [
        CHAT_FIRST_ACTION_TOOL_NAMES['india-connectors'],
        { action: 'disconnect', provider: 'razorpay' },
      ],
      [CHAT_FIRST_ACTION_TOOL_NAMES.developer, { action: 'revoke_api_key', apiKeyId: 'k1' }],
      [CHAT_FIRST_ACTION_TOOL_NAMES.agents, { action: 'publish_agent', agentId: 'a1' }],
      [CHAT_FIRST_ACTION_TOOL_NAMES.admin, { action: 'delete_user', userId: 'u1' }],
    ];
    for (const [toolName, toolInput] of risky) {
      await expect(hook({ toolName, toolInput } as never, signal)).resolves.toMatchObject({
        decision: 'ask',
        reason: expect.any(String),
      });
    }
  });

  it('lets safe lookups and non-chat tools fall through', async () => {
    await expect(
      hook({ toolName: CHAT_FIRST_TOOL_NAMES.taskList, toolInput: {} } as never, signal),
    ).resolves.toEqual({});
    await expect(
      hook({ toolName: 'web_search', toolInput: { query: 'news' } } as never, signal),
    ).resolves.toEqual({});
  });

  it('matches every chat-first tool name with the hook matcher', () => {
    const matcher = new RegExp(CHAT_FIRST_APPROVAL_HOOK_MATCHER);
    for (const name of [
      ...Object.values(CHAT_FIRST_TOOL_NAMES),
      ...Object.values(CHAT_FIRST_ACTION_TOOL_NAMES),
      ...BROWSER_AGENT_TOOL_NAMES,
      ...CONNECTOR_TOOL_NAMES,
    ]) {
      expect(matcher.test(name)).toBe(true);
    }
    expect(matcher.test('delete_everything')).toBe(false);
    expect(matcher.test('web_search')).toBe(false);
  });
});

describe('chat-first tool definitions and guidance', () => {
  it('registers every feature, action, connector and browser tool', () => {
    const definitions = getChatFirstToolDefinitions();
    const names = new Set(definitions.map((definition) => definition.name));
    for (const name of Object.values(CHAT_FIRST_TOOL_NAMES)) {
      expect(names.has(name)).toBe(true);
    }
    for (const name of Object.values(CHAT_FIRST_ACTION_TOOL_NAMES)) {
      expect(names.has(name)).toBe(true);
    }
    for (const name of BROWSER_AGENT_TOOL_NAMES) {
      expect(names.has(name)).toBe(true);
    }
    for (const name of CONNECTOR_TOOL_NAMES) {
      expect(names.has(name)).toBe(true);
    }
    expect(names.size).toBe(definitions.length);

    for (const name of Object.values(CHAT_FIRST_ACTION_TOOL_NAMES)) {
      const definition = getChatFirstToolDefinition(name);
      expect(definition).toBeDefined();
      expect(definition?.description).toBeTruthy();
      const parameters = definition?.parameters as {
        properties?: { action?: { enum?: string[] } };
        required?: string[];
      };
      expect(parameters.required).toContain('action');
      expect((parameters.properties?.action?.enum ?? []).length).toBeGreaterThan(0);
    }

    expect(getChatFirstToolDefinition(CHAT_FIRST_TOOL_NAMES.studyCreateSet)?.description).toMatch(
      /Study Mode/,
    );
    expect(getChatFirstToolDefinition(CHAT_FIRST_TOOL_NAMES.dataLabAnalyze)?.description).toMatch(
      /CSV/,
    );
    expect(getChatFirstToolDefinition(CHAT_FIRST_TOOL_NAMES.workflowCreate)?.description).toMatch(
      /workflow/i,
    );
    expect(
      getChatFirstToolDefinition(CHAT_FIRST_TOOL_NAMES.developerListApiKeys)?.description,
    ).toMatch(/API keys/);
    expect(getChatFirstToolDefinition(CHAT_FIRST_ACTION_TOOL_NAMES.business)?.description).toMatch(
      /invoice_create/,
    );
    expect(
      getChatFirstToolDefinition(CHAT_FIRST_ACTION_TOOL_NAMES['research-studio'])?.description,
    ).toMatch(/bibtex_import/);
  });

  it('builds role-agnostic tool guidance for routed tools', () => {
    const guidance = buildChatFirstInstructions([
      CHAT_FIRST_TOOL_NAMES.studyCreateSet,
      'connector_gmail_list_mail',
    ]);
    expect(guidance).toContain('study_create_set');
    expect(guidance).toContain('Connector tools');
    expect(
      buildChatFirstInstructions([
        CHAT_FIRST_TOOL_NAMES.dataLabAnalyze,
        CHAT_FIRST_TOOL_NAMES.deepResearchCreate,
        CHAT_FIRST_TOOL_NAMES.canvasCreateDraft,
        CHAT_FIRST_TOOL_NAMES.voiceOpenGuide,
        CHAT_FIRST_TOOL_NAMES.workflowList,
        CHAT_FIRST_TOOL_NAMES.developerGetUsage,
      ]),
    ).toContain('Data Lab');
    expect(buildChatFirstInstructions([CHAT_FIRST_ACTION_TOOL_NAMES.business])).toContain(
      'business_actions',
    );
    expect(buildChatFirstInstructions([CHAT_FIRST_ACTION_TOOL_NAMES['web-search']])).toContain(
      'web_search_run',
    );
    expect(buildChatFirstInstructions([CHAT_FIRST_ACTION_TOOL_NAMES.admin])).toContain(
      'admin_actions',
    );
    expect(buildChatFirstInstructions(['web_search'])).toBe('');
  });
});
