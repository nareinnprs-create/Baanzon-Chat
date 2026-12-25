import { CHAT_FIRST_TOOL_NAMES } from 'librechat-data-provider';
import type { JsonSchemaType, LCTool } from '@librechat/agents';
import { getBrowserAgentToolDefinitions } from '~/browserAgent/toolProvider';
import { getConnectorToolDefinitions } from '~/connectors/providers';
import { ACTION_TOOL_DEFINITIONS } from './actionDefinitions';

const objectSchema = (properties: Record<string, unknown>, required?: string[]): JsonSchemaType =>
  ({
    type: 'object',
    properties,
    ...(required && required.length > 0 ? { required } : {}),
  }) as JsonSchemaType;

const FEATURE_TOOL_DEFINITIONS: LCTool[] = [
  {
    name: CHAT_FIRST_TOOL_NAMES.studyCreateSet,
    description:
      'Create a Study Mode set with a study plan, quiz and flashcards from a topic or source text. Use when the user asks for a study plan, quiz, flashcards or exam revision.',
    parameters: objectSchema(
      {
        topic: { type: 'string', description: 'Topic to study.' },
        title: { type: 'string', description: 'Optional study set title.' },
        sourceText: { type: 'string', description: 'Notes, pasted text or source material.' },
        includeQuiz: { type: 'boolean', description: 'Generate a quiz (default true).' },
        includeFlashcards: { type: 'boolean', description: 'Generate flashcards (default true).' },
      },
      ['topic'],
    ),
  },
  {
    name: CHAT_FIRST_TOOL_NAMES.studyListSets,
    description: "List the user's Study Mode sets with mastery and progress.",
    parameters: objectSchema({
      limit: { type: 'integer', description: 'Maximum number of sets to return (1-50).' },
    }),
  },
  {
    name: CHAT_FIRST_TOOL_NAMES.taskCreate,
    description:
      'Create a task or reminder for the user. Use when the user asks to remember, schedule or be reminded about something.',
    parameters: objectSchema(
      {
        title: { type: 'string', description: 'Task title.' },
        notes: { type: 'string', description: 'Optional notes.' },
        dueAt: { type: 'string', description: 'Optional ISO date/time when the task is due.' },
        remindAt: { type: 'string', description: 'Optional ISO date/time for the reminder.' },
        priority: { type: 'string', enum: ['low', 'medium', 'high'] },
        recurrence: {
          type: 'object',
          properties: {
            frequency: { type: 'string', enum: ['none', 'daily', 'weekly', 'monthly', 'custom'] },
            interval: { type: 'integer' },
            daysOfWeek: { type: 'array', items: { type: 'integer' } },
            dayOfMonth: { type: 'integer' },
          },
        },
        timezone: { type: 'string', description: 'IANA timezone (default UTC).' },
      },
      ['title'],
    ),
  },
  {
    name: CHAT_FIRST_TOOL_NAMES.taskList,
    description: "List the user's open or completed tasks and reminders.",
    parameters: objectSchema({
      status: { type: 'string', enum: ['open', 'completed'] },
      limit: { type: 'integer' },
    }),
  },
  {
    name: CHAT_FIRST_TOOL_NAMES.taskComplete,
    description: 'Mark a task as completed or reopen it.',
    parameters: objectSchema(
      {
        taskId: { type: 'string', description: 'Task id.' },
        completed: { type: 'boolean', description: 'True to complete, false to reopen.' },
      },
      ['taskId'],
    ),
  },
  {
    name: CHAT_FIRST_TOOL_NAMES.officeCreateDocument,
    description:
      'Create a Docs, Slides or Sheets document from a prompt. Use for presentations, documents, reports, invoices and spreadsheets.',
    parameters: objectSchema(
      {
        kind: { type: 'string', enum: ['doc', 'slides', 'sheet'] },
        title: { type: 'string', description: 'Document title.' },
        prompt: { type: 'string', description: 'What the document should contain.' },
      },
      ['kind', 'prompt'],
    ),
  },
  {
    name: CHAT_FIRST_TOOL_NAMES.officeListDocuments,
    description: "List the user's Office documents.",
    parameters: objectSchema({
      kind: { type: 'string', enum: ['doc', 'slides', 'sheet'] },
      limit: { type: 'integer' },
    }),
  },
  {
    name: CHAT_FIRST_TOOL_NAMES.audioOverviewCreate,
    description: 'Create a two-voice Audio Overview (podcast) from a prompt, pasted text or topic.',
    parameters: objectSchema(
      {
        prompt: { type: 'string', description: 'Source text or topic for the audio overview.' },
        title: { type: 'string', description: 'Optional title.' },
        style: { type: 'string', enum: ['conversational', 'educational', 'news', 'debate'] },
        length: { type: 'string', enum: ['short', 'medium', 'long'] },
        language: { type: 'string', description: 'Language code such as en or hi.' },
      },
      ['prompt'],
    ),
  },
  {
    name: CHAT_FIRST_TOOL_NAMES.audioOverviewList,
    description: "List the user's Audio Overviews.",
    parameters: objectSchema({ limit: { type: 'integer' } }),
  },
  {
    name: CHAT_FIRST_TOOL_NAMES.imageEdit,
    description:
      'Edit an image (inpaint, remove object, replace background, outpaint, upscale or variation) from a prompt and optional generated image file id.',
    parameters: objectSchema(
      {
        prompt: { type: 'string', description: 'What to change in the image.' },
        operation: {
          type: 'string',
          enum: [
            'inpaint',
            'remove_object',
            'outpaint',
            'replace_background',
            'upscale',
            'variation',
          ],
        },
        sourceFileId: { type: 'string', description: 'Existing generated image file id.' },
        size: { type: 'string', enum: ['1024x1024', '1536x1024', '1024x1536'] },
        quality: { type: 'string', enum: ['low', 'medium', 'high'] },
      },
      ['prompt'],
    ),
  },
  {
    name: CHAT_FIRST_TOOL_NAMES.collabListRooms,
    description: 'List collaboration rooms the user can access.',
    parameters: objectSchema({ limit: { type: 'integer' } }),
  },
  {
    name: CHAT_FIRST_TOOL_NAMES.collabCreateRoom,
    description: 'Create a shared collaboration room for a team draft or review.',
    parameters: objectSchema(
      {
        name: { type: 'string', description: 'Room name.' },
        description: { type: 'string', description: 'Optional room description.' },
        conversationId: { type: 'string', description: 'Optional conversation to link.' },
      },
      ['name'],
    ),
  },
  {
    name: CHAT_FIRST_TOOL_NAMES.collabAddComment,
    description: 'Add a comment to a collaboration room.',
    parameters: objectSchema(
      {
        roomId: { type: 'string', description: 'Collaboration room id.' },
        body: { type: 'string', description: 'Comment text.' },
      },
      ['roomId', 'body'],
    ),
  },
  {
    name: CHAT_FIRST_TOOL_NAMES.dataLabAnalyze,
    description:
      'Analyze CSV or delimited text data and return column statistics, row count and a preview.',
    parameters: objectSchema(
      {
        text: { type: 'string', description: 'CSV or delimited text to analyze.' },
        delimiter: { type: 'string', description: 'Optional delimiter (comma, tab or semicolon).' },
      },
      ['text'],
    ),
  },
  {
    name: CHAT_FIRST_TOOL_NAMES.deepResearchCreate,
    description:
      'Create a cited deep-research plan with sections for a topic. Use for literature reviews and research tasks.',
    parameters: objectSchema(
      {
        topic: { type: 'string', description: 'Research question or topic.' },
        templateId: {
          type: 'string',
          enum: ['market', 'competitor', 'academic', 'policy'],
          description: 'Optional report template.',
        },
      },
      ['topic'],
    ),
  },
  {
    name: CHAT_FIRST_TOOL_NAMES.canvasCreateDraft,
    description: 'Create a long-form Canvas draft from a prompt or title.',
    parameters: objectSchema(
      {
        prompt: { type: 'string', description: 'What the draft should contain.' },
        title: { type: 'string', description: 'Optional draft title.' },
      },
      ['prompt'],
    ),
  },
  {
    name: CHAT_FIRST_TOOL_NAMES.voiceOpenGuide,
    description:
      'Return a short guide and entry link for starting a live Voice session (camera or screen share).',
    parameters: objectSchema({
      topic: { type: 'string', description: 'Optional topic to talk about.' },
    }),
  },
  {
    name: CHAT_FIRST_TOOL_NAMES.workflowList,
    description: 'List available multi-step workflows.',
    parameters: objectSchema({
      limit: { type: 'integer', description: 'Maximum number of workflows (1-50).' },
    }),
  },
  {
    name: CHAT_FIRST_TOOL_NAMES.workflowCreate,
    description: 'Create a new workflow with a name and optional definition.',
    parameters: objectSchema(
      {
        name: { type: 'string', description: 'Workflow name.' },
        description: { type: 'string', description: 'Optional workflow description.' },
        definition: { type: 'object', description: 'Optional workflow step definition.' },
      },
      ['name'],
    ),
  },
  {
    name: CHAT_FIRST_TOOL_NAMES.developerListApiKeys,
    description: "List the user's developer API keys without revealing secrets.",
    parameters: objectSchema({
      limit: { type: 'integer', description: 'Maximum number of keys (1-50).' },
    }),
  },
  {
    name: CHAT_FIRST_TOOL_NAMES.developerGetUsage,
    description: "Show the user's all-time message and token usage summary.",
    parameters: objectSchema({}),
  },
  ...ACTION_TOOL_DEFINITIONS,
];

let cachedDefinitions: LCTool[] | null = null;

/** All built-in Chat-First tool definitions (feature, connector and browser). */
export function getChatFirstToolDefinitions(): LCTool[] {
  if (cachedDefinitions != null) {
    return cachedDefinitions;
  }
  const connectors: LCTool[] = getConnectorToolDefinitions().map((definition) => ({
    name: definition.name,
    description: definition.description,
    parameters: definition.parameters as unknown as JsonSchemaType,
  }));
  const browsers = getBrowserAgentToolDefinitions();
  cachedDefinitions = [...FEATURE_TOOL_DEFINITIONS, ...connectors, ...browsers];
  return cachedDefinitions;
}

export function getChatFirstToolDefinition(toolName: string): LCTool | undefined {
  return getChatFirstToolDefinitions().find((definition) => definition.name === toolName);
}
