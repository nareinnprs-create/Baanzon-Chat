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
  'today',
  'document-ai',
  'trust',
  'language',
  'messaging',
  'payments',
  'templates',
  'experts',
  'india-connectors',
  'student',
  'medical',
  'engineering',
  'research-studio',
  'founder',
  'business',
  'offline',
  'projects',
  'knowledge',
  'prompts',
  'bookmarks',
  'memories',
  'schedules',
  'share',
  'files',
  'notifications',
  'insights',
  'personalization',
  'agents',
  'web-search',
  'code-interpreter',
  'file-search',
  'billing',
  'mcp',
  'export',
  'role',
  'admin',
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

export type ChatFirstToolCategory =
  | 'study'
  | 'create'
  | 'research'
  | 'work'
  | 'connect'
  | 'build'
  | 'india';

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
  dataLabAnalyze: 'data_lab_analyze',
  deepResearchCreate: 'deep_research_create',
  canvasCreateDraft: 'canvas_create_draft',
  voiceOpenGuide: 'voice_open_guide',
  workflowList: 'workflow_list',
  workflowCreate: 'workflow_create',
  developerListApiKeys: 'developer_list_api_keys',
  developerGetUsage: 'developer_get_usage',
} as const;

/** One generic action tool per workspace/group, keyed by chat-first tool id. */
export const CHAT_FIRST_ACTION_TOOL_NAMES = {
  today: 'today_actions',
  'document-ai': 'document_ai_actions',
  trust: 'trust_actions',
  language: 'language_actions',
  messaging: 'messaging_actions',
  payments: 'payments_actions',
  templates: 'templates_actions',
  experts: 'experts_actions',
  'india-connectors': 'india_connectors_actions',
  student: 'student_actions',
  medical: 'medical_actions',
  engineering: 'engineering_actions',
  'research-studio': 'research_actions',
  founder: 'founder_actions',
  business: 'business_actions',
  offline: 'offline_actions',
  projects: 'projects_actions',
  knowledge: 'knowledge_actions',
  prompts: 'prompts_actions',
  bookmarks: 'bookmarks_actions',
  memories: 'memories_actions',
  schedules: 'schedules_actions',
  share: 'share_actions',
  files: 'files_actions',
  notifications: 'notifications_actions',
  insights: 'insights_actions',
  personalization: 'personalization_actions',
  agents: 'agents_actions',
  'image-editor': 'image_generate',
  'web-search': 'web_search_run',
  'code-interpreter': 'code_run',
  'file-search': 'file_search_run',
  voice: 'voice_realtime_actions',
  billing: 'billing_actions',
  developer: 'developer_actions',
  mcp: 'mcp_actions',
  export: 'export_actions',
  role: 'role_actions',
  admin: 'admin_actions',
} as const satisfies Partial<Record<ChatFirstToolId, string>>;

export const CHAT_FIRST_FEATURE_TOOL_NAMES: readonly string[] = [
  ...Object.values(CHAT_FIRST_TOOL_NAMES),
  ...Object.values(CHAT_FIRST_ACTION_TOOL_NAMES),
];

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
const ACTION_TOOL_ID_BY_NAME = new Map<string, ChatFirstToolId>(
  (Object.entries(CHAT_FIRST_ACTION_TOOL_NAMES) as Array<[ChatFirstToolId, string]>).map(
    ([id, name]) => [name, id],
  ),
);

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
  const actionToolId = ACTION_TOOL_ID_BY_NAME.get(toolName);
  if (actionToolId) {
    return actionToolId;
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
  if (toolName.startsWith('data_lab_')) {
    return 'data-lab';
  }
  if (toolName.startsWith('deep_research_')) {
    return 'deep-research';
  }
  if (toolName.startsWith('canvas_')) {
    return 'canvas';
  }
  if (toolName.startsWith('voice_')) {
    return 'voice';
  }
  if (toolName.startsWith('workflow_')) {
    return 'workflow';
  }
  if (toolName.startsWith('developer_')) {
    return 'developer';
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
    toolNames: [CHAT_FIRST_TOOL_NAMES.imageEdit, CHAT_FIRST_ACTION_TOOL_NAMES['image-editor']],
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
    toolNames: [CHAT_FIRST_TOOL_NAMES.dataLabAnalyze],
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
    toolNames: [CHAT_FIRST_TOOL_NAMES.deepResearchCreate],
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
    toolNames: [CHAT_FIRST_TOOL_NAMES.canvasCreateDraft],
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
    toolNames: [CHAT_FIRST_TOOL_NAMES.voiceOpenGuide, CHAT_FIRST_ACTION_TOOL_NAMES.voice],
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
    toolNames: [CHAT_FIRST_TOOL_NAMES.workflowList, CHAT_FIRST_TOOL_NAMES.workflowCreate],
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
    toolNames: [
      CHAT_FIRST_TOOL_NAMES.developerListApiKeys,
      CHAT_FIRST_TOOL_NAMES.developerGetUsage,
      CHAT_FIRST_ACTION_TOOL_NAMES.developer,
    ],
    slash: 'api',
    starterPrompt: 'Create an API key for ',
  },
  {
    id: 'today',
    titleKey: 'com_ui_today_title',
    fallbackTitle: 'Today',
    descriptionKey: 'com_ui_india_today_desc',
    fallbackDescription: 'Your daily command center: tasks, habits, study, business and reminders.',
    category: 'india',
    route: '/today',
    icon: 'CalendarDays',
    keywords: ['today', 'dashboard', 'daily brief', 'habits', 'routine', 'day'],
    toolNames: [CHAT_FIRST_ACTION_TOOL_NAMES.today],
    slash: 'today',
    starterPrompt: 'Plan my day',
  },
  {
    id: 'document-ai',
    titleKey: 'com_ui_document_ai_title',
    fallbackTitle: 'Document AI',
    descriptionKey: 'com_ui_india_document_ai_desc',
    fallbackDescription: 'OCR for Indian notes, marksheets, invoices, receipts and lab reports.',
    category: 'india',
    route: '/document-ai',
    icon: 'ScanText',
    keywords: ['ocr', 'scan', 'marksheet', 'invoice', 'receipt', 'prescription', 'document'],
    toolNames: [CHAT_FIRST_ACTION_TOOL_NAMES['document-ai']],
    slash: 'scan',
    starterPrompt: 'Scan this document',
  },
  {
    id: 'trust',
    titleKey: 'com_ui_trust_privacy_title',
    fallbackTitle: 'Trust & Privacy',
    descriptionKey: 'com_ui_india_trust_desc',
    fallbackDescription: 'No-training defaults, PII redaction, citation checks and privacy audit.',
    category: 'india',
    route: '/trust',
    icon: 'ShieldCheck',
    keywords: ['privacy', 'pii', 'redact', 'trust', 'citation', 'data residency'],
    toolNames: [CHAT_FIRST_ACTION_TOOL_NAMES.trust],
    slash: 'trust',
    starterPrompt: 'Check this answer for citations',
  },
  {
    id: 'language',
    titleKey: 'com_ui_language_title',
    fallbackTitle: 'Language',
    descriptionKey: 'com_ui_india_language_desc',
    fallbackDescription: 'Hinglish and 22 Indian languages: detect, translate and transliterate.',
    category: 'india',
    route: '/language',
    icon: 'Languages',
    keywords: ['hindi', 'hinglish', 'tamil', 'telugu', 'bengali', 'marathi', 'language'],
    toolNames: [CHAT_FIRST_ACTION_TOOL_NAMES.language],
    slash: 'translate',
    starterPrompt: 'Translate this to Hinglish',
  },
  {
    id: 'messaging',
    titleKey: 'com_ui_messaging_title',
    fallbackTitle: 'WhatsApp & Telegram',
    descriptionKey: 'com_ui_india_messaging_desc',
    fallbackDescription: 'Chat with Baanzon from WhatsApp or Telegram and receive reminders.',
    category: 'india',
    route: '/messaging',
    icon: 'MessageCircle',
    keywords: ['whatsapp', 'telegram', 'chat', 'bot', 'reminders'],
    toolNames: [CHAT_FIRST_ACTION_TOOL_NAMES.messaging],
    slash: 'whatsapp',
    starterPrompt: 'Connect my WhatsApp',
  },
  {
    id: 'payments',
    titleKey: 'com_ui_payments_title',
    fallbackTitle: 'UPI & Plans',
    descriptionKey: 'com_ui_india_payments_desc',
    fallbackDescription: 'INR student, family and SME packs with UPI payment and credits.',
    category: 'india',
    route: '/payments',
    icon: 'IndianRupee',
    keywords: ['upi', 'payment', 'plan', 'credits', 'inr', 'pricing'],
    toolNames: [CHAT_FIRST_ACTION_TOOL_NAMES.payments],
    slash: 'plans',
    starterPrompt: 'Show student plans',
  },
  {
    id: 'templates',
    titleKey: 'com_ui_templates_title',
    fallbackTitle: 'Indian Templates',
    descriptionKey: 'com_ui_india_templates_desc',
    fallbackDescription:
      'Curated Indian templates for study, research, business, legal and SME work.',
    category: 'india',
    route: '/templates',
    icon: 'LayoutTemplate',
    keywords: ['template', 'format', 'dpr', 'invoice', 'assignment', 'thesis'],
    toolNames: [CHAT_FIRST_ACTION_TOOL_NAMES.templates],
    slash: 'template',
    starterPrompt: 'Find a template for ',
  },
  {
    id: 'experts',
    titleKey: 'com_ui_experts_title',
    fallbackTitle: 'Expert Agents',
    descriptionKey: 'com_ui_india_experts_desc',
    fallbackDescription: 'Verified Indian expert agents: CA, doctor-educator, UPSC, DSA, thesis.',
    category: 'india',
    route: '/experts',
    icon: 'BadgeCheck',
    keywords: ['expert', 'ca', 'gst', 'mentor', 'coach', 'advisor', 'marketplace'],
    toolNames: [CHAT_FIRST_ACTION_TOOL_NAMES.experts],
    slash: 'expert',
    starterPrompt: 'Find a CA for GST',
  },
  {
    id: 'india-connectors',
    titleKey: 'com_ui_india_connectors_title',
    fallbackTitle: 'India Connectors',
    descriptionKey: 'com_ui_india_connectors_desc',
    fallbackDescription:
      'DigiLocker, ABC, NPTEL, Tally, Zoho, Razorpay, PhonePe, Paytm, Shiprocket.',
    category: 'india',
    route: '/india-connectors',
    icon: 'Cable',
    keywords: ['digilocker', 'abc', 'nptel', 'tally', 'zoho', 'razorpay', 'phonepe', 'paytm'],
    toolNames: [CHAT_FIRST_ACTION_TOOL_NAMES['india-connectors']],
    slash: 'india-connectors',
    starterPrompt: 'Connect DigiLocker',
  },
  {
    id: 'student',
    titleKey: 'com_ui_student_workspace_title',
    fallbackTitle: 'Student Workspace',
    descriptionKey: 'com_ui_india_student_desc',
    fallbackDescription: 'Semester command center, exam prep and placement hub.',
    category: 'india',
    route: '/student',
    icon: 'GraduationCap',
    keywords: ['semester', 'attendance', 'exam', 'jee', 'neet', 'upsc', 'gate', 'placement'],
    toolNames: [CHAT_FIRST_ACTION_TOOL_NAMES.student],
    slash: 'student',
    starterPrompt: 'Show my semester summary',
  },
  {
    id: 'medical',
    titleKey: 'com_ui_medical_workspace_title',
    fallbackTitle: 'Medical Viva',
    descriptionKey: 'com_ui_india_medical_desc',
    fallbackDescription: 'Clinical cases, OSCE/viva practice and cited guideline references.',
    category: 'india',
    route: '/medical',
    icon: 'Stethoscope',
    keywords: ['medical', 'mbbs', 'viva', 'osce', 'clinical case', 'nursing'],
    toolNames: [CHAT_FIRST_ACTION_TOOL_NAMES.medical],
    slash: 'viva',
    starterPrompt: 'Start a clinical viva',
  },
  {
    id: 'engineering',
    titleKey: 'com_ui_engineering_workspace_title',
    fallbackTitle: 'Engineering Lab',
    descriptionKey: 'com_ui_india_engineering_desc',
    fallbackDescription: 'Lab reports, viva, STEM solver and coding/DSA/GATE practice.',
    category: 'india',
    route: '/engineering',
    icon: 'Cpu',
    keywords: ['lab report', 'viva', 'stem', 'dsa', 'coding', 'gate', 'engineering'],
    toolNames: [CHAT_FIRST_ACTION_TOOL_NAMES.engineering],
    slash: 'lab-report',
    starterPrompt: 'Write a lab report for ',
  },
  {
    id: 'research-studio',
    titleKey: 'com_ui_research_workspace_title',
    fallbackTitle: 'Research Studio',
    descriptionKey: 'com_ui_india_research_desc',
    fallbackDescription: 'Literature review matrix, BibTeX/RIS, thesis chapters and originality.',
    category: 'india',
    route: '/research',
    icon: 'BookOpenCheck',
    keywords: ['literature', 'thesis', 'paper', 'bibtex', 'citation', 'phd'],
    toolNames: [CHAT_FIRST_ACTION_TOOL_NAMES['research-studio']],
    slash: 'paper',
    starterPrompt: 'Build a literature matrix',
  },
  {
    id: 'founder',
    titleKey: 'com_ui_founder_workspace_title',
    fallbackTitle: 'Founder Studio',
    descriptionKey: 'com_ui_india_founder_desc',
    fallbackDescription: 'Validate ideas, generate business plans/DPR and match Indian schemes.',
    category: 'india',
    route: '/founder',
    icon: 'Rocket',
    keywords: ['startup', 'business plan', 'dpr', 'mudra', 'msme', 'loan', 'scheme'],
    toolNames: [CHAT_FIRST_ACTION_TOOL_NAMES.founder],
    slash: 'validate-idea',
    starterPrompt: 'Validate my startup idea',
  },
  {
    id: 'business',
    titleKey: 'com_ui_business_workspace_title',
    fallbackTitle: 'SME Business',
    descriptionKey: 'com_ui_india_business_desc',
    fallbackDescription: 'WhatsApp copilot, GST billing, udhaar ledger and expense cashflow.',
    category: 'india',
    route: '/business',
    icon: 'Store',
    keywords: ['invoice', 'gst', 'udhaar', 'billing', 'expense', 'cashflow', 'sme'],
    toolNames: [CHAT_FIRST_ACTION_TOOL_NAMES.business],
    slash: 'invoice',
    starterPrompt: 'Create a GST invoice',
  },
  {
    id: 'offline',
    titleKey: 'com_ui_offline_title',
    fallbackTitle: 'Offline & Low-Data',
    descriptionKey: 'com_ui_india_offline_desc',
    fallbackDescription: 'Queue actions offline, cache workspace notes and save data on 2G.',
    category: 'india',
    route: '/offline',
    icon: 'WifiOff',
    keywords: ['offline', 'low data', '2g', 'cache', 'queue', 'save data'],
    toolNames: [CHAT_FIRST_ACTION_TOOL_NAMES.offline],
    slash: 'offline',
    starterPrompt: 'Open offline settings',
  },
  {
    id: 'projects',
    titleKey: 'com_ui_chat_first_projects_title',
    fallbackTitle: 'Projects',
    descriptionKey: 'com_ui_chat_first_projects_desc',
    fallbackDescription: 'Group conversations into projects, assign chats and record decisions.',
    category: 'work',
    route: '/projects',
    icon: 'Briefcase',
    keywords: ['project', 'projects', 'workspace', 'decision', 'assign conversation'],
    toolNames: [CHAT_FIRST_ACTION_TOOL_NAMES.projects],
    slash: 'project',
    starterPrompt: 'Create a project for ',
  },
  {
    id: 'knowledge',
    titleKey: 'com_ui_chat_first_knowledge_title',
    fallbackTitle: 'Knowledge',
    descriptionKey: 'com_ui_chat_first_knowledge_desc',
    fallbackDescription: 'Create knowledge collections, add documents and retrieve cited answers.',
    category: 'work',
    route: '/knowledge',
    icon: 'BookOpenCheck',
    keywords: ['knowledge', 'knowledge base', 'collection', 'retrieve', 'rag'],
    toolNames: [CHAT_FIRST_ACTION_TOOL_NAMES.knowledge],
    slash: 'knowledge',
    starterPrompt: 'Create a knowledge base for ',
  },
  {
    id: 'prompts',
    titleKey: 'com_ui_chat_first_prompts_title',
    fallbackTitle: 'Prompts',
    descriptionKey: 'com_ui_chat_first_prompts_desc',
    fallbackDescription: 'Save, list, reuse and delete your reusable prompts.',
    category: 'work',
    route: '/prompts',
    icon: 'LayoutTemplate',
    keywords: ['prompt', 'prompts', 'saved prompt', 'prompt library'],
    toolNames: [CHAT_FIRST_ACTION_TOOL_NAMES.prompts],
    slash: 'prompt',
    starterPrompt: 'Save a prompt for ',
  },
  {
    id: 'bookmarks',
    titleKey: 'com_ui_chat_first_bookmarks_title',
    fallbackTitle: 'Bookmarks',
    descriptionKey: 'com_ui_chat_first_bookmarks_desc',
    fallbackDescription: 'Bookmark important messages and conversations for quick recall.',
    category: 'work',
    route: '/tools',
    icon: 'ListChecks',
    keywords: ['bookmark', 'bookmarks', 'saved message', 'favorite'],
    toolNames: [CHAT_FIRST_ACTION_TOOL_NAMES.bookmarks],
    slash: 'bookmark',
    starterPrompt: 'Bookmark this message as ',
  },
  {
    id: 'memories',
    titleKey: 'com_ui_chat_first_memories_title',
    fallbackTitle: 'Memories',
    descriptionKey: 'com_ui_chat_first_memories_desc',
    fallbackDescription: 'Remember preferences and facts, list them and forget what you choose.',
    category: 'work',
    route: '/tools',
    icon: 'BookOpenCheck',
    keywords: ['memory', 'memories', 'remember', 'forget', 'preferences'],
    toolNames: [CHAT_FIRST_ACTION_TOOL_NAMES.memories],
    slash: 'remember',
    starterPrompt: 'Remember that ',
  },
  {
    id: 'schedules',
    titleKey: 'com_ui_chat_first_schedules_title',
    fallbackTitle: 'Scheduled Prompts',
    descriptionKey: 'com_ui_chat_first_schedules_desc',
    fallbackDescription: 'Create recurring prompts and run them on a schedule.',
    category: 'work',
    route: '/tools',
    icon: 'CalendarDays',
    keywords: ['schedule', 'scheduled prompt', 'recurring', 'cron', 'automation'],
    toolNames: [CHAT_FIRST_ACTION_TOOL_NAMES.schedules],
    slash: 'schedule',
    starterPrompt: 'Schedule a prompt to ',
  },
  {
    id: 'share',
    titleKey: 'com_ui_chat_first_share_title',
    fallbackTitle: 'Share',
    descriptionKey: 'com_ui_chat_first_share_desc',
    fallbackDescription: 'Create, update, inspect and revoke conversation share links.',
    category: 'work',
    route: '/tools',
    icon: 'Users',
    keywords: ['share', 'share link', 'public link', 'revoke share'],
    toolNames: [CHAT_FIRST_ACTION_TOOL_NAMES.share],
    slash: 'share',
    starterPrompt: 'Share this conversation',
  },
  {
    id: 'files',
    titleKey: 'com_ui_chat_first_files_title',
    fallbackTitle: 'Files',
    descriptionKey: 'com_ui_chat_first_files_desc',
    fallbackDescription: 'List, search, attach and delete your uploaded files.',
    category: 'work',
    route: '/tools',
    icon: 'FileText',
    keywords: ['file', 'files', 'upload', 'attach', 'delete file'],
    toolNames: [CHAT_FIRST_ACTION_TOOL_NAMES.files],
    slash: 'files',
    starterPrompt: 'List my files',
  },
  {
    id: 'notifications',
    titleKey: 'com_ui_chat_first_notifications_title',
    fallbackTitle: 'Notifications',
    descriptionKey: 'com_ui_chat_first_notifications_desc',
    fallbackDescription: 'Read notifications, check unread counts and clear them.',
    category: 'work',
    route: '/tools',
    icon: 'MessageCircle',
    keywords: ['notification', 'notifications', 'unread', 'mark read'],
    toolNames: [CHAT_FIRST_ACTION_TOOL_NAMES.notifications],
    slash: 'notifications',
    starterPrompt: 'Show my notifications',
  },
  {
    id: 'insights',
    titleKey: 'com_ui_chat_first_insights_title',
    fallbackTitle: 'Insights',
    descriptionKey: 'com_ui_chat_first_insights_desc',
    fallbackDescription: 'See usage summaries and breakdowns across your workspace.',
    category: 'work',
    route: '/insights',
    icon: 'Table2',
    keywords: ['insights', 'usage', 'analytics', 'breakdown', 'stats'],
    toolNames: [CHAT_FIRST_ACTION_TOOL_NAMES.insights],
    slash: 'insights',
    starterPrompt: 'Show my usage insights',
  },
  {
    id: 'personalization',
    titleKey: 'com_ui_chat_first_personalization_title',
    fallbackTitle: 'Personalization',
    descriptionKey: 'com_ui_chat_first_personalization_desc',
    fallbackDescription: 'Manage your profile, response styles and custom instructions.',
    category: 'work',
    route: '/tools',
    icon: 'Wrench',
    keywords: ['personalize', 'profile', 'writing style', 'custom instructions', 'preferences'],
    toolNames: [CHAT_FIRST_ACTION_TOOL_NAMES.personalization],
    slash: 'personalize',
    starterPrompt: 'Show my personalization profile',
  },
  {
    id: 'agents',
    titleKey: 'com_ui_chat_first_agents_title',
    fallbackTitle: 'Agents & Skills',
    descriptionKey: 'com_ui_chat_first_agents_desc',
    fallbackDescription: 'Create and run custom agents and enable skills.',
    category: 'work',
    route: '/agents',
    icon: 'Bot',
    keywords: ['agent', 'agents', 'skills', 'enable skill', 'custom agent'],
    toolNames: [CHAT_FIRST_ACTION_TOOL_NAMES.agents],
    slash: 'agent',
    starterPrompt: 'List my agents',
  },
  {
    id: 'web-search',
    titleKey: 'com_ui_chat_first_web_search_title',
    fallbackTitle: 'Web Search',
    descriptionKey: 'com_ui_chat_first_web_search_desc',
    fallbackDescription: 'Search the live web and summarize current results.',
    category: 'research',
    route: '/search',
    icon: 'Microscope',
    keywords: ['web search', 'search the web', 'google', 'online', 'news'],
    toolNames: [CHAT_FIRST_ACTION_TOOL_NAMES['web-search']],
    slash: 'search',
    starterPrompt: 'Search the web for ',
  },
  {
    id: 'code-interpreter',
    titleKey: 'com_ui_chat_first_code_interpreter_title',
    fallbackTitle: 'Code Interpreter',
    descriptionKey: 'com_ui_chat_first_code_interpreter_desc',
    fallbackDescription: 'Run code in Python or JavaScript and inspect the output.',
    category: 'build',
    route: '/tools',
    icon: 'Code2',
    keywords: ['code', 'python', 'javascript', 'run code', 'execute code'],
    toolNames: [CHAT_FIRST_ACTION_TOOL_NAMES['code-interpreter']],
    slash: 'code',
    starterPrompt: 'Run this code: ',
  },
  {
    id: 'file-search',
    titleKey: 'com_ui_chat_first_file_search_title',
    fallbackTitle: 'File Search',
    descriptionKey: 'com_ui_chat_first_file_search_desc',
    fallbackDescription: 'Search across your uploaded files for relevant passages.',
    category: 'work',
    route: '/tools',
    icon: 'FileText',
    keywords: ['file search', 'search files', 'find in files', 'documents search'],
    toolNames: [CHAT_FIRST_ACTION_TOOL_NAMES['file-search']],
    slash: 'files-search',
    starterPrompt: 'Search my files for ',
  },
  {
    id: 'billing',
    titleKey: 'com_ui_chat_first_billing_title',
    fallbackTitle: 'Billing',
    descriptionKey: 'com_ui_chat_first_billing_desc',
    fallbackDescription: 'Check subscription status, plans and billing details.',
    category: 'work',
    route: '/plans',
    icon: 'IndianRupee',
    keywords: ['billing', 'subscription', 'plan status', 'invoice history'],
    toolNames: [CHAT_FIRST_ACTION_TOOL_NAMES.billing],
    slash: 'billing',
    starterPrompt: 'Show my billing status',
  },
  {
    id: 'mcp',
    titleKey: 'com_ui_chat_first_mcp_title',
    fallbackTitle: 'MCP',
    descriptionKey: 'com_ui_chat_first_mcp_desc',
    fallbackDescription: 'List connected MCP servers and tools and run them from chat.',
    category: 'work',
    route: '/tools',
    icon: 'Plug',
    keywords: ['mcp', 'model context protocol', 'mcp server', 'mcp tool'],
    toolNames: [CHAT_FIRST_ACTION_TOOL_NAMES.mcp],
    slash: 'mcp',
    starterPrompt: 'List MCP tools',
  },
  {
    id: 'export',
    titleKey: 'com_ui_chat_first_export_title',
    fallbackTitle: 'Export',
    descriptionKey: 'com_ui_chat_first_export_desc',
    fallbackDescription: 'Export conversations as Markdown, JSON or PDF.',
    category: 'work',
    route: '/tools',
    icon: 'FileText',
    keywords: ['export', 'download conversation', 'markdown', 'pdf'],
    toolNames: [CHAT_FIRST_ACTION_TOOL_NAMES.export],
    slash: 'export',
    starterPrompt: 'Export this conversation as PDF',
  },
  {
    id: 'role',
    titleKey: 'com_ui_chat_first_role_title',
    fallbackTitle: 'Role Presets',
    descriptionKey: 'com_ui_chat_first_role_desc',
    fallbackDescription:
      'Switch between student, medical, engineering, research, business and SME presets.',
    category: 'work',
    route: '/tools',
    icon: 'Users',
    keywords: ['role', 'preset', 'switch role', 'student role', 'business role'],
    toolNames: [CHAT_FIRST_ACTION_TOOL_NAMES.role],
    slash: 'role',
    starterPrompt: 'Switch to the student role',
  },
  {
    id: 'admin',
    titleKey: 'com_ui_chat_first_admin_title',
    fallbackTitle: 'Admin',
    descriptionKey: 'com_ui_chat_first_admin_desc',
    fallbackDescription: 'Admin audit summaries, user lookup and retention status.',
    category: 'work',
    route: '/admin/enterprise',
    icon: 'ShieldCheck',
    keywords: ['admin', 'audit', 'users lookup', 'retention'],
    toolNames: [CHAT_FIRST_ACTION_TOOL_NAMES.admin],
    slash: 'admin',
    starterPrompt: 'Show the admin audit summary',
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
    toolIds: [
      'study',
      'tasks',
      'office',
      'audio-overviews',
      'deep-research',
      'student',
      'today',
      'document-ai',
      'templates',
      'web-search',
      'prompts',
      'schedules',
      'files',
    ],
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
    toolIds: [
      'study',
      'tasks',
      'audio-overviews',
      'deep-research',
      'office',
      'medical',
      'today',
      'document-ai',
      'web-search',
    ],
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
    toolIds: [
      'study',
      'office',
      'tasks',
      'data-lab',
      'workflow',
      'engineering',
      'today',
      'templates',
      'code-interpreter',
      'web-search',
    ],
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
    toolIds: [
      'deep-research',
      'data-lab',
      'office',
      'audio-overviews',
      'tasks',
      'research-studio',
      'today',
      'templates',
      'knowledge',
      'web-search',
      'files',
    ],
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
    toolIds: [
      'office',
      'tasks',
      'connectors',
      'collaboration',
      'audio-overviews',
      'business',
      'founder',
      'today',
      'billing',
      'projects',
      'knowledge',
      'schedules',
      'share',
    ],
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
    toolIds: [
      'office',
      'tasks',
      'image-editor',
      'connectors',
      'collaboration',
      'business',
      'payments',
      'templates',
      'today',
      'billing',
      'messaging',
      'experts',
    ],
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

/** Role-specific home/empty-chat config derived from the role preset. */
export interface ChatFirstRoleHome {
  role: ChatFirstRoleId;
  titleKey: string;
  fallbackTitle: string;
  descriptionKey: string;
  fallbackDescription: string;
  icon: string;
  starterPrompts: Array<{ key: string; fallback: string }>;
  quickToolIds: ChatFirstToolId[];
  workspacePath: string;
}

export function getChatFirstRoleHome(id: ChatFirstRoleId): ChatFirstRoleHome | undefined {
  const preset = ROLE_BY_ID.get(id);
  if (!preset) {
    return undefined;
  }
  return {
    role: preset.id,
    titleKey: preset.titleKey,
    fallbackTitle: preset.fallbackTitle,
    descriptionKey: preset.descriptionKey,
    fallbackDescription: preset.fallbackDescription,
    icon: preset.icon,
    starterPrompts: preset.starterPrompts.map((starter) => ({ ...starter })),
    quickToolIds: preset.toolIds.slice(0, 4),
    workspacePath: preset.workspacePath,
  };
}

/* ------------------------------------------------------------------ Slash */

export interface ChatFirstSlashCommand {
  command: string;
  toolId: ChatFirstToolId;
  prompt: string;
  raw: string;
}

const SLASH_COMMAND_DEFINITIONS: ReadonlyArray<{
  command: string;
  toolId: ChatFirstToolId;
  description: string;
}> = [
  { command: 'study', toolId: 'study', description: 'Create a study plan, quiz and flashcards' },
  { command: 'quiz', toolId: 'study', description: 'Quiz yourself on a topic' },
  { command: 'flashcards', toolId: 'study', description: 'Generate flashcards from notes' },
  { command: 'task', toolId: 'tasks', description: 'Create a task or reminder' },
  { command: 'tasks', toolId: 'tasks', description: 'List or manage tasks' },
  { command: 'todo', toolId: 'tasks', description: 'Add a to-do item' },
  { command: 'remind', toolId: 'tasks', description: 'Set a reminder' },
  { command: 'doc', toolId: 'office', description: 'Create or list Office documents' },
  { command: 'docs', toolId: 'office', description: 'Create or list Office documents' },
  { command: 'slides', toolId: 'office', description: 'Create a presentation' },
  { command: 'sheet', toolId: 'office', description: 'Create a spreadsheet' },
  { command: 'sheets', toolId: 'office', description: 'Create a spreadsheet' },
  { command: 'office', toolId: 'office', description: 'Open Office document actions' },
  { command: 'audio', toolId: 'audio-overviews', description: 'Create an audio overview' },
  {
    command: 'podcast',
    toolId: 'audio-overviews',
    description: 'Create a podcast-style audio overview',
  },
  { command: 'image', toolId: 'image-editor', description: 'Edit or generate an image' },
  { command: 'edit-image', toolId: 'image-editor', description: 'Edit an image' },
  { command: 'browse', toolId: 'browser-agent', description: 'Browse a website with approval' },
  { command: 'browser', toolId: 'browser-agent', description: 'Browse a website with approval' },
  {
    command: 'connect',
    toolId: 'connectors',
    description: 'Use connected apps like Gmail or Drive',
  },
  {
    command: 'connectors',
    toolId: 'connectors',
    description: 'Use connected apps like Gmail or Drive',
  },
  { command: 'collab', toolId: 'collaboration', description: 'Create or list collaboration rooms' },
  {
    command: 'collaborate',
    toolId: 'collaboration',
    description: 'Create or list collaboration rooms',
  },
  { command: 'research', toolId: 'deep-research', description: 'Run deep research on a topic' },
  { command: 'data', toolId: 'data-lab', description: 'Analyze CSV or spreadsheet data' },
  { command: 'canvas', toolId: 'canvas', description: 'Create a long-form canvas draft' },
  { command: 'voice', toolId: 'voice', description: 'Start a live voice session' },
  { command: 'workflow', toolId: 'workflow', description: 'List or create workflows' },
  { command: 'api', toolId: 'developer', description: 'Manage developer API keys' },
  {
    command: 'developer',
    toolId: 'developer',
    description: 'Manage developer API keys and webhooks',
  },
  { command: 'today', toolId: 'today', description: 'Show your daily summary' },
  { command: 'habit', toolId: 'today', description: 'List, add or check in habits' },
  { command: 'scan', toolId: 'document-ai', description: 'OCR a note, marksheet or receipt' },
  { command: 'documents', toolId: 'document-ai', description: 'List your documents' },
  { command: 'document-action', toolId: 'document-ai', description: 'Run an action on a document' },
  { command: 'document-delete', toolId: 'document-ai', description: 'Delete a document' },
  { command: 'trust', toolId: 'trust', description: 'Show trust and privacy settings' },
  { command: 'redact', toolId: 'trust', description: 'Redact personal information from text' },
  { command: 'verify-citations', toolId: 'trust', description: 'Verify citations in text' },
  { command: 'trust-audit', toolId: 'trust', description: 'Show the privacy audit log' },
  { command: 'translate', toolId: 'language', description: 'Translate text' },
  { command: 'hinglish', toolId: 'language', description: 'Convert text to Hinglish' },
  { command: 'transliterate', toolId: 'language', description: 'Transliterate text' },
  { command: 'language', toolId: 'language', description: 'Detect or transform language' },
  { command: 'whatsapp', toolId: 'messaging', description: 'Show WhatsApp and Telegram status' },
  { command: 'send-whatsapp', toolId: 'messaging', description: 'Send a WhatsApp message' },
  { command: 'send-telegram', toolId: 'messaging', description: 'Send a Telegram message' },
  { command: 'conversations', toolId: 'messaging', description: 'List messaging conversations' },
  { command: 'plans', toolId: 'payments', description: 'Show plans and pricing' },
  { command: 'credits', toolId: 'payments', description: 'Show your credits' },
  { command: 'transactions', toolId: 'payments', description: 'List payment transactions' },
  { command: 'upi', toolId: 'payments', description: 'Create a UPI payment' },
  { command: 'upi-verify', toolId: 'payments', description: 'Verify a UPI payment' },
  { command: 'template', toolId: 'templates', description: 'Search Indian templates' },
  { command: 'template-apply', toolId: 'templates', description: 'Apply a template' },
  { command: 'template-save', toolId: 'templates', description: 'Save a template' },
  { command: 'template-update', toolId: 'templates', description: 'Update a custom template' },
  { command: 'template-delete', toolId: 'templates', description: 'Delete a custom template' },
  { command: 'expert', toolId: 'experts', description: 'Search expert agents' },
  { command: 'expert-book', toolId: 'experts', description: 'Book an expert agent' },
  { command: 'india-connectors', toolId: 'india-connectors', description: 'List India connectors' },
  {
    command: 'digilocker',
    toolId: 'india-connectors',
    description: 'Check DigiLocker connector status',
  },
  { command: 'nptel', toolId: 'india-connectors', description: 'Check NPTEL connector status' },
  { command: 'tally', toolId: 'india-connectors', description: 'Check Tally connector status' },
  {
    command: 'razorpay',
    toolId: 'india-connectors',
    description: 'Check Razorpay connector status',
  },
  { command: 'phonepe', toolId: 'india-connectors', description: 'Check PhonePe connector status' },
  { command: 'paytm', toolId: 'india-connectors', description: 'Check Paytm connector status' },
  { command: 'zoho', toolId: 'india-connectors', description: 'Check Zoho connector status' },
  {
    command: 'shiprocket',
    toolId: 'india-connectors',
    description: 'Check Shiprocket connector status',
  },
  {
    command: 'delhivery',
    toolId: 'india-connectors',
    description: 'Check Delhivery connector status',
  },
  { command: 'swayam', toolId: 'india-connectors', description: 'Check SWAYAM connector status' },
  { command: 'abc', toolId: 'india-connectors', description: 'Check ABC connector status' },
  { command: 'semester', toolId: 'student', description: 'Show semester summary' },
  { command: 'attendance', toolId: 'student', description: 'Show attendance summary' },
  { command: 'course', toolId: 'student', description: 'Add or list courses' },
  { command: 'course-list', toolId: 'student', description: 'List courses' },
  { command: 'course-delete', toolId: 'student', description: 'Delete a course' },
  { command: 'exam', toolId: 'student', description: 'Generate an exam' },
  { command: 'exam-list', toolId: 'student', description: 'List exams' },
  { command: 'exam-attempt', toolId: 'student', description: 'Attempt an exam' },
  { command: 'exam-analytics', toolId: 'student', description: 'Show exam analytics' },
  { command: 'jobs', toolId: 'student', description: 'List job applications' },
  { command: 'job-add', toolId: 'student', description: 'Add a job application' },
  { command: 'resume', toolId: 'student', description: 'Build a resume' },
  { command: 'mock-interview', toolId: 'student', description: 'Practice a mock interview' },
  { command: 'viva', toolId: 'medical', description: 'List clinical cases' },
  { command: 'viva-start', toolId: 'medical', description: 'Start a clinical viva' },
  { command: 'viva-grade', toolId: 'medical', description: 'Grade a clinical viva' },
  { command: 'clinical-case', toolId: 'medical', description: 'Search clinical cases' },
  { command: 'medical-reference', toolId: 'medical', description: 'Look up a medical reference' },
  { command: 'lab-report', toolId: 'engineering', description: 'Write a lab report' },
  { command: 'eng-viva', toolId: 'engineering', description: 'Practice an engineering viva' },
  { command: 'solve', toolId: 'engineering', description: 'Solve a STEM problem' },
  { command: 'dsa', toolId: 'engineering', description: 'Practice DSA problems' },
  { command: 'paper', toolId: 'research-studio', description: 'List or add papers' },
  { command: 'paper-delete', toolId: 'research-studio', description: 'Delete a paper' },
  { command: 'matrix', toolId: 'research-studio', description: 'Build a literature matrix' },
  { command: 'bibtex', toolId: 'research-studio', description: 'Import or export BibTeX' },
  { command: 'thesis', toolId: 'research-studio', description: 'List or add thesis chapters' },
  {
    command: 'thesis-comment',
    toolId: 'research-studio',
    description: 'Add a comment to a thesis chapter',
  },
  { command: 'originality', toolId: 'research-studio', description: 'Check originality of text' },
  { command: 'format-thesis', toolId: 'research-studio', description: 'Format a thesis' },
  { command: 'validate-idea', toolId: 'founder', description: 'Validate a startup idea' },
  { command: 'business-plan', toolId: 'founder', description: 'Create a business plan' },
  { command: 'dpr', toolId: 'founder', description: 'Create a detailed project report' },
  { command: 'schemes', toolId: 'founder', description: 'Match government schemes' },
  { command: 'wa-reply', toolId: 'business', description: 'Draft a WhatsApp reply' },
  { command: 'wa-campaign', toolId: 'business', description: 'Draft a WhatsApp campaign' },
  { command: 'wa-product', toolId: 'business', description: 'Draft a WhatsApp product message' },
  { command: 'invoice', toolId: 'business', description: 'Create a GST invoice' },
  { command: 'quotation', toolId: 'business', description: 'Create a quotation' },
  { command: 'po', toolId: 'business', description: 'Create a purchase order' },
  { command: 'invoices', toolId: 'business', description: 'List invoices' },
  { command: 'invoice-pay', toolId: 'business', description: 'Record an invoice payment' },
  { command: 'invoice-export', toolId: 'business', description: 'Export an invoice' },
  { command: 'udhaar', toolId: 'business', description: 'List or add udhaar entries' },
  {
    command: 'udhaar-reminder',
    toolId: 'business',
    description: 'Draft an udhaar payment reminder',
  },
  { command: 'expense', toolId: 'business', description: 'Add an expense' },
  { command: 'expenses', toolId: 'business', description: 'List expenses' },
  { command: 'bill-scan', toolId: 'business', description: 'Scan a bill or receipt' },
  { command: 'cashflow', toolId: 'business', description: 'Show cashflow summary' },
  { command: 'gst-report', toolId: 'business', description: 'Show GST report' },
  { command: 'offline', toolId: 'offline', description: 'Show offline and low-data status' },
  { command: 'low-data', toolId: 'offline', description: 'Turn low-data mode on or off' },
  { command: 'clear-cache', toolId: 'offline', description: 'Clear offline cache' },
  { command: 'project', toolId: 'projects', description: 'Create or list projects' },
  {
    command: 'project-assign',
    toolId: 'projects',
    description: 'Assign a conversation to a project',
  },
  { command: 'project-delete', toolId: 'projects', description: 'Delete a project' },
  {
    command: 'knowledge',
    toolId: 'knowledge',
    description: 'Create or list knowledge collections',
  },
  {
    command: 'knowledge-search',
    toolId: 'knowledge',
    description: 'Search a knowledge collection',
  },
  {
    command: 'knowledge-delete',
    toolId: 'knowledge',
    description: 'Delete a knowledge collection',
  },
  { command: 'prompt', toolId: 'prompts', description: 'Save or list prompts' },
  { command: 'prompt-use', toolId: 'prompts', description: 'Use a saved prompt' },
  { command: 'prompt-delete', toolId: 'prompts', description: 'Delete a saved prompt' },
  { command: 'bookmark', toolId: 'bookmarks', description: 'Bookmark a message' },
  { command: 'bookmarks', toolId: 'bookmarks', description: 'List bookmarks' },
  { command: 'bookmark-remove', toolId: 'bookmarks', description: 'Remove a bookmark' },
  { command: 'remember', toolId: 'memories', description: 'Save a memory' },
  { command: 'forget', toolId: 'memories', description: 'Forget a memory' },
  { command: 'memories', toolId: 'memories', description: 'List memories' },
  { command: 'schedule', toolId: 'schedules', description: 'Create or list scheduled prompts' },
  { command: 'schedule-delete', toolId: 'schedules', description: 'Delete a scheduled prompt' },
  { command: 'schedule-run', toolId: 'schedules', description: 'Run a scheduled prompt now' },
  { command: 'share', toolId: 'share', description: 'Share a conversation' },
  { command: 'share-link', toolId: 'share', description: 'Get a conversation share link' },
  { command: 'share-revoke', toolId: 'share', description: 'Revoke a share link' },
  { command: 'files', toolId: 'files', description: 'List your files' },
  { command: 'file', toolId: 'files', description: 'Search or attach a file' },
  { command: 'file-attach', toolId: 'files', description: 'Attach a file to chat' },
  { command: 'file-delete', toolId: 'files', description: 'Delete a file' },
  { command: 'notifications', toolId: 'notifications', description: 'List notifications' },
  {
    command: 'notifications-read',
    toolId: 'notifications',
    description: 'Mark all notifications as read',
  },
  { command: 'notification-delete', toolId: 'notifications', description: 'Delete a notification' },
  { command: 'insights', toolId: 'insights', description: 'Show usage insights' },
  { command: 'usage', toolId: 'insights', description: 'Show usage summary' },
  {
    command: 'personalize',
    toolId: 'personalization',
    description: 'Show personalization profile',
  },
  {
    command: 'personalize-set',
    toolId: 'personalization',
    description: 'Update personalization profile',
  },
  { command: 'agent', toolId: 'agents', description: 'Create or run an agent' },
  { command: 'agents', toolId: 'agents', description: 'List agents' },
  { command: 'skills', toolId: 'agents', description: 'List agent skills' },
  { command: 'skill-enable', toolId: 'agents', description: 'Enable or disable a skill' },
  {
    command: 'generate-image',
    toolId: 'image-editor',
    description: 'Generate an image from a prompt',
  },
  { command: 'search', toolId: 'web-search', description: 'Search the web' },
  { command: 'code', toolId: 'code-interpreter', description: 'Run code in the code interpreter' },
  { command: 'files-search', toolId: 'file-search', description: 'Search your files' },
  { command: 'call', toolId: 'voice', description: 'Start a realtime voice call' },
  { command: 'billing', toolId: 'billing', description: 'Show billing status and plans' },
  { command: 'api-key', toolId: 'developer', description: 'Create a developer API key' },
  { command: 'api-revoke', toolId: 'developer', description: 'Revoke a developer API key' },
  { command: 'webhook', toolId: 'developer', description: 'Create a webhook' },
  { command: 'webhooks', toolId: 'developer', description: 'List webhooks' },
  { command: 'batch', toolId: 'developer', description: 'Submit a batch job' },
  { command: 'mcp', toolId: 'mcp', description: 'List MCP tools and servers' },
  { command: 'mcp-run', toolId: 'mcp', description: 'Run an MCP tool' },
  { command: 'export', toolId: 'export', description: 'Export a conversation' },
  { command: 'role', toolId: 'role', description: 'Switch your role preset' },
  {
    command: 'admin',
    toolId: 'admin',
    description: 'Run admin audit, user lookup or retention status',
  },
];

const SLASH_COMMANDS: Record<string, ChatFirstToolId> = Object.fromEntries(
  SLASH_COMMAND_DEFINITIONS.map((entry) => [entry.command, entry.toolId]),
);

/** Unique slash commands in a stable order for the client command picker. */
export function getChatFirstSlashCommands(): Array<{
  command: string;
  toolId: ChatFirstToolId;
  description: string;
}> {
  const seen = new Set<string>();
  const commands: Array<{ command: string; toolId: ChatFirstToolId; description: string }> = [];
  for (const entry of SLASH_COMMAND_DEFINITIONS) {
    if (seen.has(entry.command)) {
      continue;
    }
    seen.add(entry.command);
    commands.push({ ...entry });
  }
  return commands;
}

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

/** Resolve a tool id or slash command/alias to a validated chat-first tool id. */
export function resolveChatFirstToolId(value: unknown): ChatFirstToolId | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim().toLowerCase().replace(/^\/+/, '');
  if (!trimmed) {
    return null;
  }
  if (isChatFirstToolId(trimmed)) {
    return trimmed;
  }
  return parseChatFirstSlashCommand(`/${trimmed}`)?.toolId ?? null;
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
    toolId: 'today',
    pattern: /\b(today|daily brief|daily summary|plan my day|my day|habits?|routine)\b/i,
    reason: 'today dashboard request',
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
    toolId: 'trust',
    pattern:
      /\b(redact|pii|privacy (settings|audit)|trust (settings|audit)|verify citations?|citation check|data residency)\b|\b(check|verify)\b[^.!?]{0,30}\bcitations?\b/i,
    reason: 'trust and privacy request',
  },
  {
    toolId: 'language',
    pattern:
      /\b(translate|translation|hinglish|transliterate|transliteration|detect (the )?language|language (detect|transform))\b/i,
    reason: 'language request',
  },
  {
    toolId: 'business',
    pattern:
      /\b(invoices?|quotation|purchase order|gst bill|gst billing|gst report|udhaar|expenses?|cashflow|bill scan|scan (a |the )?bill|wa[- ]reply|whatsapp reply|wa[- ]campaign|wa[- ]product|sme)\b/i,
    reason: 'business request',
  },
  {
    toolId: 'founder',
    pattern:
      /\b(validate (my |an? )?(startup )?idea|startup idea|business plan|dpr|detailed project report|government schemes?|scheme match|mudra|msme loan|stand[- ]?up india)\b/i,
    reason: 'founder request',
  },
  {
    toolId: 'document-ai',
    pattern:
      /\b(ocr|scan (this |a |the )?(document|note|notes|marksheet|prescription|page)|document ai|marksheet)\b/i,
    reason: 'document AI request',
  },
  {
    toolId: 'student',
    pattern:
      /\b(semester|attendance|my courses?|course (add|list|delete|update)|exam (generate|list|attempt|analytics)|generate (an? )?exam|create (an? )?exam|jobs?|job (add|list|application)|resume|mock interview|placement)\b/i,
    reason: 'student workspace request',
  },
  {
    toolId: 'engineering',
    pattern:
      /\b(lab report|engineering viva|eng[- ]viva|stem (solver|problem)|dsa|data structures|coding practice|gate (exam|prep)|solve (this |the )?(problem|equation|expression)|engineering)\b/i,
    reason: 'engineering workspace request',
  },
  {
    toolId: 'medical',
    pattern:
      /\b(clinical cases?|clinical viva|medical viva|viva|osce|mbbs|nursing|medical reference|medical)\b/i,
    reason: 'medical workspace request',
  },
  {
    toolId: 'office',
    pattern:
      /\b(create|make|draft|write|generate|build)\b[^.!?]{0,50}\b(document|doc|slides?|presentation|deck|spreadsheet|sheet|excel|invoice|report|resume)\b|^\s*(invoice|quotation|purchase order)\b/i,
    reason: 'document creation request',
  },
  {
    toolId: 'deep-research',
    pattern:
      /\b(deep research|literature review|systematic review|research paper|cite sources|find papers?)\b/i,
    reason: 'research request',
  },
  {
    toolId: 'research-studio',
    pattern:
      /\b(thesis|bibtex|literature matrix|research matrix|originality|my papers?|paper list|add (a )?paper|chapter (list|add|comment)|format thesis|phd)\b/i,
    reason: 'research studio request',
  },
  {
    toolId: 'templates',
    pattern: /\btemplates?\b/i,
    reason: 'template request',
  },
  {
    toolId: 'experts',
    pattern:
      /\b(expert agents?|experts?|find a ca|chartered accountant|mentor|advisor|book .* expert|gst expert)\b/i,
    reason: 'expert request',
  },
  {
    toolId: 'india-connectors',
    pattern:
      /\b(digilocker|nptel|tally|razorpay|phonepe|paytm|zoho|shiprocket|delhivery|swayam|abc (portal|id)|india connectors?)\b/i,
    reason: 'india connector request',
  },
  {
    toolId: 'share',
    pattern:
      /\b(share (this |the |my )?(conversation|chat)|share link|share chat|revoke (a )?share)\b/i,
    reason: 'share request',
  },
  {
    toolId: 'messaging',
    pattern: /\b(whatsapp|telegram|send (a )?(message|text)|messaging|conversations)\b/i,
    reason: 'messaging request',
  },
  {
    toolId: 'payments',
    pattern:
      /\b(upi|credits?|transactions?|pricing|student plans?|payment plans?|show plans|plans and pricing)\b/i,
    reason: 'payments request',
  },
  {
    toolId: 'billing',
    pattern: /\b(billing|subscription)\b/i,
    reason: 'billing request',
  },
  {
    toolId: 'offline',
    pattern: /\b(offline|low[- ]data|save data|clear cache)\b/i,
    reason: 'offline request',
  },
  {
    toolId: 'projects',
    pattern:
      /\b(my projects?|project list|create (a )?project|add .* to (a )?project|project decision|delete (a )?project)\b/i,
    reason: 'project request',
  },
  {
    toolId: 'knowledge',
    pattern: /\b(knowledge base|knowledge collections?|my knowledge|search knowledge|knowledge)\b/i,
    reason: 'knowledge request',
  },
  {
    toolId: 'prompts',
    pattern: /\b(prompt library|my prompts|saved prompts?|save (a )?prompt|use (a )?prompt)\b/i,
    reason: 'prompt request',
  },
  {
    toolId: 'bookmarks',
    pattern: /\b(bookmarks?|saved messages?|favorite (this )?message)\b/i,
    reason: 'bookmark request',
  },
  {
    toolId: 'memories',
    pattern:
      /\b(memories|save (this )?to memory|remember (that|this)|forget (this|that|my memory))\b/i,
    reason: 'memory request',
  },
  {
    toolId: 'schedules',
    pattern:
      /\b(schedule (a |my )?(prompt|task|reminder|recurring)|scheduled prompts?|recurring prompt|cron|run schedule|schedule list)\b/i,
    reason: 'schedule request',
  },
  {
    toolId: 'file-search',
    pattern:
      /\b(file search|search (my |the )?files|find (in|across) (my )?files|search inside files)\b/i,
    reason: 'file search request',
  },
  {
    toolId: 'files',
    pattern:
      /\b(my files|list files|uploaded files|attach (a )?file|delete (a )?file|file attach)\b/i,
    reason: 'files request',
  },
  {
    toolId: 'notifications',
    pattern: /\b(notifications?|unread count|mark (all )?(as )?read)\b/i,
    reason: 'notifications request',
  },
  {
    toolId: 'personalization',
    pattern:
      /\b(personaliz\w*|writing style|response style|custom instructions|my profile|response preferences)\b/i,
    reason: 'personalization request',
  },
  {
    toolId: 'agents',
    pattern:
      /\b(agent marketplace|create (an )?agent|run (an )?agent|my agents|list agents|agent skills|enable skill|skills)\b/i,
    reason: 'agents request',
  },
  {
    toolId: 'web-search',
    pattern: /\b(web search|search the web|search online|google|look up online|latest news)\b/i,
    reason: 'web search request',
  },
  {
    toolId: 'code-interpreter',
    pattern:
      /\b(run (this |the )?code|execute (this |the )?code|code interpreter|python|javascript|debug (this )?code)\b/i,
    reason: 'code interpreter request',
  },
  {
    toolId: 'developer',
    pattern: /\b(api keys?|api usage|public api|webhooks?)\b/i,
    reason: 'developer request',
  },
  {
    toolId: 'insights',
    pattern: /\b(insights|usage breakdown|usage analytics|token usage|usage summary|my usage)\b/i,
    reason: 'insights request',
  },
  {
    toolId: 'mcp',
    pattern: /\b(mcp|model context protocol|mcp servers?|mcp tools?)\b/i,
    reason: 'mcp request',
  },
  {
    toolId: 'export',
    pattern:
      /\b(export (this |the |my )?(conversation|chat)|download (this |the |my )?conversation|export as (pdf|markdown|json))\b/i,
    reason: 'export request',
  },
  {
    toolId: 'role',
    pattern:
      /\b(set (my )?role|switch (my |to )?role|change (my )?role|role preset|student role|business role)\b/i,
    reason: 'role preset request',
  },
  {
    toolId: 'admin',
    pattern:
      /\b(admin (audit|users|retention|panel)|audit summary|user lookup|retention status|audit log)\b/i,
    reason: 'admin request',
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
    toolId: 'data-lab',
    pattern:
      /\b(analy[sz]e|upload|load)\b[^.!?]{0,30}\b(csv|dataset|spreadsheet|data)\b|\bdata analysis\b|\b(csv|dataset)\b[^.!?]{0,30}\b(stats|summary|summari[sz]e)\b/i,
    reason: 'data analysis request',
  },
  {
    toolId: 'canvas',
    pattern:
      /\b(open (a )?canvas|canvas draft|long[- ]form draft|draft (a )?(blog|essay|article|chapter))\b/i,
    reason: 'canvas draft request',
  },
  {
    toolId: 'voice',
    pattern: /\b(live voice|voice mode|voice session|start (a )?voice|screen shar(e|ing))\b/i,
    reason: 'live voice request',
  },
  {
    toolId: 'workflow',
    pattern: /\b(workflow|automation|automate (a |my )?(pipeline|task|process))\b/i,
    reason: 'workflow request',
  },
];

export function routeChatFirstIntent(
  text: string,
  options: { hasImages?: boolean; hasDocuments?: boolean } = {},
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
  if (options.hasDocuments) {
    const meta = getChatFirstToolMeta('document-ai');
    return {
      intent: 'document-ai',
      toolId: 'document-ai',
      toolNames: getChatFirstToolNamesForId('document-ai'),
      route: meta?.route ?? null,
      confidence: 0.7,
      reason: 'document attached',
    };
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
  hasDocuments?: boolean;
  role?: ChatFirstRoleId | null;
  requestedToolIds?: readonly string[] | null;
  requestedToolNames?: readonly string[] | null;
}): { toolNames: string[]; intent: ChatFirstIntent } {
  const intent = routeChatFirstIntent(input.text ?? '', {
    hasImages: input.hasImages,
    hasDocuments: input.hasDocuments,
  });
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
  if (isChatFirstRoleId(input.role)) {
    const preset = getChatFirstRolePreset(input.role);
    for (const id of preset?.toolIds ?? []) {
      for (const name of getChatFirstToolNamesForId(id)) {
        if (isChatFirstToolName(name)) {
          names.add(name);
        }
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
  'business_actions',
  'payments_actions',
  'messaging_actions',
  'experts_actions',
  'share_actions',
  'india_connectors_actions',
  'admin_actions',
  'document_ai_actions',
  'student_actions',
  'research_actions',
  'projects_actions',
  'knowledge_actions',
  'prompts_actions',
  'bookmarks_actions',
  'memories_actions',
  'schedules_actions',
  'files_actions',
  'notifications_actions',
  'developer_actions',
  'offline_actions',
];

const ACTION_TOOL_NAME_SET = new Set<string>(Object.values(CHAT_FIRST_ACTION_TOOL_NAMES));
const ACTION_DESTRUCTIVE_FRAGMENTS = [
  'delete',
  'remove',
  'revoke',
  'disconnect',
  'reset',
  'clear',
] as const;
const ACTION_PAYMENT_ACTIONS = new Set([
  'upi_create',
  'upi_verify',
  'invoice_payment',
  'expert_book',
]);
const ADMIN_SAFE_ACTIONS = new Set(['audit_summary', 'users_lookup', 'retention_status']);

function isActionToolName(toolName: string): boolean {
  return ACTION_TOOL_NAME_SET.has(toolName) || toolName.endsWith('_actions');
}

function actionApprovalAssessment(
  category: 'destructive' | 'payment' | 'send' | 'share' | 'publish',
): ActionApprovalAssessment {
  switch (category) {
    case 'payment':
      return {
        category: 'payment',
        requiresApproval: true,
        allowedDecisions: ['approve', 'reject'],
        labelKey: 'com_ui_approval_category_payment',
        fallbackLabel: 'Payment or money movement',
        reason: 'Payments and money movement need explicit approval.',
      };
    case 'destructive':
      return {
        category: 'destructive',
        requiresApproval: true,
        allowedDecisions: ['approve', 'reject'],
        labelKey: 'com_ui_approval_category_destructive',
        fallbackLabel: 'Destructive action',
        reason: 'This action can delete or overwrite data and needs explicit approval.',
      };
    case 'publish':
      return {
        category: 'publish',
        requiresApproval: true,
        allowedDecisions: ['approve', 'reject', 'edit'],
        labelKey: 'com_ui_approval_category_publish',
        fallbackLabel: 'Publish action',
        reason: 'Publishing makes this content visible to others and needs approval.',
      };
    case 'share':
      return {
        category: 'share',
        requiresApproval: true,
        allowedDecisions: ['approve', 'reject', 'edit'],
        labelKey: 'com_ui_approval_category_share',
        fallbackLabel: 'Share or invite',
        reason: 'Sharing or inviting people needs your approval.',
      };
    case 'send':
      return {
        category: 'send',
        requiresApproval: true,
        allowedDecisions: ['approve', 'reject', 'edit'],
        labelKey: 'com_ui_approval_category_send',
        fallbackLabel: 'Send or write action',
        reason: 'Sending or writing to a connected service needs approval.',
      };
  }
}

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
  if (isActionToolName(toolName)) {
    const argsRecord =
      input.args != null && typeof input.args === 'object'
        ? (input.args as Record<string, unknown>)
        : null;
    const action =
      typeof argsRecord?.action === 'string' ? argsRecord.action.trim().toLowerCase() : '';
    if (!action) {
      return null;
    }
    if (toolName === 'admin_actions' && !ADMIN_SAFE_ACTIONS.has(action)) {
      return actionApprovalAssessment('destructive');
    }
    if (ACTION_DESTRUCTIVE_FRAGMENTS.some((fragment) => action.includes(fragment))) {
      return actionApprovalAssessment('destructive');
    }
    if (
      ACTION_PAYMENT_ACTIONS.has(action) ||
      (toolName === 'experts_actions' && action === 'book')
    ) {
      return actionApprovalAssessment('payment');
    }
    if (
      (toolName === 'messaging_actions' && action === 'send') ||
      (toolName === 'business_actions' && action === 'udhaar_reminder')
    ) {
      return actionApprovalAssessment('send');
    }
    if (toolName === 'share_actions' && (action === 'create' || action === 'update')) {
      return actionApprovalAssessment('share');
    }
    if (action.includes('publish')) {
      return actionApprovalAssessment('publish');
    }
    return null;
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
