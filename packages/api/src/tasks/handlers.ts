import type { Response } from 'express';
import type {
  DailyBriefPreferenceRecord,
  DailyBriefRecord,
  TaskMethodsLike,
  TaskRecord,
  TaskUpdateInput,
} from './types';
import type { TasksService } from './service';
import type { ServerRequest } from '~/types';
import {
  completeTaskPayloadSchema,
  createTaskPayloadSchema,
  dailyBriefPreferenceSchema,
  generateBriefPayloadSchema,
  snoozeTaskPayloadSchema,
  updateTaskPayloadSchema,
} from './validation';
import { getLocalDateKey, getLocalDayBounds, isValidTaskTimezone } from './time';
import { computeNextTaskOccurrence } from './recurrence';
import { DEFAULT_BRIEF_PREFERENCES } from './types';

export interface TasksHandlersDeps {
  methods: TaskMethodsLike;
  service: TasksService;
  now?: () => Date;
}

export interface TasksHandlers {
  listTasks: (req: ServerRequest, res: Response) => Promise<void>;
  getTodayTasks: (req: ServerRequest, res: Response) => Promise<void>;
  getUpcomingTasks: (req: ServerRequest, res: Response) => Promise<void>;
  getTask: (req: ServerRequest, res: Response) => Promise<void>;
  createTask: (req: ServerRequest, res: Response) => Promise<void>;
  updateTask: (req: ServerRequest, res: Response) => Promise<void>;
  deleteTask: (req: ServerRequest, res: Response) => Promise<void>;
  completeTask: (req: ServerRequest, res: Response) => Promise<void>;
  snoozeTask: (req: ServerRequest, res: Response) => Promise<void>;
  getPreferences: (req: ServerRequest, res: Response) => Promise<void>;
  updatePreferences: (req: ServerRequest, res: Response) => Promise<void>;
  listBriefs: (req: ServerRequest, res: Response) => Promise<void>;
  getTodayBrief: (req: ServerRequest, res: Response) => Promise<void>;
  generateBrief: (req: ServerRequest, res: Response) => Promise<void>;
  markBriefRead: (req: ServerRequest, res: Response) => Promise<void>;
}

function resolveUserId(req: ServerRequest): string | null {
  const user = req.user as { id?: string; _id?: { toString?: () => string } } | undefined;
  if (user == null) {
    return null;
  }
  const id = user._id?.toString?.() ?? user.id;
  return typeof id === 'string' && id.length > 0 ? id : null;
}

function toIso(value: Date | string | null | undefined): string | null {
  if (value == null) {
    return null;
  }
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function toWireTask(task: TaskRecord) {
  return {
    id: task.id,
    title: task.title,
    notes: task.notes ?? null,
    dueAt: toIso(task.dueAt),
    remindAt: toIso(task.remindAt),
    recurrence: task.recurrence ?? { frequency: 'none' as const },
    priority: task.priority ?? 'medium',
    status: task.status ?? 'open',
    conversationId: task.conversationId ?? null,
    chatProjectId: task.chatProjectId ?? null,
    completedAt: toIso(task.completedAt),
    reminderSentAt: toIso(task.reminderSentAt),
    timezone: task.timezone ?? 'UTC',
    createdAt: toIso(task.createdAt),
    updatedAt: toIso(task.updatedAt),
  };
}

export function toWireBrief(brief: DailyBriefRecord) {
  return {
    id: brief.id,
    dateKey: brief.dateKey,
    timezone: brief.timezone,
    summary: brief.summary,
    source: brief.source,
    /** Explicit flag so clients never render a fallback brief as model-written. */
    llmUsed: brief.source === 'llm',
    data: brief.data ?? null,
    readAt: toIso(brief.readAt),
    generatedAt: toIso(brief.generatedAt),
    createdAt: toIso(brief.createdAt),
    updatedAt: toIso(brief.updatedAt),
  };
}

function toWirePreferences(preference: DailyBriefPreferenceRecord | null) {
  return {
    enabled: preference?.enabled ?? DEFAULT_BRIEF_PREFERENCES.enabled,
    timeOfDay: preference?.timeOfDay ?? DEFAULT_BRIEF_PREFERENCES.timeOfDay,
    timezone: preference?.timezone ?? DEFAULT_BRIEF_PREFERENCES.timezone,
    includeTasks: preference?.includeTasks ?? DEFAULT_BRIEF_PREFERENCES.includeTasks,
    includeNotifications:
      preference?.includeNotifications ?? DEFAULT_BRIEF_PREFERENCES.includeNotifications,
    includeSchedules: preference?.includeSchedules ?? DEFAULT_BRIEF_PREFERENCES.includeSchedules,
    lastRunAt: toIso(preference?.lastRunAt),
  };
}

function parseDateQuery(raw: unknown): Date | null | undefined {
  if (raw == null || raw === '') {
    return undefined;
  }
  const date = new Date(String(raw));
  return Number.isNaN(date.getTime()) ? null : date;
}

function parseLimitQuery(raw: unknown): number | undefined {
  if (raw == null || raw === '') {
    return undefined;
  }
  const value = Number.parseInt(String(raw), 10);
  return Number.isFinite(value) && value > 0 ? value : undefined;
}

export function createTasksHandlers(deps: TasksHandlersDeps): TasksHandlers {
  const now = deps.now ?? (() => new Date());

  async function requireUserId(req: ServerRequest, res: Response): Promise<string | null> {
    const userId = resolveUserId(req);
    if (userId == null) {
      res.status(401).json({ error: 'Authentication required' });
      return null;
    }
    return userId;
  }

  async function listTasks(req: ServerRequest, res: Response): Promise<void> {
    const userId = await requireUserId(req, res);
    if (userId == null) {
      return;
    }
    const query = req.query as Record<string, unknown>;
    const statusRaw = typeof query.status === 'string' ? query.status : undefined;
    if (statusRaw != null && statusRaw !== 'open' && statusRaw !== 'completed') {
      res.status(400).json({ error: 'Invalid task status filter' });
      return;
    }
    const from = parseDateQuery(query.from);
    const to = parseDateQuery(query.to);
    if (from === null || to === null) {
      res.status(400).json({ error: 'Invalid date filter' });
      return;
    }
    const tasks = await deps.methods.listTasks(userId, {
      ...(statusRaw != null && { status: statusRaw }),
      ...(from != null && { from }),
      ...(to != null && { to }),
      ...(parseLimitQuery(query.limit) != null && { limit: parseLimitQuery(query.limit) }),
    });
    res.json({ tasks: tasks.map(toWireTask) });
  }

  async function resolveQueryTimezone(req: ServerRequest, userId: string): Promise<string | null> {
    const query = req.query as Record<string, unknown>;
    const requested = typeof query.timezone === 'string' ? query.timezone.trim() : undefined;
    if (requested != null && requested.length > 0) {
      return isValidTaskTimezone(requested) ? requested : null;
    }
    return await deps.service.getTimezoneForUser(userId);
  }

  async function getTodayTasks(req: ServerRequest, res: Response): Promise<void> {
    const userId = await requireUserId(req, res);
    if (userId == null) {
      return;
    }
    const timezone = await resolveQueryTimezone(req, userId);
    if (timezone == null) {
      res.status(400).json({ error: 'Invalid IANA timezone' });
      return;
    }
    const bounds = getLocalDayBounds(now(), timezone);
    const tasks = await deps.methods.listTasks(userId, {
      status: 'open',
      to: bounds.end,
      limit: 500,
    });
    res.json({
      tasks: tasks.map(toWireTask),
      dateKey: bounds.dateKey,
      timezone,
      start: bounds.start.toISOString(),
      end: bounds.end.toISOString(),
    });
  }

  async function getUpcomingTasks(req: ServerRequest, res: Response): Promise<void> {
    const userId = await requireUserId(req, res);
    if (userId == null) {
      return;
    }
    const query = req.query as Record<string, unknown>;
    const timezone = await resolveQueryTimezone(req, userId);
    if (timezone == null) {
      res.status(400).json({ error: 'Invalid IANA timezone' });
      return;
    }
    const daysRaw = query.days == null ? 7 : Number.parseInt(String(query.days), 10);
    if (!Number.isFinite(daysRaw) || daysRaw < 1 || daysRaw > 90) {
      res.status(400).json({ error: 'days must be between 1 and 90' });
      return;
    }
    const from = parseDateQuery(query.from);
    const to = parseDateQuery(query.to);
    if (from === null || to === null) {
      res.status(400).json({ error: 'Invalid date filter' });
      return;
    }
    const current = now();
    const start = from ?? current;
    const end = to ?? new Date(current.getTime() + daysRaw * 86_400_000);
    const tasks = await deps.methods.listTasks(userId, {
      status: 'open',
      from: start,
      to: end,
      limit: 500,
    });
    res.json({
      tasks: tasks.map(toWireTask),
      timezone,
      from: start.toISOString(),
      to: end.toISOString(),
    });
  }

  async function getTask(req: ServerRequest, res: Response): Promise<void> {
    const userId = await requireUserId(req, res);
    if (userId == null) {
      return;
    }
    const { id } = req.params as { id: string };
    const task = await deps.methods.getTaskById(id, userId);
    if (task == null) {
      res.status(404).json({ error: 'Task not found' });
      return;
    }
    res.json({ task: toWireTask(task) });
  }

  async function createTask(req: ServerRequest, res: Response): Promise<void> {
    const userId = await requireUserId(req, res);
    if (userId == null) {
      return;
    }
    const parsed = createTaskPayloadSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid task payload', issues: parsed.error.issues });
      return;
    }
    const payload = parsed.data;
    const timezone = payload.timezone ?? (await deps.service.getTimezoneForUser(userId));
    const current = now();
    const status = payload.status ?? 'open';
    const task = await deps.methods.createTask({
      user: userId,
      title: payload.title,
      ...(payload.notes != null && { notes: payload.notes }),
      ...(payload.dueAt != null && { dueAt: payload.dueAt }),
      ...(payload.remindAt != null && { remindAt: payload.remindAt }),
      recurrence: payload.recurrence ?? { frequency: 'none' },
      priority: payload.priority ?? 'medium',
      status,
      ...(payload.conversationId != null && { conversationId: payload.conversationId }),
      ...(payload.chatProjectId != null && { chatProjectId: payload.chatProjectId }),
      ...(status === 'completed' && { completedAt: current }),
      timezone,
    });
    res.status(201).json({ task: toWireTask(task) });
  }

  async function updateTask(req: ServerRequest, res: Response): Promise<void> {
    const userId = await requireUserId(req, res);
    if (userId == null) {
      return;
    }
    const parsed = updateTaskPayloadSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid task payload', issues: parsed.error.issues });
      return;
    }
    const payload = parsed.data;
    const { id } = req.params as { id: string };
    const set: TaskUpdateInput = {};
    const unset: Record<string, 1> = {};
    if (payload.title !== undefined) {
      set.title = payload.title;
    }
    if (payload.notes !== undefined) {
      if (payload.notes === null) {
        unset.notes = 1;
      } else {
        set.notes = payload.notes;
      }
    }
    if (payload.dueAt !== undefined) {
      if (payload.dueAt === null) {
        unset.dueAt = 1;
      } else {
        set.dueAt = payload.dueAt;
      }
    }
    if (payload.remindAt !== undefined) {
      unset.reminderSentAt = 1;
      if (payload.remindAt === null) {
        unset.remindAt = 1;
      } else {
        set.remindAt = payload.remindAt;
      }
    }
    if (payload.recurrence !== undefined) {
      set.recurrence = payload.recurrence;
    }
    if (payload.priority !== undefined) {
      set.priority = payload.priority;
    }
    if (payload.status !== undefined) {
      set.status = payload.status;
      if (payload.status === 'completed') {
        set.completedAt = now();
      } else {
        unset.completedAt = 1;
      }
    }
    if (payload.conversationId !== undefined) {
      if (payload.conversationId === null) {
        unset.conversationId = 1;
      } else {
        set.conversationId = payload.conversationId;
      }
    }
    if (payload.chatProjectId !== undefined) {
      if (payload.chatProjectId === null) {
        unset.chatProjectId = 1;
      } else {
        set.chatProjectId = payload.chatProjectId;
      }
    }
    if (payload.timezone !== undefined) {
      set.timezone = payload.timezone;
    }
    const task = await deps.methods.updateTask(id, userId, set, {
      ...(Object.keys(unset).length > 0 && { unset }),
    });
    if (task == null) {
      res.status(404).json({ error: 'Task not found' });
      return;
    }
    res.json({ task: toWireTask(task) });
  }

  async function deleteTask(req: ServerRequest, res: Response): Promise<void> {
    const userId = await requireUserId(req, res);
    if (userId == null) {
      return;
    }
    const { id } = req.params as { id: string };
    const deleted = await deps.methods.deleteTask(id, userId);
    if (!deleted) {
      res.status(404).json({ error: 'Task not found' });
      return;
    }
    res.json({ id });
  }

  async function completeTask(req: ServerRequest, res: Response): Promise<void> {
    const userId = await requireUserId(req, res);
    if (userId == null) {
      return;
    }
    const parsed = completeTaskPayloadSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid completion payload' });
      return;
    }
    const { id } = req.params as { id: string };
    const task = await deps.methods.getTaskById(id, userId);
    if (task == null) {
      res.status(404).json({ error: 'Task not found' });
      return;
    }
    const completed = parsed.data.completed !== false;
    if (completed && task.status === 'completed') {
      res.json({ task: toWireTask(task) });
      return;
    }
    const updated = await deps.methods.completeTask(id, userId, completed);
    if (updated == null) {
      res.status(404).json({ error: 'Task not found' });
      return;
    }
    if (!completed) {
      res.json({ task: toWireTask(updated) });
      return;
    }
    const next = computeNextTaskOccurrence(task, now());
    if (next == null) {
      res.json({ task: toWireTask(updated) });
      return;
    }
    const nextTask = await deps.methods.createTask({
      user: userId,
      title: task.title,
      ...(task.notes != null && { notes: task.notes }),
      ...(next.dueAt != null && { dueAt: next.dueAt }),
      ...(next.remindAt != null && { remindAt: next.remindAt }),
      recurrence: task.recurrence ?? { frequency: 'none' },
      priority: task.priority ?? 'medium',
      status: 'open',
      ...(task.conversationId != null && { conversationId: task.conversationId }),
      ...(task.chatProjectId != null && { chatProjectId: task.chatProjectId }),
      timezone: task.timezone ?? 'UTC',
    });
    res.json({ task: toWireTask(updated), nextTask: toWireTask(nextTask) });
  }

  async function snoozeTask(req: ServerRequest, res: Response): Promise<void> {
    const userId = await requireUserId(req, res);
    if (userId == null) {
      return;
    }
    const parsed = snoozeTaskPayloadSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid snooze payload' });
      return;
    }
    if (parsed.data.until.getTime() <= now().getTime()) {
      res.status(400).json({ error: 'Snooze time must be in the future' });
      return;
    }
    const { id } = req.params as { id: string };
    const task = await deps.methods.snoozeTask(id, userId, parsed.data.until);
    if (task == null) {
      res.status(404).json({ error: 'Task not found' });
      return;
    }
    res.json({ task: toWireTask(task) });
  }

  async function getPreferences(req: ServerRequest, res: Response): Promise<void> {
    const userId = await requireUserId(req, res);
    if (userId == null) {
      return;
    }
    const preference = await deps.service.getPreferences(userId);
    res.json({ preferences: toWirePreferences(preference) });
  }

  async function updatePreferences(req: ServerRequest, res: Response): Promise<void> {
    const userId = await requireUserId(req, res);
    if (userId == null) {
      return;
    }
    const parsed = dailyBriefPreferenceSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid daily brief preferences' });
      return;
    }
    const preference = await deps.methods.upsertDailyBriefPreference(userId, parsed.data);
    res.json({ preferences: toWirePreferences(preference) });
  }

  async function listBriefs(req: ServerRequest, res: Response): Promise<void> {
    const userId = await requireUserId(req, res);
    if (userId == null) {
      return;
    }
    const query = req.query as Record<string, unknown>;
    const briefs = await deps.methods.listDailyBriefs(userId, parseLimitQuery(query.limit));
    res.json({ briefs: briefs.map(toWireBrief) });
  }

  async function getTodayBrief(req: ServerRequest, res: Response): Promise<void> {
    const userId = await requireUserId(req, res);
    if (userId == null) {
      return;
    }
    const timezone = await resolveQueryTimezone(req, userId);
    if (timezone == null) {
      res.status(400).json({ error: 'Invalid IANA timezone' });
      return;
    }
    const dateKey = getLocalDateKey(now(), timezone);
    const brief = await deps.methods.getDailyBriefByDate(userId, dateKey);
    res.json({
      brief: brief != null ? toWireBrief(brief) : null,
      dateKey,
      timezone,
    });
  }

  async function generateBrief(req: ServerRequest, res: Response): Promise<void> {
    const userId = await requireUserId(req, res);
    if (userId == null) {
      return;
    }
    const parsed = generateBriefPayloadSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid daily brief request' });
      return;
    }
    const result = await deps.service.generateDailyBrief(userId, parsed.data);
    res.status(result.created ? 201 : 200).json({
      brief: toWireBrief(result.brief),
      created: result.created,
    });
  }

  async function markBriefRead(req: ServerRequest, res: Response): Promise<void> {
    const userId = await requireUserId(req, res);
    if (userId == null) {
      return;
    }
    const { id } = req.params as { id: string };
    const brief = await deps.methods.markDailyBriefRead(userId, id);
    if (brief == null) {
      res.status(404).json({ error: 'Daily brief not found' });
      return;
    }
    res.json({ brief: toWireBrief(brief) });
  }

  return {
    listTasks,
    getTodayTasks,
    getUpcomingTasks,
    getTask,
    createTask,
    updateTask,
    deleteTask,
    completeTask,
    snoozeTask,
    getPreferences,
    updatePreferences,
    listBriefs,
    getTodayBrief,
    generateBrief,
    markBriefRead,
  };
}
