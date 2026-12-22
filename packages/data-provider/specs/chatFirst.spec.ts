import {
  CHAT_FIRST_APPROVAL_ASK_PATTERNS,
  CHAT_FIRST_ROLE_IDS,
  CHAT_FIRST_TOOL_NAMES,
  CHAT_FIRST_TOOLS,
  assessActionApproval,
  getChatFirstRolePreset,
  getChatFirstToolIdForToolName,
  getChatFirstToolNamesForId,
  isChatFirstToolName,
  parseChatFirstSlashCommand,
  resolveChatFirstToolId,
  resolveChatFirstToolNames,
  routeChatFirstIntent,
} from '../src/chatFirst';

describe('chat-first contract', () => {
  it('catalogs every approved tool and role preset', () => {
    expect(CHAT_FIRST_TOOLS.length).toBeGreaterThanOrEqual(14);
    expect(CHAT_FIRST_ROLE_IDS).toEqual([
      'student',
      'medical',
      'engineering',
      'research',
      'business',
      'sme',
    ]);
    for (const id of CHAT_FIRST_ROLE_IDS) {
      const preset = getChatFirstRolePreset(id);
      expect(preset).toBeDefined();
      expect(preset?.starterPrompts.length).toBeGreaterThanOrEqual(3);
      expect(preset?.toolIds.length).toBeGreaterThanOrEqual(3);
    }
    expect(getChatFirstRolePreset('student')?.workspacePath).toBe('/study');
    expect(getChatFirstRolePreset('sme')?.workspacePath).toBe('/office');
  });

  it('parses slash commands and strips the command from the prompt', () => {
    expect(parseChatFirstSlashCommand('/study photosynthesis')).toEqual({
      command: 'study',
      toolId: 'study',
      prompt: 'photosynthesis',
      raw: '/study photosynthesis',
    });
    expect(parseChatFirstSlashCommand('/invoice GST bill for 12 items')).toMatchObject({
      command: 'invoice',
      toolId: 'office',
      prompt: 'GST bill for 12 items',
    });
    expect(parseChatFirstSlashCommand('/not-a-command hello')).toBeNull();
    expect(parseChatFirstSlashCommand('plain chat')).toBeNull();
    expect(parseChatFirstSlashCommand('/data a,b\n1,2')).toMatchObject({
      toolId: 'data-lab',
      prompt: 'a,b\n1,2',
    });
    expect(resolveChatFirstToolId('data-lab')).toBe('data-lab');
    expect(resolveChatFirstToolId('/research')).toBe('deep-research');
    expect(resolveChatFirstToolId('api')).toBe('developer');
    expect(resolveChatFirstToolId('not-a-tool')).toBeNull();
    expect(resolveChatFirstToolId(42)).toBeNull();
  });

  it('routes natural language to the right feature tool', () => {
    expect(routeChatFirstIntent('Make a quiz and flashcards from these notes').toolId).toBe(
      'study',
    );
    expect(routeChatFirstIntent('Remind me to submit the form tomorrow').toolId).toBe('tasks');
    expect(routeChatFirstIntent('Create a pitch deck for investors').toolId).toBe('office');
    expect(
      routeChatFirstIntent('Remove the background from this photo', { hasImages: true }).toolId,
    ).toBe('image-editor');
    expect(routeChatFirstIntent('Make a podcast audio overview on climate change').toolId).toBe(
      'audio-overviews',
    );
    expect(routeChatFirstIntent('Search my Gmail for the latest invoice').toolId).toBe(
      'connectors',
    );
    expect(routeChatFirstIntent('Open the website and fill the form').toolId).toBe('browser-agent');
    expect(routeChatFirstIntent('Do a literature review on solar cells').toolId).toBe(
      'deep-research',
    );
    expect(routeChatFirstIntent('Analyze this CSV and show the summary stats').toolId).toBe(
      'data-lab',
    );
    expect(routeChatFirstIntent('Open a canvas for my long-form draft').toolId).toBe('canvas');
    expect(routeChatFirstIntent('Start a voice mode session').toolId).toBe('voice');
    expect(routeChatFirstIntent('Build a workflow to automate my reports').toolId).toBe('workflow');
    expect(routeChatFirstIntent('List my API keys and usage').toolId).toBe('developer');
    expect(routeChatFirstIntent('Hello there').toolId).toBeNull();
  });

  it('validates and merges requested tools against the allowlist', () => {
    expect(isChatFirstToolName(CHAT_FIRST_TOOL_NAMES.studyCreateSet)).toBe(true);
    expect(isChatFirstToolName('connector_gmail_list_mail')).toBe(true);
    expect(isChatFirstToolName('browser_navigate')).toBe(true);
    expect(isChatFirstToolName('delete_everything')).toBe(false);
    expect(getChatFirstToolIdForToolName('connector_gmail_list_mail')).toBe('connectors');
    expect(getChatFirstToolIdForToolName(CHAT_FIRST_TOOL_NAMES.dataLabAnalyze)).toBe('data-lab');
    expect(getChatFirstToolIdForToolName(CHAT_FIRST_TOOL_NAMES.deepResearchCreate)).toBe(
      'deep-research',
    );
    expect(getChatFirstToolIdForToolName(CHAT_FIRST_TOOL_NAMES.canvasCreateDraft)).toBe('canvas');
    expect(getChatFirstToolIdForToolName(CHAT_FIRST_TOOL_NAMES.voiceOpenGuide)).toBe('voice');
    expect(getChatFirstToolIdForToolName(CHAT_FIRST_TOOL_NAMES.workflowCreate)).toBe('workflow');
    expect(getChatFirstToolIdForToolName(CHAT_FIRST_TOOL_NAMES.developerListApiKeys)).toBe(
      'developer',
    );
    expect(getChatFirstToolNamesForId('study')).toContain(CHAT_FIRST_TOOL_NAMES.studyCreateSet);
    expect(getChatFirstToolNamesForId('data-lab')).toContain(CHAT_FIRST_TOOL_NAMES.dataLabAnalyze);

    const resolved = resolveChatFirstToolNames({
      text: 'Make a quiz for me',
      requestedToolNames: ['study_create_set', 'evil_tool', 'connector_gmail_list_mail'],
    });
    expect(resolved.toolNames).toEqual(
      expect.arrayContaining([CHAT_FIRST_TOOL_NAMES.studyCreateSet, 'connector_gmail_list_mail']),
    );
    expect(resolved.toolNames).not.toContain('evil_tool');
    expect(resolved.intent.toolId).toBe('study');
  });

  it('classifies browser, send, share, payment and destructive actions', () => {
    expect(assessActionApproval({ toolName: 'browser_navigate' })?.category).toBe('browser');
    expect(
      assessActionApproval({
        toolName: 'connector_google_calendar_create_event',
        args: { summary: 'Meeting' },
      })?.category,
    ).toBe('send');
    expect(
      assessActionApproval({ toolName: 'collab_create_room', args: { name: 'Thesis' } })?.category,
    ).toBe('share');
    expect(assessActionApproval({ toolName: 'task_delete', args: { id: '1' } })?.category).toBe(
      'destructive',
    );
    expect(
      assessActionApproval({
        toolName: 'office_create_document',
        args: { prompt: 'pay the vendor UPI' },
      })?.category,
    ).toBe('payment');
    expect(
      assessActionApproval({
        toolName: 'office_create_document',
        args: { prompt: 'publish the post' },
      })?.category,
    ).toBe('publish');
    expect(
      assessActionApproval({
        toolName: CHAT_FIRST_TOOL_NAMES.studyCreateSet,
        args: { topic: 'Maths' },
      }),
    ).toBeNull();
    expect(CHAT_FIRST_APPROVAL_ASK_PATTERNS).toEqual(
      expect.arrayContaining(['browser_*', 'collab_create_room', 'office_delete_document']),
    );
  });
});
