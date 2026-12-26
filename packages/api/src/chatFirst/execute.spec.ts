import { CHAT_FIRST_TOOL_NAMES } from 'librechat-data-provider';
import {
  MAX_TOOL_OUTPUT_CHARS,
  capToolResult,
  createChatFirstRateLimiter,
  recordChatFirstAudit,
} from './safety';
import { planChatFirstExecution } from './execute';

describe('planChatFirstExecution', () => {
  it('maps slash commands and aliases to deterministic tool calls', () => {
    expect(planChatFirstExecution({ command: 'study', prompt: 'Photosynthesis' })).toMatchObject({
      ok: true,
      toolId: 'study',
      toolName: CHAT_FIRST_TOOL_NAMES.studyCreateSet,
      input: { topic: 'Photosynthesis' },
    });
    expect(
      planChatFirstExecution({ command: 'invoice', prompt: 'GST bill for 12 items' }),
    ).toMatchObject({
      toolId: 'business',
      toolName: 'business_actions',
      input: { action: 'invoice_create', docType: 'invoice' },
    });
    expect(planChatFirstExecution({ command: 'doc', prompt: 'Project report' })).toMatchObject({
      toolId: 'office',
      toolName: CHAT_FIRST_TOOL_NAMES.officeCreateDocument,
      input: { kind: 'doc', prompt: 'Project report' },
    });
    expect(planChatFirstExecution({ command: 'slides', prompt: 'Climate change' })).toMatchObject({
      toolName: CHAT_FIRST_TOOL_NAMES.officeCreateDocument,
      input: { kind: 'slides', prompt: 'Climate change' },
    });
    expect(planChatFirstExecution({ prompt: '/task Buy milk' })).toMatchObject({
      toolId: 'tasks',
      toolName: CHAT_FIRST_TOOL_NAMES.taskCreate,
      input: { title: 'Buy milk' },
    });
    expect(planChatFirstExecution({ command: 'task', prompt: '' })).toMatchObject({
      toolName: CHAT_FIRST_TOOL_NAMES.taskList,
    });
  });

  it('plans the remaining workspace tools', () => {
    expect(planChatFirstExecution({ command: 'data', prompt: 'a,b\n1,2' })).toMatchObject({
      toolId: 'data-lab',
      toolName: CHAT_FIRST_TOOL_NAMES.dataLabAnalyze,
      input: { text: 'a,b\n1,2' },
    });
    expect(planChatFirstExecution({ command: 'research', prompt: 'solar cells' })).toMatchObject({
      toolId: 'deep-research',
      toolName: CHAT_FIRST_TOOL_NAMES.deepResearchCreate,
      input: { topic: 'solar cells' },
    });
    expect(planChatFirstExecution({ command: 'canvas', prompt: 'Blog intro' })).toMatchObject({
      toolId: 'canvas',
      toolName: CHAT_FIRST_TOOL_NAMES.canvasCreateDraft,
      input: { prompt: 'Blog intro' },
    });
    expect(planChatFirstExecution({ command: 'voice', prompt: 'physics' })).toMatchObject({
      toolId: 'voice',
      toolName: CHAT_FIRST_TOOL_NAMES.voiceOpenGuide,
      input: { topic: 'physics' },
    });
    expect(planChatFirstExecution({ command: 'workflow', prompt: 'list' })).toMatchObject({
      toolId: 'workflow',
      toolName: CHAT_FIRST_TOOL_NAMES.workflowList,
    });
    expect(planChatFirstExecution({ command: 'workflow', prompt: 'Nightly digest' })).toMatchObject(
      {
        toolId: 'workflow',
        toolName: CHAT_FIRST_TOOL_NAMES.workflowCreate,
        input: { name: 'Nightly digest' },
      },
    );
    expect(planChatFirstExecution({ command: 'api', prompt: 'list keys' })).toMatchObject({
      toolId: 'developer',
      toolName: CHAT_FIRST_TOOL_NAMES.developerListApiKeys,
    });
    expect(planChatFirstExecution({ command: 'api', prompt: 'show usage' })).toMatchObject({
      toolId: 'developer',
      toolName: CHAT_FIRST_TOOL_NAMES.developerGetUsage,
    });
  });

  it('plans connector and browser tools with approval metadata', () => {
    const connector = planChatFirstExecution({
      command: 'connect',
      prompt: 'search my gmail for invoices',
    });
    expect(connector).toMatchObject({
      ok: true,
      toolId: 'connectors',
      toolName: 'connector_gmail_list_mail',
      input: { query: 'search my gmail for invoices' },
    });
    expect(
      planChatFirstExecution({
        command: 'connect',
        prompt: '',
        args: {
          toolName: 'connector_google_calendar_create_event',
          input: { summary: 'Meeting', start: '2026-01-01T10:00:00Z', end: '2026-01-01T11:00:00Z' },
        },
      }),
    ).toMatchObject({ approval: { category: 'send', requiresApproval: true } });

    const browser = planChatFirstExecution({
      command: 'browse',
      prompt: 'open https://example.com and summarize',
    });
    expect(browser).toMatchObject({
      ok: true,
      toolId: 'browser-agent',
      toolName: 'browser_navigate',
      input: { url: 'https://example.com' },
      approval: { category: 'browser', requiresApproval: true },
    });
  });

  it('rejects invalid tools, roles, args and missing inputs', () => {
    expect(planChatFirstExecution({})).toMatchObject({ ok: false, code: 'TOOL_REQUIRED' });
    expect(planChatFirstExecution({ toolId: 'evil' })).toMatchObject({
      ok: false,
      code: 'INVALID_TOOL',
    });
    expect(planChatFirstExecution({ command: 'nope' })).toMatchObject({
      ok: false,
      code: 'INVALID_COMMAND',
    });
    expect(planChatFirstExecution({ command: 'study', prompt: 'x', role: 'alien' })).toMatchObject({
      ok: false,
      code: 'INVALID_ROLE',
    });
    expect(planChatFirstExecution({ command: 'study', prompt: 'x', args: [] })).toMatchObject({
      ok: false,
      code: 'INVALID_ARGS',
    });
    expect(planChatFirstExecution({ command: 'data', prompt: '' })).toMatchObject({
      ok: false,
      code: 'VALIDATION',
    });
    expect(planChatFirstExecution({ command: 'browse', prompt: 'no link here' })).toMatchObject({
      ok: false,
      code: 'VALIDATION',
    });
    expect(
      planChatFirstExecution({ command: 'connect', args: { toolName: 'connector_evil' } }),
    ).toMatchObject({ ok: false, code: 'INVALID_TOOL' });
    expect(
      planChatFirstExecution({ command: 'browse', args: { toolName: 'browser_evil' } }),
    ).toMatchObject({ ok: false, code: 'INVALID_TOOL' });
    expect(
      planChatFirstExecution({
        command: 'browse',
        args: { toolName: 'browser_navigate', input: { url: 'https://example.com' } },
      }),
    ).toMatchObject({ ok: true, toolName: 'browser_navigate' });
  });

  it('keeps risky browser and connector tools approval-gated', () => {
    expect(
      planChatFirstExecution({
        command: 'browse',
        args: { toolName: 'browser_navigate', input: { url: 'https://example.com' } },
      }),
    ).toMatchObject({ approval: { category: 'browser', requiresApproval: true } });
    expect(
      planChatFirstExecution({
        command: 'connect',
        args: {
          toolName: 'connector_google_calendar_create_event',
          input: { summary: 'Meeting', start: '2026-01-01T10:00:00Z' },
        },
      }),
    ).toMatchObject({ approval: { requiresApproval: true } });
    expect(
      planChatFirstExecution({
        command: 'connect',
        args: {
          toolName: 'connector_gmail_list_mail',
          input: { query: 'invoices' },
        },
      }),
    ).toMatchObject({ approval: null });
  });
});

describe('chat-first safety helpers', () => {
  it('caps oversized results while keeping structured JSON parseable', () => {
    const big = JSON.stringify({
      ok: true,
      toolId: 'data-lab',
      title: 'Big',
      summary: 'ok',
      data: { rows: 'x'.repeat(MAX_TOOL_OUTPUT_CHARS + 1000) },
    });
    const capped = capToolResult(big);
    expect(capped.length).toBeLessThanOrEqual(MAX_TOOL_OUTPUT_CHARS);
    expect(JSON.parse(capped)).toMatchObject({ ok: true, toolId: 'data-lab', truncated: true });
    expect(capToolResult('short')).toBe('short');
    const plain = capToolResult('y'.repeat(MAX_TOOL_OUTPUT_CHARS + 10));
    expect(plain.length).toBeLessThanOrEqual(MAX_TOOL_OUTPUT_CHARS);
    expect(plain).toContain('[truncated]');
  });

  it('rate limits per user in a sliding window', () => {
    const limiter = createChatFirstRateLimiter({ limit: 2, windowMs: 1000 });
    expect(limiter.check('u1', 100).allowed).toBe(true);
    expect(limiter.check('u1', 200).allowed).toBe(true);
    const blocked = limiter.check('u1', 300);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterMs).toBe(800);
    expect(limiter.check('u2', 300).allowed).toBe(true);
    expect(limiter.check('u1', 1200).allowed).toBe(true);
    limiter.reset();
    expect(limiter.check('u1', 1300).allowed).toBe(true);
  });

  it('logs and persists audit entries without throwing on persistence failure', async () => {
    const info = jest.fn();
    const warn = jest.fn();
    const persist = jest.fn(async () => undefined);
    await recordChatFirstAudit(
      { logger: { info, warn }, persist },
      {
        userId: 'u1',
        source: 'execute',
        toolId: 'study',
        ok: true,
        promptPreview: 'x'.repeat(500),
      },
    );
    expect(info).toHaveBeenCalled();
    expect(persist).toHaveBeenCalledWith(
      'u1',
      'chat_first_audit_log',
      expect.objectContaining({ toolId: 'study', promptPreview: expect.any(String) }),
    );
    const failing = jest.fn(async () => {
      throw new Error('db down');
    });
    await expect(
      recordChatFirstAudit(
        { logger: { info, warn }, persist: failing },
        { userId: 'u1', source: 'tool', ok: false },
      ),
    ).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalled();
  });
});
