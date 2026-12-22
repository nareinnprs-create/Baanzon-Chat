import { CHAT_FIRST_TOOL_NAMES } from 'librechat-data-provider';
import { getChatFirstToolDefinition, getChatFirstToolDefinitions } from './toolDefinitions';
import { createChatFirstApprovalHook } from './approvalHook';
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

  it('lets safe lookups and non-chat tools fall through', async () => {
    await expect(
      hook({ toolName: CHAT_FIRST_TOOL_NAMES.taskList, toolInput: {} } as never, signal),
    ).resolves.toEqual({});
    await expect(
      hook({ toolName: 'web_search', toolInput: { query: 'news' } } as never, signal),
    ).resolves.toEqual({});
  });
});

describe('chat-first tool definitions and guidance', () => {
  it('registers every feature, connector and browser tool', () => {
    const names = new Set(getChatFirstToolDefinitions().map((definition) => definition.name));
    for (const name of Object.values(CHAT_FIRST_TOOL_NAMES)) {
      expect(names.has(name)).toBe(true);
    }
    expect(names.has('connector_gmail_list_mail')).toBe(true);
    expect(names.has('browser_navigate')).toBe(true);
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
    expect(buildChatFirstInstructions(['web_search'])).toBe('');
  });
});
