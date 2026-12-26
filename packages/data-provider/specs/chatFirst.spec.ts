import {
  CHAT_FIRST_ACTION_TOOL_NAMES,
  CHAT_FIRST_APPROVAL_ASK_PATTERNS,
  CHAT_FIRST_FEATURE_TOOL_NAMES,
  CHAT_FIRST_ROLE_IDS,
  CHAT_FIRST_TOOL_IDS,
  CHAT_FIRST_TOOL_NAMES,
  CHAT_FIRST_TOOLS,
  assessActionApproval,
  getChatFirstRoleHome,
  getChatFirstRolePreset,
  getChatFirstSlashCommands,
  getChatFirstToolIdForToolName,
  getChatFirstToolMeta,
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
    expect(CHAT_FIRST_TOOLS.length).toBe(CHAT_FIRST_TOOL_IDS.length);
    for (const id of CHAT_FIRST_TOOL_IDS) {
      const meta = getChatFirstToolMeta(id);
      expect(meta).toBeDefined();
      expect(meta?.toolNames.length).toBeGreaterThan(0);
      expect(meta?.slash).toBeTruthy();
      expect(meta?.route).toBeTruthy();
      expect(meta?.icon).toBeTruthy();
      expect(meta?.titleKey).toBeTruthy();
      expect(meta?.descriptionKey).toBeTruthy();
    }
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

  it('builds a role-specific home config for every preset', () => {
    for (const id of CHAT_FIRST_ROLE_IDS) {
      const preset = getChatFirstRolePreset(id)!;
      const home = getChatFirstRoleHome(id);
      expect(home).toBeDefined();
      expect(home).toMatchObject({
        role: id,
        titleKey: preset.titleKey,
        fallbackTitle: preset.fallbackTitle,
        descriptionKey: preset.descriptionKey,
        fallbackDescription: preset.fallbackDescription,
        icon: preset.icon,
        workspacePath: preset.workspacePath,
      });
      expect(home?.starterPrompts).toEqual(preset.starterPrompts);
      expect(home?.quickToolIds).toEqual(preset.toolIds.slice(0, 4));
      expect(home?.quickToolIds.length).toBeGreaterThan(0);
      expect(home?.starterPrompts.length).toBeGreaterThanOrEqual(3);
    }
    expect(getChatFirstRoleHome('engineering')).toMatchObject({
      fallbackTitle: 'Engineering',
      workspacePath: '/office',
    });
    expect(getChatFirstRoleHome('missing' as never)).toBeUndefined();
  });

  it('maps action tools to tool ids and accepts them as chat-first tool names', () => {
    expect(CHAT_FIRST_ACTION_TOOL_NAMES.today).toBe('today_actions');
    expect(CHAT_FIRST_ACTION_TOOL_NAMES['document-ai']).toBe('document_ai_actions');
    expect(CHAT_FIRST_ACTION_TOOL_NAMES['india-connectors']).toBe('india_connectors_actions');
    expect(CHAT_FIRST_ACTION_TOOL_NAMES['research-studio']).toBe('research_actions');
    expect(CHAT_FIRST_ACTION_TOOL_NAMES['image-editor']).toBe('image_generate');
    expect(CHAT_FIRST_ACTION_TOOL_NAMES['web-search']).toBe('web_search_run');
    expect(CHAT_FIRST_ACTION_TOOL_NAMES['code-interpreter']).toBe('code_run');
    expect(CHAT_FIRST_ACTION_TOOL_NAMES['file-search']).toBe('file_search_run');
    expect(CHAT_FIRST_ACTION_TOOL_NAMES.voice).toBe('voice_realtime_actions');
    expect(CHAT_FIRST_ACTION_TOOL_NAMES.developer).toBe('developer_actions');

    for (const name of Object.values(CHAT_FIRST_TOOL_NAMES)) {
      expect(CHAT_FIRST_FEATURE_TOOL_NAMES).toContain(name);
      expect(isChatFirstToolName(name)).toBe(true);
    }
    for (const [toolId, name] of Object.entries(CHAT_FIRST_ACTION_TOOL_NAMES)) {
      expect(CHAT_FIRST_FEATURE_TOOL_NAMES).toContain(name);
      expect(isChatFirstToolName(name)).toBe(true);
      expect(getChatFirstToolIdForToolName(name)).toBe(toolId);
      expect(getChatFirstToolNamesForId(toolId as never)).toContain(name);
    }
    expect(isChatFirstToolName('delete_everything')).toBe(false);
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
      toolId: 'business',
      prompt: 'GST bill for 12 items',
    });
    expect(parseChatFirstSlashCommand('/doc Quarterly report')).toMatchObject({
      toolId: 'office',
    });
    expect(parseChatFirstSlashCommand('/not-a-command hello')).toBeNull();
    expect(parseChatFirstSlashCommand('plain chat')).toBeNull();
    expect(parseChatFirstSlashCommand('/data a,b\n1,2')).toMatchObject({
      toolId: 'data-lab',
      prompt: 'a,b\n1,2',
    });
    expect(parseChatFirstSlashCommand('/paper add My thesis')?.toolId).toBe('research-studio');
    expect(parseChatFirstSlashCommand('/search latest AI news')?.toolId).toBe('web-search');
    expect(parseChatFirstSlashCommand('/code print(1)')?.toolId).toBe('code-interpreter');
    expect(parseChatFirstSlashCommand('/files-search budget')?.toolId).toBe('file-search');
    expect(parseChatFirstSlashCommand('/generate-image a cat')?.toolId).toBe('image-editor');
    expect(parseChatFirstSlashCommand('/call physics')?.toolId).toBe('voice');
    expect(parseChatFirstSlashCommand('/redact my phone number')?.toolId).toBe('trust');
    expect(parseChatFirstSlashCommand('/translate hello')?.toolId).toBe('language');
    expect(parseChatFirstSlashCommand('/whatsapp')?.toolId).toBe('messaging');
    expect(parseChatFirstSlashCommand('/plans')?.toolId).toBe('payments');
    expect(parseChatFirstSlashCommand('/template invoice')?.toolId).toBe('templates');
    expect(parseChatFirstSlashCommand('/template-update tpl-1')?.toolId).toBe('templates');
    expect(parseChatFirstSlashCommand('/template-delete tpl-1')?.toolId).toBe('templates');
    expect(parseChatFirstSlashCommand('/expert CA')?.toolId).toBe('experts');
    expect(parseChatFirstSlashCommand('/digilocker')?.toolId).toBe('india-connectors');
    expect(parseChatFirstSlashCommand('/semester')?.toolId).toBe('student');
    expect(parseChatFirstSlashCommand('/viva')?.toolId).toBe('medical');
    expect(parseChatFirstSlashCommand('/lab-report titration')?.toolId).toBe('engineering');
    expect(parseChatFirstSlashCommand('/validate-idea tiffin')?.toolId).toBe('founder');
    expect(parseChatFirstSlashCommand('/wa-reply hello')?.toolId).toBe('business');
    expect(parseChatFirstSlashCommand('/offline')?.toolId).toBe('offline');
    expect(parseChatFirstSlashCommand('/today')?.toolId).toBe('today');
    expect(parseChatFirstSlashCommand('/scan note')?.toolId).toBe('document-ai');
    expect(parseChatFirstSlashCommand('/project website')?.toolId).toBe('projects');
    expect(parseChatFirstSlashCommand('/knowledge notes')?.toolId).toBe('knowledge');
    expect(parseChatFirstSlashCommand('/prompt standup')?.toolId).toBe('prompts');
    expect(parseChatFirstSlashCommand('/bookmark')?.toolId).toBe('bookmarks');
    expect(parseChatFirstSlashCommand('/remember Hindi')?.toolId).toBe('memories');
    expect(parseChatFirstSlashCommand('/schedule daily')?.toolId).toBe('schedules');
    expect(parseChatFirstSlashCommand('/share')?.toolId).toBe('share');
    expect(parseChatFirstSlashCommand('/files')?.toolId).toBe('files');
    expect(parseChatFirstSlashCommand('/notifications')?.toolId).toBe('notifications');
    expect(parseChatFirstSlashCommand('/insights')?.toolId).toBe('insights');
    expect(parseChatFirstSlashCommand('/personalize')?.toolId).toBe('personalization');
    expect(parseChatFirstSlashCommand('/agent')?.toolId).toBe('agents');
    expect(parseChatFirstSlashCommand('/billing')?.toolId).toBe('billing');
    expect(parseChatFirstSlashCommand('/mcp')?.toolId).toBe('mcp');
    expect(parseChatFirstSlashCommand('/export pdf')?.toolId).toBe('export');
    expect(parseChatFirstSlashCommand('/role student')?.toolId).toBe('role');
    expect(parseChatFirstSlashCommand('/admin audit')?.toolId).toBe('admin');
    expect(resolveChatFirstToolId('data-lab')).toBe('data-lab');
    expect(resolveChatFirstToolId('/research')).toBe('deep-research');
    expect(resolveChatFirstToolId('api')).toBe('developer');
    expect(resolveChatFirstToolId('not-a-tool')).toBeNull();
    expect(resolveChatFirstToolId(42)).toBeNull();
  });

  it('exposes unique slash commands for the client picker', () => {
    const commands = getChatFirstSlashCommands();
    const names = commands.map((entry) => entry.command);
    expect(new Set(names).size).toBe(names.length);
    expect(commands.length).toBeGreaterThanOrEqual(100);
    for (const entry of commands) {
      expect(entry.toolId).toBeTruthy();
      expect(entry.description).toBeTruthy();
    }
    expect(commands.find((entry) => entry.command === 'invoice')?.toolId).toBe('business');
    expect(commands.find((entry) => entry.command === 'doc')?.toolId).toBe('office');
    expect(commands.find((entry) => entry.command === 'paper')?.toolId).toBe('research-studio');
    expect(commands.find((entry) => entry.command === 'admin')?.toolId).toBe('admin');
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

    expect(routeChatFirstIntent('Show my today summary and habits').toolId).toBe('today');
    expect(routeChatFirstIntent('Scan this document with OCR').toolId).toBe('document-ai');
    expect(routeChatFirstIntent('Redact the PII from this text').toolId).toBe('trust');
    expect(routeChatFirstIntent('Translate this to Hindi').toolId).toBe('language');
    expect(routeChatFirstIntent('Connect my WhatsApp').toolId).toBe('messaging');
    expect(routeChatFirstIntent('Show student plans and pricing').toolId).toBe('payments');
    expect(routeChatFirstIntent('Find a template for a leave letter').toolId).toBe('templates');
    expect(routeChatFirstIntent('Find a CA expert for GST').toolId).toBe('experts');
    expect(routeChatFirstIntent('Check my DigiLocker status').toolId).toBe('india-connectors');
    expect(routeChatFirstIntent('Show my semester summary').toolId).toBe('student');
    expect(routeChatFirstIntent('Start a clinical viva').toolId).toBe('medical');
    expect(routeChatFirstIntent('Write a lab report for titration').toolId).toBe('engineering');
    expect(routeChatFirstIntent('Build a literature matrix for my thesis').toolId).toBe(
      'research-studio',
    );
    expect(routeChatFirstIntent('Validate my startup idea').toolId).toBe('founder');
    expect(routeChatFirstIntent('Create a GST invoice for Sharma Traders').toolId).toBe('business');
    expect(routeChatFirstIntent('Open offline settings').toolId).toBe('offline');
    expect(routeChatFirstIntent('Create a project for website redesign').toolId).toBe('projects');
    expect(routeChatFirstIntent('Create a knowledge base for my notes').toolId).toBe('knowledge');
    expect(routeChatFirstIntent('Save a prompt for standup updates').toolId).toBe('prompts');
    expect(routeChatFirstIntent('Bookmark this message').toolId).toBe('bookmarks');
    expect(routeChatFirstIntent('Remember that I prefer Hindi').toolId).toBe('memories');
    expect(routeChatFirstIntent('Schedule a recurring prompt every Monday').toolId).toBe(
      'schedules',
    );
    expect(routeChatFirstIntent('Share this conversation with my team').toolId).toBe('share');
    expect(routeChatFirstIntent('Search my files for the budget').toolId).toBe('file-search');
    expect(routeChatFirstIntent('List my uploaded files').toolId).toBe('files');
    expect(routeChatFirstIntent('Show my notifications').toolId).toBe('notifications');
    expect(routeChatFirstIntent('Show my usage insights').toolId).toBe('insights');
    expect(routeChatFirstIntent('Update my writing style').toolId).toBe('personalization');
    expect(routeChatFirstIntent('List my agents').toolId).toBe('agents');
    expect(routeChatFirstIntent('Search the web for latest news on AI').toolId).toBe('web-search');
    expect(routeChatFirstIntent('Run this code in Python').toolId).toBe('code-interpreter');
    expect(routeChatFirstIntent('Show my billing status').toolId).toBe('billing');
    expect(routeChatFirstIntent('List MCP servers').toolId).toBe('mcp');
    expect(routeChatFirstIntent('Export this conversation as PDF').toolId).toBe('export');
    expect(routeChatFirstIntent('Switch my role to student').toolId).toBe('role');
    expect(routeChatFirstIntent('Show the admin audit summary').toolId).toBe('admin');
  });

  it('auto-routes attached documents to document-ai when no explicit tool matches', () => {
    const routed = routeChatFirstIntent('Summarize this', { hasDocuments: true });
    expect(routed).toMatchObject({
      toolId: 'document-ai',
      intent: 'document-ai',
      confidence: 0.7,
      reason: 'document attached',
    });
    expect(routed.toolNames).toContain(CHAT_FIRST_ACTION_TOOL_NAMES['document-ai']);
    expect(routeChatFirstIntent('/study photosynthesis', { hasDocuments: true }).toolId).toBe(
      'study',
    );
    expect(
      routeChatFirstIntent('Create a pitch deck for investors', { hasDocuments: true }).toolId,
    ).toBe('office');
    expect(routeChatFirstIntent('Hello there', { hasDocuments: false }).toolId).toBeNull();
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

  it('auto-equips role preset tools when a valid role is supplied', () => {
    const student = resolveChatFirstToolNames({ text: 'Hello', role: 'student' });
    expect(student.toolNames).toEqual(
      expect.arrayContaining([
        CHAT_FIRST_ACTION_TOOL_NAMES.student,
        CHAT_FIRST_ACTION_TOOL_NAMES['web-search'],
        CHAT_FIRST_ACTION_TOOL_NAMES.prompts,
        CHAT_FIRST_ACTION_TOOL_NAMES.schedules,
        CHAT_FIRST_ACTION_TOOL_NAMES.files,
        CHAT_FIRST_TOOL_NAMES.studyCreateSet,
      ]),
    );
    expect(student.intent.toolId).toBeNull();

    const business = resolveChatFirstToolNames({ text: 'Hello', role: 'business' });
    expect(business.toolNames).toEqual(
      expect.arrayContaining([
        CHAT_FIRST_ACTION_TOOL_NAMES.business,
        CHAT_FIRST_ACTION_TOOL_NAMES.founder,
        CHAT_FIRST_ACTION_TOOL_NAMES.billing,
        CHAT_FIRST_ACTION_TOOL_NAMES.projects,
        CHAT_FIRST_ACTION_TOOL_NAMES.knowledge,
        CHAT_FIRST_ACTION_TOOL_NAMES.schedules,
        CHAT_FIRST_ACTION_TOOL_NAMES.share,
      ]),
    );

    const sme = resolveChatFirstToolNames({ text: 'Hello', role: 'sme' });
    expect(sme.toolNames).toEqual(
      expect.arrayContaining([
        CHAT_FIRST_ACTION_TOOL_NAMES.business,
        CHAT_FIRST_ACTION_TOOL_NAMES.billing,
        CHAT_FIRST_ACTION_TOOL_NAMES.messaging,
        CHAT_FIRST_ACTION_TOOL_NAMES.experts,
      ]),
    );

    const invalid = resolveChatFirstToolNames({
      text: 'Hello',
      role: 'alien' as never,
    });
    expect(invalid.toolNames).toEqual([]);

    const withDocument = resolveChatFirstToolNames({ text: 'Summarize this', hasDocuments: true });
    expect(withDocument.toolNames).toContain(CHAT_FIRST_ACTION_TOOL_NAMES['document-ai']);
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
      expect.arrayContaining([
        'browser_*',
        'collab_create_room',
        'office_delete_document',
        'business_actions',
        'payments_actions',
        'messaging_actions',
        'experts_actions',
        'share_actions',
        'india_connectors_actions',
        'admin_actions',
        'projects_actions',
      ]),
    );
  });

  it('assesses action tools by their action argument', () => {
    expect(
      assessActionApproval({ toolName: 'today_actions', args: { action: 'summary' } }),
    ).toBeNull();
    expect(
      assessActionApproval({ toolName: 'today_actions', args: { action: 'habit_create' } }),
    ).toBeNull();
    expect(
      assessActionApproval({ toolName: 'document_ai_actions', args: { action: 'ocr' } }),
    ).toBeNull();
    expect(
      assessActionApproval({ toolName: 'document_ai_actions', args: { action: 'delete' } })
        ?.category,
    ).toBe('destructive');
    expect(
      assessActionApproval({ toolName: 'trust_actions', args: { action: 'redact' } }),
    ).toBeNull();

    expect(
      assessActionApproval({ toolName: 'messaging_actions', args: { action: 'send' } })?.category,
    ).toBe('send');
    expect(
      assessActionApproval({ toolName: 'messaging_actions', args: { action: 'status' } }),
    ).toBeNull();

    expect(
      assessActionApproval({ toolName: 'payments_actions', args: { action: 'upi_create' } })
        ?.category,
    ).toBe('payment');
    expect(
      assessActionApproval({ toolName: 'payments_actions', args: { action: 'upi_verify' } })
        ?.category,
    ).toBe('payment');
    expect(
      assessActionApproval({ toolName: 'payments_actions', args: { action: 'plans' } }),
    ).toBeNull();
    expect(
      assessActionApproval({ toolName: 'experts_actions', args: { action: 'book' } })?.category,
    ).toBe('payment');
    expect(
      assessActionApproval({ toolName: 'experts_actions', args: { action: 'search' } }),
    ).toBeNull();

    expect(
      assessActionApproval({ toolName: 'business_actions', args: { action: 'invoice_payment' } })
        ?.category,
    ).toBe('payment');
    expect(
      assessActionApproval({ toolName: 'business_actions', args: { action: 'udhaar_reminder' } })
        ?.category,
    ).toBe('send');
    expect(
      assessActionApproval({ toolName: 'business_actions', args: { action: 'invoice_create' } }),
    ).toBeNull();
    expect(
      assessActionApproval({
        toolName: 'business_actions',
        args: { action: 'invoice_list', query: 'delete me' },
      }),
    ).toBeNull();

    expect(
      assessActionApproval({ toolName: 'share_actions', args: { action: 'create' } })?.category,
    ).toBe('share');
    expect(
      assessActionApproval({ toolName: 'share_actions', args: { action: 'update' } })?.category,
    ).toBe('share');
    expect(
      assessActionApproval({ toolName: 'share_actions', args: { action: 'revoke' } })?.category,
    ).toBe('destructive');
    expect(
      assessActionApproval({ toolName: 'share_actions', args: { action: 'list' } }),
    ).toBeNull();

    expect(
      assessActionApproval({ toolName: 'india_connectors_actions', args: { action: 'disconnect' } })
        ?.category,
    ).toBe('destructive');
    expect(
      assessActionApproval({ toolName: 'india_connectors_actions', args: { action: 'status' } }),
    ).toBeNull();
    expect(
      assessActionApproval({ toolName: 'projects_actions', args: { action: 'delete' } })?.category,
    ).toBe('destructive');
    expect(
      assessActionApproval({ toolName: 'projects_actions', args: { action: 'create' } }),
    ).toBeNull();
    expect(
      assessActionApproval({ toolName: 'schedules_actions', args: { action: 'delete' } })?.category,
    ).toBe('destructive');
    expect(
      assessActionApproval({ toolName: 'developer_actions', args: { action: 'revoke_api_key' } })
        ?.category,
    ).toBe('destructive');
    expect(
      assessActionApproval({ toolName: 'developer_actions', args: { action: 'create_api_key' } }),
    ).toBeNull();
    expect(
      assessActionApproval({ toolName: 'offline_actions', args: { action: 'cache_clear' } })
        ?.category,
    ).toBe('destructive');
    expect(
      assessActionApproval({ toolName: 'offline_actions', args: { action: 'status' } }),
    ).toBeNull();
    expect(
      assessActionApproval({ toolName: 'admin_actions', args: { action: 'audit_summary' } }),
    ).toBeNull();
    expect(
      assessActionApproval({ toolName: 'admin_actions', args: { action: 'delete_user' } })
        ?.category,
    ).toBe('destructive');

    expect(
      assessActionApproval({ toolName: 'image_generate', args: { action: 'generate' } }),
    ).toBeNull();
    expect(
      assessActionApproval({ toolName: 'web_search_run', args: { action: 'search' } }),
    ).toBeNull();
    expect(assessActionApproval({ toolName: 'code_run', args: { action: 'run' } })).toBeNull();
    expect(
      assessActionApproval({ toolName: 'file_search_run', args: { action: 'search' } }),
    ).toBeNull();
    expect(
      assessActionApproval({ toolName: 'content_actions', args: { action: 'publish' } })?.category,
    ).toBe('publish');
  });
});
