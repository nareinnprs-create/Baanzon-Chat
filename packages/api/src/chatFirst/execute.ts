import {
  BROWSER_AGENT_TOOL_NAMES,
  CHAT_FIRST_TOOL_NAMES,
  CONNECTOR_TOOL_NAMES,
  assessActionApproval,
  isChatFirstRoleId,
  parseChatFirstSlashCommand,
  resolveChatFirstToolId,
} from 'librechat-data-provider';
import type {
  ActionApprovalAssessment,
  ChatFirstRoleId,
  ChatFirstToolId,
} from 'librechat-data-provider';
import { planActionExecution } from './actionPlan';

const MAX_PROMPT_CHARS = 50_000;

export interface ChatFirstExecuteRequest {
  toolId?: unknown;
  command?: unknown;
  prompt?: unknown;
  args?: unknown;
  conversationId?: unknown;
  role?: unknown;
}

export interface ChatFirstExecutionPlan {
  ok: true;
  toolId: ChatFirstToolId;
  toolName: string;
  input: Record<string, unknown>;
  prompt: string;
  command?: string;
  role?: ChatFirstRoleId;
  approval: ActionApprovalAssessment | null;
}

export interface ChatFirstPlanError {
  ok: false;
  status: number;
  code: string;
  error: string;
  toolId?: ChatFirstToolId;
}

export type ChatFirstPlanResult = ChatFirstExecutionPlan | ChatFirstPlanError;

const CONNECTOR_TOOL_SET = new Set<string>(CONNECTOR_TOOL_NAMES);
const BROWSER_TOOL_SET = new Set<string>(BROWSER_AGENT_TOOL_NAMES);

const str = (value: unknown, fallback = ''): string =>
  typeof value === 'string' ? value.trim() : fallback;

const asRecord = (value: unknown): Record<string, unknown> =>
  value != null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

const pick = (input: Record<string, unknown>, keys: string[]): Record<string, unknown> => {
  const out: Record<string, unknown> = {};
  for (const key of keys) {
    if (input[key] !== undefined) {
      out[key] = input[key];
    }
  }
  return out;
};

function fail(
  status: number,
  code: string,
  error: string,
  toolId?: ChatFirstToolId,
): ChatFirstPlanError {
  return { ok: false, status, code, error, ...(toolId ? { toolId } : {}) };
}

function inferOfficeKind(
  command: string | undefined,
  prompt: string,
  explicit: string,
): 'doc' | 'slides' | 'sheet' {
  if (explicit === 'doc' || explicit === 'slides' || explicit === 'sheet') {
    return explicit;
  }
  const haystack = `${command ?? ''} ${prompt}`.toLowerCase();
  if (/\b(slides?|presentation|deck|powerpoint|ppt)\b/.test(haystack)) {
    return 'slides';
  }
  if (/\b(sheets?|spreadsheet|excel|xlsx|csv|invoices?|quotation|bill)\b/.test(haystack)) {
    return 'sheet';
  }
  return 'doc';
}

function planConnector(
  command: string | undefined,
  prompt: string,
  args: Record<string, unknown>,
): ChatFirstPlanResult {
  const explicitName = str(args.toolName);
  if (explicitName) {
    if (!CONNECTOR_TOOL_SET.has(explicitName)) {
      return fail(400, 'INVALID_TOOL', 'That connector tool is not on the allowlist.');
    }
    const input = asRecord(args.input ?? args.args);
    if (Object.keys(input).length === 0 && prompt) {
      input.query = prompt;
    }
    return finish('connectors', explicitName, input, prompt, command);
  }
  const haystack = `${command ?? ''} ${prompt}`.toLowerCase();
  const limit = args.limit;
  if (/\b(gmail|email|inbox|mail)\b/.test(haystack)) {
    return finish(
      'connectors',
      'connector_gmail_list_mail',
      { ...(prompt ? { query: prompt } : {}), ...(limit ? { limit } : {}) },
      prompt,
      command,
    );
  }
  if (/\b(google drive|drive|gdrive)\b/.test(haystack)) {
    return finish(
      'connectors',
      'connector_google_drive_search_files',
      { query: prompt || ' ', ...(limit ? { limit } : {}) },
      prompt,
      command,
    );
  }
  if (/\b(calendar|events?|meetings?)\b/.test(haystack)) {
    return finish(
      'connectors',
      'connector_google_calendar_list_events',
      { ...(prompt ? { query: prompt } : {}), ...(limit ? { limit } : {}) },
      prompt,
      command,
    );
  }
  if (/\bslack\b/.test(haystack)) {
    return finish(
      'connectors',
      'connector_slack_list_channels',
      limit ? { limit } : {},
      prompt,
      command,
    );
  }
  if (/\bnotion\b/.test(haystack)) {
    return finish(
      'connectors',
      'connector_notion_search_pages',
      { ...(prompt ? { query: prompt } : {}), ...(limit ? { limit } : {}) },
      prompt,
      command,
    );
  }
  if (/\b(github|repo|repos)\b/.test(haystack)) {
    return finish(
      'connectors',
      'connector_github_list_repos',
      limit ? { limit } : {},
      prompt,
      command,
    );
  }
  if (/\bdropbox\b/.test(haystack)) {
    if (!prompt) {
      return finish(
        'connectors',
        'connector_dropbox_list_files',
        limit ? { limit } : {},
        prompt,
        command,
      );
    }
    return finish(
      'connectors',
      'connector_dropbox_search_files',
      { query: prompt, ...(limit ? { limit } : {}) },
      prompt,
      command,
    );
  }
  if (/\blinear\b/.test(haystack)) {
    return finish(
      'connectors',
      prompt ? 'connector_linear_search_issues' : 'connector_linear_list_issues',
      { ...(prompt ? { query: prompt } : {}), ...(limit ? { limit } : {}) },
      prompt,
      command,
    );
  }
  return fail(
    400,
    'VALIDATION',
    'Choose a connector provider: Gmail, Drive, Calendar, Slack, Notion, GitHub, Dropbox or Linear.',
    'connectors',
  );
}

function planBrowser(
  command: string | undefined,
  prompt: string,
  args: Record<string, unknown>,
): ChatFirstPlanResult {
  const explicitName = str(args.toolName);
  if (explicitName) {
    if (!BROWSER_TOOL_SET.has(explicitName)) {
      return fail(400, 'INVALID_TOOL', 'That browser tool is not on the allowlist.');
    }
    const input = asRecord(args.input ?? args.args);
    if (args.url && input.url === undefined) {
      input.url = args.url;
    }
    return finish('browser-agent', explicitName, input, prompt, command);
  }
  const urlMatch = /https?:\/\/[^\s<>"']+/i.exec(prompt);
  const url = str(args.url) || (urlMatch ? urlMatch[0] : '');
  if (!url) {
    return fail(
      400,
      'VALIDATION',
      'Include an http(s) URL to open with the Browser Agent.',
      'browser-agent',
    );
  }
  return finish(
    'browser-agent',
    BROWSER_AGENT_TOOL_NAMES[0],
    { url, goal: str(args.goal) || prompt || `Open ${url}` },
    prompt,
    command,
  );
}

function finish(
  toolId: ChatFirstToolId,
  toolName: string,
  input: Record<string, unknown>,
  prompt: string,
  command?: string,
): ChatFirstExecutionPlan {
  const approval = assessActionApproval({ toolName, args: input, text: prompt });
  return {
    ok: true,
    toolId,
    toolName,
    input,
    prompt,
    ...(command ? { command } : {}),
    approval,
  };
}

/**
 * Deterministically turn a slash command or tool id plus prompt/args into one
 * allowlisted chat-first tool call. No model is involved.
 */
export function planChatFirstExecution(body: ChatFirstExecuteRequest): ChatFirstPlanResult {
  if (body == null || typeof body !== 'object') {
    return fail(400, 'INVALID_BODY', 'A JSON request body is required.');
  }
  if (body.args != null && (typeof body.args !== 'object' || Array.isArray(body.args))) {
    return fail(400, 'INVALID_ARGS', 'args must be a JSON object.');
  }
  const args = asRecord(body.args);
  let prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
  if (prompt.length > MAX_PROMPT_CHARS) {
    return fail(400, 'PROMPT_TOO_LONG', 'The prompt is too long.');
  }
  let role: ChatFirstRoleId | undefined;
  if (body.role != null && body.role !== '') {
    if (!isChatFirstRoleId(body.role)) {
      return fail(400, 'INVALID_ROLE', 'Unknown role.');
    }
    role = body.role;
  }

  let toolId: ChatFirstToolId | null = null;
  let command = str(body.command).replace(/^\/+/, '').toLowerCase() || undefined;

  if (body.toolId != null && body.toolId !== '') {
    toolId = resolveChatFirstToolId(body.toolId);
    if (!toolId) {
      return fail(400, 'INVALID_TOOL', 'Unknown chat-first tool.');
    }
  }
  if (command) {
    const commandToolId = resolveChatFirstToolId(command);
    if (!commandToolId) {
      return fail(400, 'INVALID_COMMAND', `Unknown chat-first command: /${command}`);
    }
    toolId = toolId ?? commandToolId;
    if (toolId !== commandToolId) {
      return fail(400, 'INVALID_COMMAND', `Command /${command} does not match ${toolId}.`);
    }
  }
  if (prompt.startsWith('/')) {
    const slash = parseChatFirstSlashCommand(prompt);
    if (!slash) {
      if (!toolId) {
        return fail(400, 'INVALID_COMMAND', 'Unknown chat-first command.');
      }
    } else if (!toolId) {
      toolId = slash.toolId;
      command = command ?? slash.command;
      prompt = slash.prompt;
    } else if (slash.toolId === toolId) {
      command = command ?? slash.command;
      prompt = slash.prompt;
    }
  }
  if (!toolId) {
    return fail(400, 'TOOL_REQUIRED', 'Provide a toolId or a chat-first slash command.');
  }

  const action = str(args.action).toLowerCase();
  const conversationId = str(body.conversationId) || undefined;
  const actionPlan = planActionExecution(toolId, { command, prompt, args, conversationId });
  if (actionPlan != null) {
    if (!actionPlan.ok) {
      return fail(actionPlan.status, actionPlan.code, actionPlan.error, toolId);
    }
    const result = finish(toolId, actionPlan.toolName, actionPlan.input, prompt, command);
    if (role) {
      result.role = role;
    }
    return result;
  }
  let result: ChatFirstPlanResult;

  switch (toolId) {
    case 'study': {
      if (action === 'list' || !prompt) {
        result = finish(
          'study',
          CHAT_FIRST_TOOL_NAMES.studyListSets,
          pick(args, ['limit']),
          prompt,
          command,
        );
        break;
      }
      result = finish(
        'study',
        CHAT_FIRST_TOOL_NAMES.studyCreateSet,
        {
          topic: str(args.topic) || prompt,
          ...pick(args, ['title', 'sourceText', 'includeQuiz', 'includeFlashcards']),
        },
        prompt,
        command,
      );
      break;
    }
    case 'tasks': {
      if (action === 'complete') {
        const taskId = str(args.taskId);
        if (!taskId) {
          return fail(400, 'VALIDATION', 'taskId is required to complete a task.', 'tasks');
        }
        result = finish(
          'tasks',
          CHAT_FIRST_TOOL_NAMES.taskComplete,
          { taskId, completed: args.completed !== false },
          prompt,
          command,
        );
        break;
      }
      if (action === 'list' || (!prompt && !str(args.title))) {
        result = finish(
          'tasks',
          CHAT_FIRST_TOOL_NAMES.taskList,
          pick(args, ['status', 'limit']),
          prompt,
          command,
        );
        break;
      }
      result = finish(
        'tasks',
        CHAT_FIRST_TOOL_NAMES.taskCreate,
        {
          title: str(args.title) || prompt,
          ...pick(args, ['notes', 'dueAt', 'remindAt', 'priority', 'recurrence', 'timezone']),
        },
        prompt,
        command,
      );
      break;
    }
    case 'office': {
      if (action === 'list' || !prompt) {
        result = finish(
          'office',
          CHAT_FIRST_TOOL_NAMES.officeListDocuments,
          pick(args, ['kind', 'limit']),
          prompt,
          command,
        );
        break;
      }
      result = finish(
        'office',
        CHAT_FIRST_TOOL_NAMES.officeCreateDocument,
        {
          kind: inferOfficeKind(command, prompt, str(args.kind)),
          prompt: str(args.prompt) || prompt,
          ...pick(args, ['title']),
        },
        prompt,
        command,
      );
      break;
    }
    case 'audio-overviews': {
      if (action === 'list' || !prompt) {
        result = finish(
          'audio-overviews',
          CHAT_FIRST_TOOL_NAMES.audioOverviewList,
          pick(args, ['limit']),
          prompt,
          command,
        );
        break;
      }
      result = finish(
        'audio-overviews',
        CHAT_FIRST_TOOL_NAMES.audioOverviewCreate,
        {
          prompt: str(args.prompt) || prompt,
          ...pick(args, ['title', 'style', 'length', 'language']),
        },
        prompt,
        command,
      );
      break;
    }
    case 'image-editor': {
      const editPrompt = str(args.prompt) || prompt;
      if (!editPrompt) {
        return fail(
          400,
          'VALIDATION',
          'Describe the image edit you want, for example /image remove the background.',
          'image-editor',
        );
      }
      result = finish(
        'image-editor',
        CHAT_FIRST_TOOL_NAMES.imageEdit,
        {
          prompt: editPrompt,
          ...pick(args, ['operation', 'sourceFileId', 'size', 'quality']),
        },
        prompt,
        command,
      );
      break;
    }
    case 'collaboration': {
      const roomId = str(args.roomId);
      const bodyText = str(args.body);
      if (action === 'comment' || (roomId && bodyText)) {
        if (!roomId || !bodyText) {
          return fail(
            400,
            'VALIDATION',
            'roomId and body are required to add a comment.',
            'collaboration',
          );
        }
        result = finish(
          'collaboration',
          CHAT_FIRST_TOOL_NAMES.collabAddComment,
          { roomId, body: bodyText },
          prompt,
          command,
        );
        break;
      }
      if (action === 'list' || !prompt) {
        result = finish(
          'collaboration',
          CHAT_FIRST_TOOL_NAMES.collabListRooms,
          pick(args, ['limit']),
          prompt,
          command,
        );
        break;
      }
      result = finish(
        'collaboration',
        CHAT_FIRST_TOOL_NAMES.collabCreateRoom,
        {
          name: str(args.name) || prompt,
          ...pick(args, ['description', 'conversationId']),
        },
        prompt,
        command,
      );
      break;
    }
    case 'connectors':
      result = planConnector(command, prompt, args);
      break;
    case 'browser-agent':
      result = planBrowser(command, prompt, args);
      break;
    case 'data-lab': {
      const text = str(args.text) || str(args.csv) || prompt;
      if (!text) {
        return fail(
          400,
          'VALIDATION',
          'Paste CSV or text data to analyze, for example /data a,b\\n1,2.',
          'data-lab',
        );
      }
      result = finish(
        'data-lab',
        CHAT_FIRST_TOOL_NAMES.dataLabAnalyze,
        { text, ...pick(args, ['delimiter']) },
        prompt,
        command,
      );
      break;
    }
    case 'deep-research': {
      const topic = str(args.topic) || prompt;
      if (!topic) {
        return fail(400, 'VALIDATION', 'A research topic is required.', 'deep-research');
      }
      result = finish(
        'deep-research',
        CHAT_FIRST_TOOL_NAMES.deepResearchCreate,
        { topic, ...pick(args, ['templateId']) },
        prompt,
        command,
      );
      break;
    }
    case 'canvas': {
      const draftPrompt = str(args.prompt) || prompt;
      if (!draftPrompt) {
        return fail(400, 'VALIDATION', 'Describe what the canvas draft should contain.', 'canvas');
      }
      result = finish(
        'canvas',
        CHAT_FIRST_TOOL_NAMES.canvasCreateDraft,
        { prompt: draftPrompt, ...pick(args, ['title']) },
        prompt,
        command,
      );
      break;
    }
    case 'voice': {
      result = finish(
        'voice',
        CHAT_FIRST_TOOL_NAMES.voiceOpenGuide,
        pick(args, ['topic']) ?? {},
        prompt,
        command,
      );
      if (prompt && result.ok) {
        result.input.topic = str(args.topic) || prompt;
      }
      break;
    }
    case 'workflow': {
      const wantsCreate =
        action === 'create' ||
        (Boolean(prompt) && !/^(list|show|my|all)\b/i.test(prompt) && action !== 'list');
      if (!wantsCreate) {
        result = finish(
          'workflow',
          CHAT_FIRST_TOOL_NAMES.workflowList,
          pick(args, ['limit']),
          prompt,
          command,
        );
        break;
      }
      result = finish(
        'workflow',
        CHAT_FIRST_TOOL_NAMES.workflowCreate,
        {
          name: str(args.name) || prompt.slice(0, 80),
          ...pick(args, ['description', 'definition']),
        },
        prompt,
        command,
      );
      break;
    }
    case 'developer': {
      const wantsUsage =
        action === 'usage' || /\b(usage|messages?|tokens?|spend|consumption)\b/i.test(prompt);
      result = finish(
        'developer',
        wantsUsage
          ? CHAT_FIRST_TOOL_NAMES.developerGetUsage
          : CHAT_FIRST_TOOL_NAMES.developerListApiKeys,
        wantsUsage ? {} : pick(args, ['limit']),
        prompt,
        command,
      );
      break;
    }
    default:
      return fail(400, 'INVALID_TOOL', 'Unknown chat-first tool.');
  }

  if (result.ok && role) {
    result.role = role;
  }
  return result;
}
