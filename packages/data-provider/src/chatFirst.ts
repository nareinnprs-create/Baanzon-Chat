/**
 * Shared Chat-First IA contract used by the server (tool routing, role
 * presets, approval policy) and the client (Tools Hub, composer, result
 * cards). Keeping the pure rules here means the UI and the agent agree on
 * which tool a message wants and which actions need approval.
 */

export const CHAT_FIRST_TOOL_IDS = [
  'study',
  'tasks',
  'office',
  'audio-overviews',
  'image-editor',
  'browser-agent',
  'connectors',
  'collaboration',
  'data-lab',
  'deep-research',
  'canvas',
  'voice',
  'workflow',
  'developer',
] as const;

export type ChatFirstToolId = (typeof CHAT_FIRST_TOOL_IDS)[number];

export const CHAT_FIRST_ROLE_IDS = [
  'student',
  'medical',
  'engineering',
  'research',
  'business',
  'sme',
] as const;

export type ChatFirstRoleId = (typeof CHAT_FIRST_ROLE_IDS)[number];

export type ChatFirstToolCategory = 'study' | 'create' | 'research' | 'work' | 'connect' | 'build';

export interface ChatFirstToolMeta {
  id: ChatFirstToolId;
  titleKey: string;
  fallbackTitle: string;
  descriptionKey: string;
  fallbackDescription: string;
  category: ChatFirstToolCategory;
  route: string;
  icon: string;
  keywords: string[];
  toolNames: string[];
  slash: string;
  starterPrompt: string;
}

export const CHAT_FIRST_TOOL_NAMES = {
  studyCreateSet: 'study_create_set',
  studyListSets: 'study_list_sets',
  taskCreate: 'task_create',
  taskList: 'task_list',
  taskComplete: 'task_complete',
  officeCreateDocument: 'office_create_document',
  officeListDocuments: 'office_list_documents',
  audioOverviewCreate: 'audio_overview_create',
  audioOverviewList: 'audio_overview_list',
  imageEdit: 'image_edit',
  collabListRooms: 'collab_list_rooms',
  collabCreateRoom: 'collab_create_room',
  collabAddComment: 'collab_add_comment',
} as const;

export const CHAT_FIRST_FEATURE_TOOL_NAMES: readonly string[] =
  Object.values(CHAT_FIRST_TOOL_NAMES);

export const BROWSER_AGENT_TOOL_NAMES = [
  'browser_navigate',
  'browser_click',
  'browser_type',
  'browser_select',
  'browser_extract_text',
  'browser_extract_links',
  'browser_extract_tables',
  'browser_screenshot',
  'browser_fill_form',
  'browser_execute_step',
  'browser_get_run',
] as const;

export const CONNECTOR_TOOL_NAMES = [
  'connector_google_drive_search_files',
  'connector_google_drive_read_file',
  'connector_gmail_list_mail',
  'connector_gmail_read_mail',
  'connector_google_calendar_list_events',
  'connector_google_calendar_create_event',
  'connector_slack_list_channels',
  'connector_slack_list_messages',
  'connector_notion_search_pages',
  'connector_notion_read_page',
  'connector_github_list_repos',
  'connector_github_list_issues',
  'connector_dropbox_list_files',
  'connector_dropbox_search_files',
  'connector_dropbox_read_file',
  'connector_linear_list_issues',
  'connector_linear_search_issues',
] as const;

const CONNECTOR_TOOL_NAME_SET = new Set<string>(CONNECTOR_TOOL_NAMES);
const BROWSER_TOOL_NAME_SET = new Set<string>(BROWSER_AGENT_TOOL_NAMES);
const FEATURE_TOOL_NAME_SET = new Set<string>(CHAT_FIRST_FEATURE_TOOL_NAMES);

export function isChatFirstToolName(toolName: string): boolean {
  if (!toolName) {
    return false;
  }
  return (
    FEATURE_TOOL_NAME_SET.has(toolName) ||
    CONNECTOR_TOOL_NAME_SET.has(toolName) ||
    BROWSER_TOOL_NAME_SET.has(toolName)
  );
}

export function getChatFirstToolIdForToolName(toolName: string): ChatFirstToolId | null {
  if (!toolName) {
    return null;
  }
  if (toolName.startsWith('connector_')) {
    return 'connectors';
  }
  if (toolName.startsWith('browser_')) {
    return 'browser-agent';
  }
  if (toolName.startsWith('study_')) {
    return 'study';
  }
  if (toolName.startsWith('task_')) {
    return 'tasks';
  }
  if (toolName.startsWith('office_')) {
    return 'office';
  }
  if (toolName.startsWith('audio_overview_')) {
    return 'audio-overviews';
  }
  if (toolName === CHAT_FIRST_TOOL_NAMES.imageEdit) {
    return 'image-editor';
  }
  if (toolName.startsWith('collab_')) {
    return 'collaboration';
  }
  return null;
}

export const CHAT_FIRST_TOOLS: readonly ChatFirstToolMeta[] = [
  {
    id: 'study',
    titleKey: 'com_ui_study_title',
    fallbackTitle: 'Study Mode',
    descriptionKey: 'com_ui_chat_first_study_desc',
    fallbackDescription: 'Turn notes, PDFs or a topic into a plan, quiz, flashcards and tutoring.',
    category: 'study',
    route: '/study',
    icon: 'GraduationCap',
    keywords: ['study', 'quiz', 'flashcards', 'exam', 'revision', 'notes', 'syllabus', 'tutor'],
    toolNames: [CHAT_FIRST_TOOL_NAMES.studyCreateSet, CHAT_FIRST_TOOL_NAMES.studyListSets],
    slash: 'study',
    starterPrompt: 'Create a study plan and quiz for ',
  },
  {
    id: 'tasks',
    titleKey: 'com_ui_tasks',
    fallbackTitle: 'Tasks & Reminders',
    descriptionKey: 'com_ui_chat_first_tasks_desc',
    fallbackDescription: 'Create tasks, reminders and a daily brief from chat.',
    category: 'work',
    route: '/tasks',
    icon: 'ListChecks',
    keywords: ['task', 'todo', 'remind', 'reminder', 'deadline', 'due', 'daily brief', 'schedule'],
    toolNames: [
      CHAT_FIRST_TOOL_NAMES.taskCreate,
      CHAT_FIRST_TOOL_NAMES.taskList,
      CHAT_FIRST_TOOL_NAMES.taskComplete,
    ],
    slash: 'task',
    starterPrompt: 'Remind me to ',
  },
  {
    id: 'office',
    titleKey: 'com_ui_office_title',
    fallbackTitle: 'Docs, Slides & Sheets',
    descriptionKey: 'com_ui_chat_first_office_desc',
    fallbackDescription: 'Create documents, presentations, spreadsheets and invoices.',
    category: 'create',
    route: '/office',
    icon: 'FileText',
    keywords: [
      'document',
      'doc',
      'docs',
      'slides',
      'presentation',
      'deck',
      'spreadsheet',
      'sheet',
      'excel',
      'invoice',
      'report',
      'resume',
    ],
    toolNames: [
      CHAT_FIRST_TOOL_NAMES.officeCreateDocument,
      CHAT_FIRST_TOOL_NAMES.officeListDocuments,
    ],
    slash: 'slides',
    starterPrompt: 'Create a presentation on ',
  },
  {
    id: 'audio-overviews',
    titleKey: 'com_ui_audio_overviews_title',
    fallbackTitle: 'Audio Overviews',
    descriptionKey: 'com_ui_chat_first_audio_desc',
    fallbackDescription: 'Turn any topic or conversation into a two-voice podcast overview.',
    category: 'create',
    route: '/audio-overviews',
    icon: 'Headphones',
    keywords: ['audio overview', 'podcast', 'audio', 'listen', 'two-voice', 'voiceover'],
    toolNames: [CHAT_FIRST_TOOL_NAMES.audioOverviewCreate, CHAT_FIRST_TOOL_NAMES.audioOverviewList],
    slash: 'audio',
    starterPrompt: 'Make an audio overview on ',
  },
  {
    id: 'image-editor',
    titleKey: 'com_ui_image_editor_title',
    fallbackTitle: 'Image Editor',
    descriptionKey: 'com_ui_chat_first_image_desc',
    fallbackDescription:
      'Inpaint, remove objects, replace backgrounds, upscale and create variations.',
    category: 'create',
    route: '/image-editor',
    icon: 'Image',
    keywords: [
      'edit image',
      'image edit',
      'remove background',
      'inpaint',
      'upscale',
      'outpaint',
      'object removal',
    ],
    toolNames: [CHAT_FIRST_TOOL_NAMES.imageEdit],
    slash: 'image',
    starterPrompt: 'Remove the background from ',
  },
  {
    id: 'browser-agent',
    titleKey: 'com_ui_browser_agent_title',
    fallbackTitle: 'Browser Agent',
    descriptionKey: 'com_ui_chat_first_browser_desc',
    fallbackDescription:
      'Browse allowlisted sites, fill forms and extract page data with approval.',
    category: 'connect',
    route: '/browser-agent',
    icon: 'Bot',
    keywords: ['browse', 'browser', 'website', 'scrape', 'fill form', 'click on', 'web page'],
    toolNames: [...BROWSER_AGENT_TOOL_NAMES],
    slash: 'browse',
    starterPrompt: 'Open and summarize ',
  },
  {
    id: 'connectors',
    titleKey: 'com_ui_connectors_title',
    fallbackTitle: 'Connectors',
    descriptionKey: 'com_ui_chat_first_connectors_desc',
    fallbackDescription:
      'Search Drive, Gmail, Calendar, Slack, Notion, GitHub, Dropbox and Linear.',
    category: 'connect',
    route: '/connectors',
    icon: 'Plug',
    keywords: [
      'gmail',
      'google drive',
      'drive',
      'calendar',
      'slack',
      'notion',
      'github',
      'dropbox',
      'linear',
      'connect',
    ],
    toolNames: [...CONNECTOR_TOOL_NAMES],
    slash: 'connect',
    starterPrompt: 'Search my Gmail for ',
  },
  {
    id: 'collaboration',
    titleKey: 'com_ui_collab_title',
    fallbackTitle: 'Collaboration',
    descriptionKey: 'com_ui_chat_first_collab_desc',
    fallbackDescription: 'Create shared rooms, comments and presence for team drafts.',
    category: 'work',
    route: '/collaboration',
    icon: 'Users',
    keywords: [
      'collaborate',
      'collaboration',
      'shared room',
      'team room',
      'comment on',
      'review with team',
    ],
    toolNames: [
      CHAT_FIRST_TOOL_NAMES.collabListRooms,
      CHAT_FIRST_TOOL_NAMES.collabCreateRoom,
      CHAT_FIRST_TOOL_NAMES.collabAddComment,
    ],
    slash: 'collab',
    starterPrompt: 'Create a shared room for ',
  },
  {
    id: 'data-lab',
    titleKey: 'com_ui_data_lab_title',
    fallbackTitle: 'Data Lab',
    descriptionKey: 'com_ui_chat_first_data_desc',
    fallbackDescription: 'Analyze CSV and spreadsheet data, run statistics and build charts.',
    category: 'research',
    route: '/data-lab',
    icon: 'Table2',
    keywords: ['csv', 'dataset', 'data analysis', 'analyze data', 'spreadsheet analysis', 'chart'],
    toolNames: [],
    slash: 'data',
    starterPrompt: 'Analyze this dataset: ',
  },
  {
    id: 'deep-research',
    titleKey: 'com_ui_deep_research_feature_title',
    fallbackTitle: 'Deep Research',
    descriptionKey: 'com_ui_chat_first_research_desc',
    fallbackDescription: 'Run cited multi-step research and literature reviews.',
    category: 'research',
    route: '/deep-research',
    icon: 'Microscope',
    keywords: [
      'deep research',
      'literature review',
      'research paper',
      'systematic review',
      'cite sources',
    ],
    toolNames: [],
    slash: 'research',
    starterPrompt: 'Do a literature review on ',
  },
  {
    id: 'canvas',
    titleKey: 'com_ui_canvas_title',
    fallbackTitle: 'Canvas',
    descriptionKey: 'com_ui_chat_first_canvas_desc',
    fallbackDescription: 'Draft and edit long-form content on a side-by-side canvas.',
    category: 'create',
    route: '/canvas',
    icon: 'PanelsTopLeft',
    keywords: ['canvas', 'long-form draft', 'edit document'],
    toolNames: [],
    slash: 'canvas',
    starterPrompt: 'Open a canvas for ',
  },
  {
    id: 'voice',
    titleKey: 'com_ui_voice_title',
    fallbackTitle: 'Live Voice',
    descriptionKey: 'com_ui_chat_first_voice_desc',
    fallbackDescription: 'Talk to Baanzon with camera or screen sharing.',
    category: 'connect',
    route: '/voice',
    icon: 'Mic',
    keywords: ['live voice', 'voice mode', 'camera', 'screen share'],
    toolNames: [],
    slash: 'voice',
    starterPrompt: 'Start a voice session about ',
  },
  {
    id: 'workflow',
    titleKey: 'com_ui_workflow_title',
    fallbackTitle: 'Workflows',
    descriptionKey: 'com_ui_chat_first_workflow_desc',
    fallbackDescription: 'Build repeatable multi-step automations.',
    category: 'build',
    route: '/workflow',
    icon: 'Workflow',
    keywords: ['workflow', 'automate', 'automation', 'pipeline'],
    toolNames: [],
    slash: 'workflow',
    starterPrompt: 'Build a workflow that ',
  },
  {
    id: 'developer',
    titleKey: 'com_ui_developer_title',
    fallbackTitle: 'Developer',
    descriptionKey: 'com_ui_chat_first_developer_desc',
    fallbackDescription: 'Manage API keys, webhooks and public API usage.',
    category: 'build',
    route: '/developer',
    icon: 'Code2',
    keywords: ['api key', 'webhook', 'public api', 'developer'],
    toolNames: [],
    slash: 'api',
    starterPrompt: 'Create an API key for ',
  },
];

const TOOL_BY_ID = new Map<ChatFirstToolId, ChatFirstToolMeta>(
  CHAT_FIRST_TOOLS.map((tool) => [tool.id, tool]),
);

export function getChatFirstToolMeta(id: ChatFirstToolId): ChatFirstToolMeta | undefined {
  return TOOL_BY_ID.get(id);
}

export function getChatFirstToolNamesForId(id: ChatFirstToolId): string[] {
  return [...(TOOL_BY_ID.get(id)?.toolNames ?? [])];
}

export function isChatFirstToolId(value: unknown): value is ChatFirstToolId {
  return typeof value === 'string' && TOOL_BY_ID.has(value as ChatFirstToolId);
}

export function isChatFirstRoleId(value: unknown): value is ChatFirstRoleId {
  return typeof value === 'string' && (CHAT_FIRST_ROLE_IDS as readonly string[]).includes(value);
}

export interface ChatFirstRolePreset {
  id: ChatFirstRoleId;
  titleKey: string;
  fallbackTitle: string;
  descriptionKey: string;
  fallbackDescription: string;
  icon: string;
  toolIds: ChatFirstToolId[];
  starterPrompts: Array<{ key: string; fallback: string }>;
  workspacePath: string;
}

export const CHAT_FIRST_ROLE_PRESETS: readonly ChatFirstRolePreset[] = [
  {
    id: 'student',
    titleKey: 'com_ui_role_student_title',
    fallbackTitle: 'Student',
    descriptionKey: 'com_ui_role_student_desc',
    fallbackDescription: 'Classes, assignments, exams and revision.',
    icon: 'GraduationCap',
    toolIds: ['study', 'tasks', 'office', 'audio-overviews', 'deep-research'],
    starterPrompts: [
      {
        key: 'com_ui_role_student_starter_1',
        fallback: 'Make a quiz and flashcards from my notes',
      },
      {
        key: 'com_ui_role_student_starter_2',
        fallback: 'Explain this topic step by step for my exam',
      },
      { key: 'com_ui_role_student_starter_3', fallback: 'Plan my study week and add deadlines' },
    ],
    workspacePath: '/study',
  },
  {
    id: 'medical',
    titleKey: 'com_ui_role_medical_title',
    fallbackTitle: 'Medical',
    descriptionKey: 'com_ui_role_medical_desc',
    fallbackDescription: 'Clinical study, viva practice and revision.',
    icon: 'Stethoscope',
    toolIds: ['study', 'tasks', 'audio-overviews', 'deep-research', 'office'],
    starterPrompts: [
      { key: 'com_ui_role_medical_starter_1', fallback: 'Quiz me on this clinical case' },
      { key: 'com_ui_role_medical_starter_2', fallback: 'Make a revision plan for my subject' },
      { key: 'com_ui_role_medical_starter_3', fallback: 'Turn these notes into an audio overview' },
    ],
    workspacePath: '/study',
  },
  {
    id: 'engineering',
    titleKey: 'com_ui_role_engineering_title',
    fallbackTitle: 'Engineering',
    descriptionKey: 'com_ui_role_engineering_desc',
    fallbackDescription: 'Lab reports, formulas, code and placements.',
    icon: 'Cpu',
    toolIds: ['study', 'office', 'tasks', 'data-lab', 'workflow'],
    starterPrompts: [
      {
        key: 'com_ui_role_engineering_starter_1',
        fallback: 'Write a lab report for this experiment',
      },
      { key: 'com_ui_role_engineering_starter_2', fallback: 'Solve this problem step by step' },
      { key: 'com_ui_role_engineering_starter_3', fallback: 'Create slides for my project review' },
    ],
    workspacePath: '/office',
  },
  {
    id: 'research',
    titleKey: 'com_ui_role_research_title',
    fallbackTitle: 'Research',
    descriptionKey: 'com_ui_role_research_desc',
    fallbackDescription: 'Literature, thesis chapters, data and citations.',
    icon: 'Microscope',
    toolIds: ['deep-research', 'data-lab', 'office', 'audio-overviews', 'tasks'],
    starterPrompts: [
      { key: 'com_ui_role_research_starter_1', fallback: 'Do a literature review on this topic' },
      { key: 'com_ui_role_research_starter_2', fallback: 'Turn my findings into a thesis outline' },
      { key: 'com_ui_role_research_starter_3', fallback: 'Analyze this dataset and summarize it' },
    ],
    workspacePath: '/deep-research',
  },
  {
    id: 'business',
    titleKey: 'com_ui_role_business_title',
    fallbackTitle: 'Business',
    descriptionKey: 'com_ui_role_business_desc',
    fallbackDescription: 'Pitches, plans, customers and operations.',
    icon: 'Briefcase',
    toolIds: ['office', 'tasks', 'connectors', 'collaboration', 'audio-overviews'],
    starterPrompts: [
      { key: 'com_ui_role_business_starter_1', fallback: 'Draft a business plan for my idea' },
      { key: 'com_ui_role_business_starter_2', fallback: 'Create a pitch deck for investors' },
      { key: 'com_ui_role_business_starter_3', fallback: 'Make a task list for this week' },
    ],
    workspacePath: '/office',
  },
  {
    id: 'sme',
    titleKey: 'com_ui_role_sme_title',
    fallbackTitle: 'SME / Vendor',
    descriptionKey: 'com_ui_role_sme_desc',
    fallbackDescription: 'Invoices, bills, customers, stock and follow-ups.',
    icon: 'Store',
    toolIds: ['office', 'tasks', 'image-editor', 'connectors', 'collaboration'],
    starterPrompts: [
      { key: 'com_ui_role_sme_starter_1', fallback: 'Create a GST invoice for this order' },
      { key: 'com_ui_role_sme_starter_2', fallback: 'Write a WhatsApp reply to this customer' },
      { key: 'com_ui_role_sme_starter_3', fallback: 'Remind me to follow up on pending payments' },
    ],
    workspacePath: '/office',
  },
];

const ROLE_BY_ID = new Map<ChatFirstRoleId, ChatFirstRolePreset>(
  CHAT_FIRST_ROLE_PRESETS.map((role) => [role.id, role]),
);

export function getChatFirstRolePreset(id: ChatFirstRoleId): ChatFirstRolePreset | undefined {
  return ROLE_BY_ID.get(id);
}

/* ------------------------------------------------------------------ Slash */

export interface ChatFirstSlashCommand {
  command: string;
  toolId: ChatFirstToolId;
  prompt: string;
  raw: string;
}

const SLASH_COMMANDS: Record<string, ChatFirstToolId> = {
  study: 'study',
  quiz: 'study',
  flashcards: 'study',
  task: 'tasks',
  tasks: 'tasks',
  todo: 'tasks',
  remind: 'tasks',
  doc: 'office',
  docs: 'office',
  slides: 'office',
  sheet: 'office',
  sheets: 'office',
  office: 'office',
  invoice: 'office',
  audio: 'audio-overviews',
  podcast: 'audio-overviews',
  image: 'image-editor',
  'edit-image': 'image-editor',
  browse: 'browser-agent',
  browser: 'browser-agent',
  connect: 'connectors',
  connectors: 'connectors',
  collab: 'collaboration',
  collaborate: 'collaboration',
  research: 'deep-research',
  data: 'data-lab',
  canvas: 'canvas',
  voice: 'voice',
  workflow: 'workflow',
  api: 'developer',
  developer: 'developer',
};

export function parseChatFirstSlashCommand(text: string): ChatFirstSlashCommand | null {
  const trimmed = (text ?? '').trim();
  const match = /^\/([a-zA-Z0-9-]+)(?:\s+([\s\S]*))?$/.exec(trimmed);
  if (!match) {
    return null;
  }
  const command = match[1].toLowerCase();
  const toolId = SLASH_COMMANDS[command];
  if (!toolId) {
    return null;
  }
  return {
    command,
    toolId,
    prompt: (match[2] ?? '').trim(),
    raw: trimmed,
  };
}

/* ----------------------------------------------------------------- Intent */

export type ChatFirstIntentId = ChatFirstToolId | 'chat';

export interface ChatFirstIntent {
  intent: ChatFirstIntentId;
  toolId: ChatFirstToolId | null;
  toolNames: string[];
  route: string | null;
  confidence: number;
  reason: string;
  slash?: ChatFirstSlashCommand;
}

const INTENT_RULES: Array<{ toolId: ChatFirstToolId; pattern: RegExp; reason: string }> = [
  {
    toolId: 'image-editor',
    pattern:
      /\b(remove|erase|replace|change)\s+(the\s+)?background\b|\b(inpaint|outpaint|upscale|object removal|image edit|edit (this|the|my) (image|photo|picture))\b/i,
    reason: 'image editing request',
  },
  {
    toolId: 'audio-overviews',
    pattern: /\b(audio overview|podcast|two[- ]voice|voiceover|listen to this)\b/i,
    reason: 'audio overview request',
  },
  {
    toolId: 'study',
    pattern:
      /\b(quiz|flashcards?|study plan|study set|revision plan|revise|practice questions|mock test|syllabus|exam prep)\b/i,
    reason: 'study request',
  },
  {
    toolId: 'tasks',
    pattern:
      /\b(remind me|reminder|add (a )?task|create (a )?task|todo|to-do|deadline|due date|daily brief)\b/i,
    reason: 'task or reminder request',
  },
  {
    toolId: 'connectors',
    pattern:
      /\b(search|check|read|find)\b[^.!?]{0,40}\b(gmail|email|inbox|google drive|drive|calendar|slack|notion|github|dropbox|linear)\b|\b(connect|sync)\b[^.!?]{0,30}\b(gmail|drive|calendar|slack|notion|github|dropbox|linear)\b/i,
    reason: 'connector request',
  },
  {
    toolId: 'office',
    pattern:
      /\b(create|make|draft|write|generate|build)\b[^.!?]{0,50}\b(document|doc|slides?|presentation|deck|spreadsheet|sheet|excel|invoice|report|resume)\b|^\s*(invoice|quotation|purchase order)\b/i,
    reason: 'document creation request',
  },
  {
    toolId: 'browser-agent',
    pattern:
      /\b(browse|open (the )?website|visit (the )?site|scrape|fill (out )?(the )?form|click on|extract (the )?(page|links|table))\b/i,
    reason: 'browser action request',
  },
  {
    toolId: 'collaboration',
    pattern:
      /\b(collab|collaborate|shared room|team room|comment on|review with (my )?team|invite .* to (the )?room)\b/i,
    reason: 'collaboration request',
  },
  {
    toolId: 'deep-research',
    pattern:
      /\b(deep research|literature review|systematic review|research paper|cite sources|find papers?)\b/i,
    reason: 'research request',
  },
  {
    toolId: 'data-lab',
    pattern:
      /\b(analy[sz]e|upload|load)\b[^.!?]{0,30}\b(csv|dataset|spreadsheet|data)\b|\bdata analysis\b/i,
    reason: 'data analysis request',
  },
];

export function routeChatFirstIntent(
  text: string,
  options: { hasImages?: boolean } = {},
): ChatFirstIntent {
  const slash = parseChatFirstSlashCommand(text);
  if (slash) {
    const meta = getChatFirstToolMeta(slash.toolId);
    return {
      intent: slash.toolId,
      toolId: slash.toolId,
      toolNames: getChatFirstToolNamesForId(slash.toolId),
      route: meta?.route ?? null,
      confidence: 1,
      reason: `slash command /${slash.command}`,
      slash,
    };
  }
  const trimmed = (text ?? '').trim();
  if (
    options.hasImages &&
    /\b(edit|remove|replace|upscale|background|retouch|inpaint)\b/i.test(trimmed)
  ) {
    const meta = getChatFirstToolMeta('image-editor');
    return {
      intent: 'image-editor',
      toolId: 'image-editor',
      toolNames: getChatFirstToolNamesForId('image-editor'),
      route: meta?.route ?? null,
      confidence: 0.8,
      reason: 'image attached with edit request',
    };
  }
  for (const rule of INTENT_RULES) {
    if (rule.pattern.test(trimmed)) {
      const meta = getChatFirstToolMeta(rule.toolId);
      return {
        intent: rule.toolId,
        toolId: rule.toolId,
        toolNames: getChatFirstToolNamesForId(rule.toolId),
        route: meta?.route ?? null,
        confidence: 0.75,
        reason: rule.reason,
      };
    }
  }
  return {
    intent: 'chat',
    toolId: null,
    toolNames: [],
    route: null,
    confidence: 0,
    reason: 'plain chat',
  };
}

/** Merge explicit tool selections with the tools routed from the message. */
export function resolveChatFirstToolNames(input: {
  text?: string | null;
  hasImages?: boolean;
  requestedToolIds?: readonly string[] | null;
  requestedToolNames?: readonly string[] | null;
}): { toolNames: string[]; intent: ChatFirstIntent } {
  const intent = routeChatFirstIntent(input.text ?? '', { hasImages: input.hasImages });
  const names = new Set<string>();
  for (const name of intent.toolNames) {
    if (isChatFirstToolName(name)) {
      names.add(name);
    }
  }
  for (const id of input.requestedToolIds ?? []) {
    if (isChatFirstToolId(id)) {
      for (const name of getChatFirstToolNamesForId(id)) {
        names.add(name);
      }
    }
  }
  for (const name of input.requestedToolNames ?? []) {
    if (isChatFirstToolName(name)) {
      names.add(name);
    }
  }
  return { toolNames: Array.from(names), intent };
}

/* --------------------------------------------------------------- Approval */

export type ActionApprovalCategory =
  | 'browser'
  | 'send'
  | 'share'
  | 'publish'
  | 'payment'
  | 'destructive';

export interface ActionApprovalAssessment {
  category: ActionApprovalCategory;
  requiresApproval: true;
  allowedDecisions: Array<'approve' | 'reject' | 'edit'>;
  labelKey: string;
  fallbackLabel: string;
  reason: string;
}

/** Glob patterns mirrored into baanzon.yaml `toolApproval.ask`. */
export const CHAT_FIRST_APPROVAL_ASK_PATTERNS: readonly string[] = [
  'browser_*',
  'connector_google_calendar_create_event',
  'collab_create_room',
  'collab_add_comment',
  'task_delete',
  'office_delete_document',
];

const PAYMENT_PATTERN = /\b(payment|pay|upi|checkout|transfer|refund|invoice\s+pay|purchase)\b/i;
const DESTRUCTIVE_PATTERN =
  /\b(delete|remove|drop|truncate|overwrite|erase|purge|wipe|destroy|revoke)\b/i;
const PUBLISH_PATTERN = /\b(publish|post|tweet|announce|go live|deploy)\b/i;
const SHARE_PATTERN = /\b(share|invite|collaborat|comment|grant access|send link)\b/i;
const SEND_PATTERN = /\b(send|email|message|reply|notify|forward)\b/i;

function flattenArgs(value: unknown): string {
  if (value == null) {
    return '';
  }
  if (typeof value === 'string') {
    return value;
  }
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

/**
 * One approval policy for every chat-first action. The server hook uses it to
 * pause the run before a risky call, and the client result card uses it to
 * explain why a call needed confirmation.
 */
export function assessActionApproval(input: {
  toolName?: string | null;
  args?: unknown;
  text?: string | null;
}): ActionApprovalAssessment | null {
  const toolName = input.toolName ?? '';
  const readableToolName = toolName.replace(/_/g, ' ');
  const haystack = `${readableToolName} ${flattenArgs(input.args)} ${input.text ?? ''}`;

  if (toolName.startsWith('browser_')) {
    return {
      category: 'browser',
      requiresApproval: true,
      allowedDecisions: ['approve', 'reject', 'edit'],
      labelKey: 'com_ui_approval_category_browser',
      fallbackLabel: 'Browser action',
      reason: 'Browser actions need your approval before Baanzon controls a page.',
    };
  }
  if (PAYMENT_PATTERN.test(haystack)) {
    return {
      category: 'payment',
      requiresApproval: true,
      allowedDecisions: ['approve', 'reject'],
      labelKey: 'com_ui_approval_category_payment',
      fallbackLabel: 'Payment or money movement',
      reason: 'Payments and money movement need explicit approval.',
    };
  }
  if (DESTRUCTIVE_PATTERN.test(haystack)) {
    return {
      category: 'destructive',
      requiresApproval: true,
      allowedDecisions: ['approve', 'reject'],
      labelKey: 'com_ui_approval_category_destructive',
      fallbackLabel: 'Destructive action',
      reason: 'This action can delete or overwrite data and needs explicit approval.',
    };
  }
  if (PUBLISH_PATTERN.test(haystack)) {
    return {
      category: 'publish',
      requiresApproval: true,
      allowedDecisions: ['approve', 'reject', 'edit'],
      labelKey: 'com_ui_approval_category_publish',
      fallbackLabel: 'Publish action',
      reason: 'Publishing makes this content visible to others and needs approval.',
    };
  }
  if (toolName === 'collab_create_room' || SHARE_PATTERN.test(haystack)) {
    return {
      category: 'share',
      requiresApproval: true,
      allowedDecisions: ['approve', 'reject', 'edit'],
      labelKey: 'com_ui_approval_category_share',
      fallbackLabel: 'Share or invite',
      reason: 'Sharing or inviting people needs your approval.',
    };
  }
  if (
    (toolName.startsWith('connector_') && /create|post|send|update|upload/i.test(toolName)) ||
    SEND_PATTERN.test(haystack)
  ) {
    return {
      category: 'send',
      requiresApproval: true,
      allowedDecisions: ['approve', 'reject', 'edit'],
      labelKey: 'com_ui_approval_category_send',
      fallbackLabel: 'Send or write action',
      reason: 'Sending or writing to a connected service needs approval.',
    };
  }
  return null;
}
