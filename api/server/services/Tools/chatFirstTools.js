const { z } = require('zod');
const { tool } = require('@librechat/agents/langchain/tools');
const { logger } = require('@librechat/data-schemas');
const {
  CHAT_FIRST_TOOL_NAMES,
  getChatFirstToolIdForToolName,
  getChatFirstToolMeta,
  isChatFirstToolName,
} = require('librechat-data-provider');
const {
  createConnectorService,
  createConnectorToolProvider,
  createBrowserAgentService,
  createDiskBrowserArtifactStore,
  createPlaywrightBrowserEngine,
  resolveBrowserAgentSettings,
  createBrowserAgentTools,
  generateStudyPlan,
  generateStudyQuiz,
  generateStudyFlashcards,
  createOfficeAssist,
  createDeepResearchLlm,
  createAudioOverviewLlm,
  generateAudioOverviewScript,
  synthesizeAudioOverview,
  prepareImageEditRequest,
  editImage,
  createImageEditProviderFromEnv,
  createGeneratedImageLoader,
  ImageEditError,
} = require('@librechat/api');
const {
  persistGeneratedImage,
  IMAGES_ROOT,
} = require('~/server/services/Images/persistGeneratedImage');
const { synthesize: synthesizeSpeech } = require('~/server/services/Voice/ttsLadder');
const db = require('~/models');

const toolIdFor = (toolName) => getChatFirstToolIdForToolName(toolName) ?? 'chat';

function ok(toolName, title, summary, extra = {}) {
  const toolId = toolIdFor(toolName);
  const meta = getChatFirstToolMeta(toolId);
  return JSON.stringify({
    ok: true,
    toolId,
    title,
    summary,
    ...(meta?.route ? { url: meta.route } : {}),
    ...extra,
  });
}

function fail(toolName, message, code = 'TOOL_ERROR') {
  return JSON.stringify({
    ok: false,
    toolId: toolIdFor(toolName),
    error: message,
    code,
  });
}

function userIdOf(req, fallback) {
  return String(req?.user?._id?.toString?.() ?? req?.user?.id ?? fallback ?? '');
}

function parseDate(value) {
  if (value == null || value === '') {
    return undefined;
  }
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

function makeLlm(env) {
  const baseUrl = env.OPRAIZ_BASEURL;
  const apiKey = env.OPRAIZ_API_KEY;
  if (!baseUrl || !apiKey) {
    return undefined;
  }
  return createDeepResearchLlm({
    baseUrl,
    apiKey,
    model: env.STUDY_MODEL || 'baanzon-intelligence',
    maxTokens: 2500,
    timeoutMs: 25000,
  });
}

const studyLlm = makeLlm(process.env);
const officeLlm = makeLlm(process.env);
const audioLlm =
  process.env.OPRAIZ_BASEURL && process.env.OPRAIZ_API_KEY
    ? createAudioOverviewLlm({
        baseUrl: process.env.OPRAIZ_BASEURL,
        apiKey: process.env.OPRAIZ_API_KEY,
        model: process.env.AUDIO_OVERVIEWS_MODEL || 'baanzon-intelligence',
      })
    : undefined;

const connectorService = createConnectorService({ store: db, env: process.env });
const connectorProvider = createConnectorToolProvider({ service: connectorService });

const browserSettings = resolveBrowserAgentSettings(undefined, process.env);
const browserService = createBrowserAgentService({
  store: {
    createBrowserRun: db.createBrowserRun,
    getBrowserRun: db.getBrowserRun,
    listBrowserRuns: db.listBrowserRuns,
    markBrowserRunRunning: db.markBrowserRunRunning,
    approveBrowserRun: db.approveBrowserRun,
    rejectBrowserRun: db.rejectBrowserRun,
    cancelBrowserRun: db.cancelBrowserRun,
    updateBrowserRunStep: db.updateBrowserRunStep,
    completeBrowserRun: db.completeBrowserRun,
  },
  engine: createPlaywrightBrowserEngine(),
  artifacts: createDiskBrowserArtifactStore(browserSettings.screenshotDir),
});

function studyTools(userId) {
  return [
    tool(
      async ({ topic, title, sourceText, includeQuiz = true, includeFlashcards = true }) => {
        try {
          const cleanTopic = String(topic ?? '').trim();
          if (!cleanTopic) {
            return fail(CHAT_FIRST_TOOL_NAMES.studyCreateSet, 'A topic is required.', 'VALIDATION');
          }
          const plan = await generateStudyPlan({ topic: cleanTopic, sourceText, llm: studyLlm });
          const quizzes = includeQuiz
            ? [
                await generateStudyQuiz({
                  topic: cleanTopic,
                  sourceText,
                  plan,
                  count: 6,
                  llm: studyLlm,
                }),
              ]
            : [];
          const flashcards = includeFlashcards
            ? await generateStudyFlashcards({
                topic: cleanTopic,
                sourceText,
                plan,
                count: 8,
                llm: studyLlm,
              })
            : [];
          const created = await db.createStudySet({
            userId,
            title: title || plan.title,
            topic: cleanTopic,
            sourceType: sourceText ? 'notes' : 'topic',
            sourceText,
            plan,
            quizzes,
            flashcards,
          });
          const setId = String(created?.id ?? created?._id ?? '');
          return ok(
            CHAT_FIRST_TOOL_NAMES.studyCreateSet,
            created?.title ?? plan.title,
            `Created a study set with ${plan.steps?.length ?? 0} plan steps, ${quizzes.length} quiz and ${flashcards.length} flashcards.`,
            {
              data: {
                setId,
                steps: plan.steps?.length ?? 0,
                quizCount: quizzes.length,
                flashcardCount: flashcards.length,
              },
            },
          );
        } catch (error) {
          logger.error('[chatFirstTools] study_create_set failed:', error);
          return fail(CHAT_FIRST_TOOL_NAMES.studyCreateSet, 'Could not create the study set.');
        }
      },
      {
        name: CHAT_FIRST_TOOL_NAMES.studyCreateSet,
        description:
          'Create a Study Mode set with a study plan, quiz and flashcards from a topic or notes.',
        schema: z.object({
          topic: z.string().min(1).describe('Topic to study.'),
          title: z.string().optional().describe('Optional study set title.'),
          sourceText: z.string().optional().describe('Notes or source material.'),
          includeQuiz: z.boolean().optional().describe('Generate a quiz (default true).'),
          includeFlashcards: z.boolean().optional().describe('Generate flashcards (default true).'),
        }),
      },
    ),
    tool(
      async ({ limit }) => {
        try {
          const sets = await db.listStudySets(userId);
          const sliced = sets.slice(0, Math.min(Math.max(Number(limit) || 10, 1), 50));
          return ok(
            CHAT_FIRST_TOOL_NAMES.studyListSets,
            'Study sets',
            `Found ${sliced.length} study set(s).`,
            {
              data: {
                sets: sliced.map((set) => ({
                  id: String(set.id ?? set._id ?? ''),
                  title: set.title,
                  topic: set.topic,
                  mastery: set.progress?.mastery ?? 0,
                })),
              },
            },
          );
        } catch (error) {
          logger.error('[chatFirstTools] study_list_sets failed:', error);
          return fail(CHAT_FIRST_TOOL_NAMES.studyListSets, 'Could not list study sets.');
        }
      },
      {
        name: CHAT_FIRST_TOOL_NAMES.studyListSets,
        description: "List the user's Study Mode sets.",
        schema: z.object({
          limit: z.number().int().min(1).max(50).optional(),
        }),
      },
    ),
  ];
}

function taskTools(userId, req) {
  const defaultTimezone = String(req?.body?.timezone || 'UTC');
  return [
    tool(
      async ({ title, notes, dueAt, remindAt, priority, recurrence, timezone }) => {
        try {
          const cleanTitle = String(title ?? '').trim();
          if (!cleanTitle) {
            return fail(
              CHAT_FIRST_TOOL_NAMES.taskCreate,
              'A task title is required.',
              'VALIDATION',
            );
          }
          const created = await db.createTask({
            user: userId,
            title: cleanTitle,
            notes,
            dueAt: parseDate(dueAt),
            remindAt: parseDate(remindAt),
            recurrence: recurrence ?? { frequency: 'none' },
            priority: priority ?? 'medium',
            status: 'open',
            timezone: timezone || defaultTimezone,
            conversationId: req?.body?.conversationId,
          });
          return ok(
            CHAT_FIRST_TOOL_NAMES.taskCreate,
            created.title,
            `Task created${created.dueAt ? ` for ${new Date(created.dueAt).toISOString()}` : ''}.`,
            { data: { taskId: String(created.id ?? created._id ?? ''), task: created } },
          );
        } catch (error) {
          logger.error('[chatFirstTools] task_create failed:', error);
          return fail(CHAT_FIRST_TOOL_NAMES.taskCreate, 'Could not create the task.');
        }
      },
      {
        name: CHAT_FIRST_TOOL_NAMES.taskCreate,
        description: 'Create a task or reminder for the user.',
        schema: z.object({
          title: z.string().min(1),
          notes: z.string().optional(),
          dueAt: z.string().optional(),
          remindAt: z.string().optional(),
          priority: z.enum(['low', 'medium', 'high']).optional(),
          recurrence: z
            .object({
              frequency: z.enum(['none', 'daily', 'weekly', 'monthly', 'custom']),
              interval: z.number().int().min(1).max(365).optional(),
              daysOfWeek: z.array(z.number().int().min(0).max(6)).optional(),
              dayOfMonth: z.number().int().min(1).max(31).optional(),
            })
            .optional(),
          timezone: z.string().optional(),
        }),
      },
    ),
    tool(
      async ({ status, limit }) => {
        try {
          const tasks = await db.listTasks(userId, {
            ...(status ? { status } : {}),
            limit: limit ?? 25,
          });
          return ok(CHAT_FIRST_TOOL_NAMES.taskList, 'Tasks', `Found ${tasks.length} task(s).`, {
            data: {
              tasks: tasks.map((task) => ({
                id: task.id,
                title: task.title,
                status: task.status,
                priority: task.priority,
                dueAt: task.dueAt ?? null,
                remindAt: task.remindAt ?? null,
              })),
            },
          });
        } catch (error) {
          logger.error('[chatFirstTools] task_list failed:', error);
          return fail(CHAT_FIRST_TOOL_NAMES.taskList, 'Could not list tasks.');
        }
      },
      {
        name: CHAT_FIRST_TOOL_NAMES.taskList,
        description: "List the user's tasks and reminders.",
        schema: z.object({
          status: z.enum(['open', 'completed']).optional(),
          limit: z.number().int().min(1).max(100).optional(),
        }),
      },
    ),
    tool(
      async ({ taskId, completed = true }) => {
        try {
          const updated = await db.completeTask(String(taskId), userId, completed !== false);
          if (!updated) {
            return fail(CHAT_FIRST_TOOL_NAMES.taskComplete, 'Task not found.', 'NOT_FOUND');
          }
          return ok(
            CHAT_FIRST_TOOL_NAMES.taskComplete,
            updated.title,
            completed !== false ? 'Task marked completed.' : 'Task reopened.',
            { data: { taskId: updated.id, status: updated.status } },
          );
        } catch (error) {
          logger.error('[chatFirstTools] task_complete failed:', error);
          return fail(CHAT_FIRST_TOOL_NAMES.taskComplete, 'Could not update the task.');
        }
      },
      {
        name: CHAT_FIRST_TOOL_NAMES.taskComplete,
        description: 'Complete or reopen a task.',
        schema: z.object({
          taskId: z.string().min(1),
          completed: z.boolean().optional(),
        }),
      },
    ),
  ];
}

function officeTools(userId) {
  const assist = createOfficeAssist({ llm: officeLlm });
  return [
    tool(
      async ({ kind, title, prompt }) => {
        try {
          const cleanPrompt = String(prompt ?? '').trim();
          if (!cleanPrompt) {
            return fail(
              CHAT_FIRST_TOOL_NAMES.officeCreateDocument,
              'A prompt is required.',
              'VALIDATION',
            );
          }
          const generated = await assist({ kind, action: 'generate', prompt: cleanPrompt });
          const kindLabel =
            { doc: 'Document', slides: 'Slides', sheet: 'Sheet' }[kind] || 'Document';
          const docTitle = title || `${kindLabel} - ${cleanPrompt.slice(0, 48)}`;
          const created = await db.createOfficeDocument({
            user: userId,
            kind,
            title: docTitle,
            content: generated.content,
          });
          return ok(
            CHAT_FIRST_TOOL_NAMES.officeCreateDocument,
            created.title,
            `Created a ${kind} document.`,
            {
              data: {
                documentId: String(created.id ?? created._id ?? ''),
                kind,
                source: generated.source,
              },
            },
          );
        } catch (error) {
          logger.error('[chatFirstTools] office_create_document failed:', error);
          return fail(CHAT_FIRST_TOOL_NAMES.officeCreateDocument, 'Could not create the document.');
        }
      },
      {
        name: CHAT_FIRST_TOOL_NAMES.officeCreateDocument,
        description: 'Create a Docs, Slides or Sheets document from a prompt.',
        schema: z.object({
          kind: z.enum(['doc', 'slides', 'sheet']),
          title: z.string().optional(),
          prompt: z.string().min(1),
        }),
      },
    ),
    tool(
      async ({ kind, limit }) => {
        try {
          const docs = await db.listOfficeDocuments(userId, {
            ...(kind ? { kind } : {}),
            limit: limit ?? 20,
          });
          return ok(
            CHAT_FIRST_TOOL_NAMES.officeListDocuments,
            'Office documents',
            `Found ${docs.length} document(s).`,
            {
              data: {
                documents: docs.map((doc) => ({
                  id: String(doc.id ?? doc._id ?? ''),
                  kind: doc.kind,
                  title: doc.title,
                  updatedAt: doc.updatedAt ?? null,
                })),
              },
            },
          );
        } catch (error) {
          logger.error('[chatFirstTools] office_list_documents failed:', error);
          return fail(CHAT_FIRST_TOOL_NAMES.officeListDocuments, 'Could not list documents.');
        }
      },
      {
        name: CHAT_FIRST_TOOL_NAMES.officeListDocuments,
        description: "List the user's Office documents.",
        schema: z.object({
          kind: z.enum(['doc', 'slides', 'sheet']).optional(),
          limit: z.number().int().min(1).max(50).optional(),
        }),
      },
    ),
  ];
}

function audioTools(userId) {
  return [
    tool(
      async ({ prompt, title, style = 'conversational', length = 'short', language = 'en' }) => {
        try {
          const sourceText = String(prompt ?? '').trim();
          if (!sourceText) {
            return fail(
              CHAT_FIRST_TOOL_NAMES.audioOverviewCreate,
              'Source text or a topic is required.',
              'VALIDATION',
            );
          }
          const source = {
            title: title || sourceText.slice(0, 60),
            documents: [{ title: 'Prompt', text: sourceText }],
          };
          const script = await generateAudioOverviewScript(
            { source, style, length, language, title },
            { llm: audioLlm, llmTimeoutMs: 25000 },
          );
          const audio = await synthesizeAudioOverview(script, {
            synthesize: async ({ text, language: lang }) => {
              const result = await synthesizeSpeech(text, lang);
              return { buffer: result.buffer, mime: result.mime, engine: result.engine || 'tts' };
            },
            silentFallback: true,
          });
          const transcript = script.segments
            .map((segment) => `${segment.speaker === 'host' ? 'Host' : 'Guest'}: ${segment.text}`)
            .join('\n');
          const created = await db.createAudioOverview({
            user: userId,
            title: script.title,
            description: script.description,
            sourceType: 'paste',
            sourceId: null,
            sourceTitle: source.title,
            sourceText,
            style,
            length,
            language: script.language,
            status: 'ready',
            segments: audio.segments,
            sources: script.sources,
            transcript,
            audio: audio.buffer,
            audioMime: audio.mime,
            audioSize: audio.buffer.length,
            audioDurationMs: audio.durationMs,
            audioEngine: audio.engine,
            scriptEngine: script.engine,
            error: null,
          });
          return ok(
            CHAT_FIRST_TOOL_NAMES.audioOverviewCreate,
            script.title,
            `Created an audio overview (${Math.round(audio.durationMs / 1000)}s, ${script.segments.length} segments).`,
            {
              data: {
                overviewId: String(created?._id ?? created?.id ?? ''),
                durationMs: audio.durationMs,
                engine: audio.engine,
              },
            },
          );
        } catch (error) {
          logger.error('[chatFirstTools] audio_overview_create failed:', error);
          return fail(
            CHAT_FIRST_TOOL_NAMES.audioOverviewCreate,
            'Could not create the audio overview.',
          );
        }
      },
      {
        name: CHAT_FIRST_TOOL_NAMES.audioOverviewCreate,
        description: 'Create a two-voice Audio Overview from a topic or pasted text.',
        schema: z.object({
          prompt: z.string().min(1),
          title: z.string().optional(),
          style: z.enum(['conversational', 'educational', 'news', 'debate']).optional(),
          length: z.enum(['short', 'medium', 'long']).optional(),
          language: z.string().optional(),
        }),
      },
    ),
    tool(
      async ({ limit }) => {
        try {
          const rows = await db.listAudioOverviews(userId, { limit: limit ?? 10 });
          return ok(
            CHAT_FIRST_TOOL_NAMES.audioOverviewList,
            'Audio overviews',
            `Found ${rows.length} audio overview(s).`,
            {
              data: {
                overviews: rows.map((row) => ({
                  id: String(row._id ?? row.id ?? ''),
                  title: row.title,
                  status: row.status,
                  durationMs: row.audioDurationMs ?? null,
                })),
              },
            },
          );
        } catch (error) {
          logger.error('[chatFirstTools] audio_overview_list failed:', error);
          return fail(CHAT_FIRST_TOOL_NAMES.audioOverviewList, 'Could not list audio overviews.');
        }
      },
      {
        name: CHAT_FIRST_TOOL_NAMES.audioOverviewList,
        description: "List the user's Audio Overviews.",
        schema: z.object({ limit: z.number().int().min(1).max(50).optional() }),
      },
    ),
  ];
}

function imageTools(userId, req) {
  const loader = createGeneratedImageLoader({ getFiles: db.getFiles, imagesRoot: IMAGES_ROOT });
  return [
    tool(
      async ({ prompt, operation = 'variation', sourceFileId, size, quality }) => {
        const provider = createImageEditProviderFromEnv();
        if (!provider) {
          return fail(
            CHAT_FIRST_TOOL_NAMES.imageEdit,
            'Image editing is not configured on this deployment. Open the Image Editor to use it once a provider key is added.',
            'NOT_CONFIGURED',
          );
        }
        try {
          const request = await prepareImageEditRequest(
            {
              operation,
              prompt,
              ...(sourceFileId ? { sourceFileId } : {}),
              ...(size ? { size } : {}),
              ...(quality ? { quality } : {}),
              count: 1,
              ...(req?.body?.conversationId ? { conversationId: req.body.conversationId } : {}),
            },
            { loadGeneratedImage: (fileId) => loader(userId, fileId) },
          );
          const result = await editImage(request, { provider });
          const first = result.images[0];
          let fileId = null;
          if (first) {
            const persisted = await persistGeneratedImage({
              db,
              userId,
              buffer: first.buffer,
              mime: first.mime,
              model: result.model,
              conversationId: request.conversationId,
            });
            fileId = persisted?.fileId ?? null;
          }
          return ok(
            CHAT_FIRST_TOOL_NAMES.imageEdit,
            'Image edited',
            `Created ${result.images.length} edited image(s).`,
            {
              data: {
                operation,
                model: result.model,
                provider: result.provider,
                fileId,
                images: result.images.length,
              },
            },
          );
        } catch (error) {
          if (error instanceof ImageEditError) {
            return fail(CHAT_FIRST_TOOL_NAMES.imageEdit, error.message, error.code);
          }
          logger.error('[chatFirstTools] image_edit failed:', error);
          return fail(CHAT_FIRST_TOOL_NAMES.imageEdit, 'Image editing failed.');
        }
      },
      {
        name: CHAT_FIRST_TOOL_NAMES.imageEdit,
        description: 'Edit an image from a prompt and optional generated image file id.',
        schema: z.object({
          prompt: z.string().min(1),
          operation: z
            .enum([
              'inpaint',
              'remove_object',
              'outpaint',
              'replace_background',
              'upscale',
              'variation',
            ])
            .optional(),
          sourceFileId: z.string().optional(),
          size: z.enum(['auto', '1024x1024', '1536x1024', '1024x1536']).optional(),
          quality: z.enum(['auto', 'low', 'medium', 'high']).optional(),
        }),
      },
    ),
  ];
}

function collabTools(userId, req) {
  return [
    tool(
      async ({ limit }) => {
        try {
          const rooms = await db.listCollabRooms(userId, { limit: limit ?? 20 });
          return ok(
            CHAT_FIRST_TOOL_NAMES.collabListRooms,
            'Collaboration rooms',
            `Found ${rooms.length} room(s).`,
            {
              data: {
                rooms: rooms.map((room) => ({
                  id: String(room._id ?? room.id ?? ''),
                  name: room.name,
                  role:
                    room.owner === userId
                      ? 'owner'
                      : (room.members?.find((m) => m.userId === userId)?.role ?? 'viewer'),
                })),
              },
            },
          );
        } catch (error) {
          logger.error('[chatFirstTools] collab_list_rooms failed:', error);
          return fail(CHAT_FIRST_TOOL_NAMES.collabListRooms, 'Could not list rooms.');
        }
      },
      {
        name: CHAT_FIRST_TOOL_NAMES.collabListRooms,
        description: "List the user's collaboration rooms.",
        schema: z.object({ limit: z.number().int().min(1).max(50).optional() }),
      },
    ),
    tool(
      async ({ name, description, conversationId }) => {
        try {
          const cleanName = String(name ?? '').trim();
          if (!cleanName) {
            return fail(
              CHAT_FIRST_TOOL_NAMES.collabCreateRoom,
              'A room name is required.',
              'VALIDATION',
            );
          }
          const room = await db.createCollabRoom(userId, {
            name: cleanName,
            description,
            conversationId: conversationId || req?.body?.conversationId || null,
          });
          return ok(
            CHAT_FIRST_TOOL_NAMES.collabCreateRoom,
            room.name,
            'Created a collaboration room.',
            { data: { roomId: String(room._id ?? room.id ?? ''), name: room.name } },
          );
        } catch (error) {
          logger.error('[chatFirstTools] collab_create_room failed:', error);
          return fail(CHAT_FIRST_TOOL_NAMES.collabCreateRoom, 'Could not create the room.');
        }
      },
      {
        name: CHAT_FIRST_TOOL_NAMES.collabCreateRoom,
        description: 'Create a collaboration room.',
        schema: z.object({
          name: z.string().min(1),
          description: z.string().optional(),
          conversationId: z.string().optional(),
        }),
      },
    ),
    tool(
      async ({ roomId, body }) => {
        try {
          const room = await db.getCollabRoomForUser(String(roomId), userId);
          if (!room) {
            return fail(CHAT_FIRST_TOOL_NAMES.collabAddComment, 'Room not found.', 'NOT_FOUND');
          }
          const comment = await db.createCollabComment(String(roomId), userId, {
            body: String(body ?? '').trim(),
          });
          return ok(
            CHAT_FIRST_TOOL_NAMES.collabAddComment,
            'Comment added',
            'Added a comment to the collaboration room.',
            {
              data: {
                roomId: String(roomId),
                commentId: String(comment._id ?? comment.id ?? ''),
              },
            },
          );
        } catch (error) {
          logger.error('[chatFirstTools] collab_add_comment failed:', error);
          return fail(CHAT_FIRST_TOOL_NAMES.collabAddComment, 'Could not add the comment.');
        }
      },
      {
        name: CHAT_FIRST_TOOL_NAMES.collabAddComment,
        description: 'Add a comment to a collaboration room.',
        schema: z.object({
          roomId: z.string().min(1),
          body: z.string().min(1),
        }),
      },
    ),
  ];
}

/**
 * Build the requested chat-first tool instances for one authenticated user.
 * Connector and browser tools reuse their existing providers so chat and the
 * standalone workspaces share one approval/policy implementation.
 */
async function createChatFirstTools({ toolNames, userId, req }) {
  const wanted = new Set((toolNames ?? []).filter(isChatFirstToolName));
  if (wanted.size === 0) {
    return [];
  }
  const resolvedUserId = userIdOf(req, userId);
  const instances = [];

  const hasFeature = (prefix) => [...wanted].some((name) => name.startsWith(prefix));

  if (hasFeature('study_')) {
    instances.push(...studyTools(resolvedUserId).filter((instance) => wanted.has(instance.name)));
  }
  if (hasFeature('task_')) {
    instances.push(
      ...taskTools(resolvedUserId, req).filter((instance) => wanted.has(instance.name)),
    );
  }
  if (hasFeature('office_')) {
    instances.push(...officeTools(resolvedUserId).filter((instance) => wanted.has(instance.name)));
  }
  if (hasFeature('audio_overview_')) {
    instances.push(...audioTools(resolvedUserId).filter((instance) => wanted.has(instance.name)));
  }
  if (wanted.has(CHAT_FIRST_TOOL_NAMES.imageEdit)) {
    instances.push(
      ...imageTools(resolvedUserId, req).filter((instance) => wanted.has(instance.name)),
    );
  }
  if (hasFeature('collab_')) {
    instances.push(
      ...collabTools(resolvedUserId, req).filter((instance) => wanted.has(instance.name)),
    );
  }
  if (hasFeature('connector_')) {
    const connectorTools = await connectorProvider.loadTools({
      userId: resolvedUserId,
      toolNames: [...wanted].filter((name) => name.startsWith('connector_')),
    });
    instances.push(...connectorTools);
  }
  if (hasFeature('browser_')) {
    const browserTools = createBrowserAgentTools({
      service: browserService,
      settings: browserSettings,
      userId: resolvedUserId,
    }).filter((instance) => wanted.has(instance.name));
    instances.push(...browserTools);
  }

  // Keep only requested names and drop duplicates (e.g. shared provider keys).
  const seen = new Set();
  return instances.filter((instance) => {
    if (!wanted.has(instance.name) || seen.has(instance.name)) {
      return false;
    }
    seen.add(instance.name);
    return true;
  });
}

async function createChatFirstTool({ toolName, userId, req }) {
  const instances = await createChatFirstTools({ toolNames: [toolName], userId, req });
  return instances[0];
}

module.exports = {
  createChatFirstTools,
  createChatFirstTool,
};
