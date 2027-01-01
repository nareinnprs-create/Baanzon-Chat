import type {
  CreateDailyBriefInput,
  DailyBriefPreferenceInput,
  DailyBriefPreferenceRecord,
  DailyBriefRecord,
  TaskCreateInput,
  TaskMethodsLike,
  TaskRecord,
  TaskUpdateInput,
} from './types';
import type { DailyBriefData } from './brief';
import { createTasksHandlers } from './handlers';
import { createTasksService } from './service';

const USER_ID = '507f1f77bcf86cd799439011';
const OTHER_ID = '507f1f77bcf86cd799439012';

function cloneTask(task: TaskRecord): TaskRecord {
  return { ...task };
}

function createFakeMethods(): TaskMethodsLike & {
  tasks: Map<string, TaskRecord>;
  briefs: Map<string, DailyBriefRecord>;
  prefs: Map<string, DailyBriefPreferenceRecord>;
} {
  const tasks = new Map<string, TaskRecord>();
  const briefs = new Map<string, DailyBriefRecord>();
  const prefs = new Map<string, DailyBriefPreferenceRecord>();
  let counter = 0;

  function applyUnset(task: TaskRecord, key: string) {
    delete (task as unknown as Record<string, unknown>)[key];
  }

  return {
    tasks,
    briefs,
    prefs,
    async createTask(input: TaskCreateInput) {
      counter += 1;
      const task: TaskRecord = {
        id: input.id ?? `task-${counter}`,
        user: input.user,
        title: input.title,
        ...(input.notes != null && { notes: input.notes }),
        ...(input.dueAt != null && { dueAt: input.dueAt }),
        ...(input.remindAt != null && { remindAt: input.remindAt }),
        recurrence: input.recurrence,
        priority: input.priority,
        status: input.status,
        ...(input.conversationId != null && { conversationId: input.conversationId }),
        ...(input.chatProjectId != null && { chatProjectId: input.chatProjectId }),
        ...(input.completedAt != null && { completedAt: input.completedAt }),
        timezone: input.timezone,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      tasks.set(task.id, task);
      return cloneTask(task);
    },
    async getTaskById(id, userId) {
      const task = tasks.get(id);
      return task != null && task.user === userId ? cloneTask(task) : null;
    },
    async listTasks(userId, options) {
      const list = [...tasks.values()].filter((task) => task.user === userId);
      return list
        .filter((task) => (options?.status == null ? true : task.status === options.status))
        .filter((task) => {
          if (options?.from == null && options?.to == null) {
            return true;
          }
          if (task.dueAt == null) {
            return false;
          }
          const due = new Date(task.dueAt).getTime();
          if (options.from != null && due < options.from.getTime()) {
            return false;
          }
          if (options.to != null && due > options.to.getTime()) {
            return false;
          }
          return true;
        })
        .map(cloneTask);
    },
    async updateTask(id, userId, update: TaskUpdateInput, options) {
      const task = tasks.get(id);
      if (task == null || task.user !== userId) {
        return null;
      }
      Object.assign(task, update);
      for (const key of Object.keys(options?.unset ?? {})) {
        applyUnset(task, key);
      }
      task.updatedAt = new Date();
      return cloneTask(task);
    },
    async deleteTask(id, userId) {
      const task = tasks.get(id);
      if (task == null || task.user !== userId) {
        return false;
      }
      tasks.delete(id);
      return true;
    },
    async completeTask(id, userId, completed) {
      const task = tasks.get(id);
      if (task == null || task.user !== userId) {
        return null;
      }
      task.status = completed ? 'completed' : 'open';
      if (completed) {
        task.completedAt = new Date();
      } else {
        delete task.completedAt;
      }
      return cloneTask(task);
    },
    async snoozeTask(id, userId, until) {
      const task = tasks.get(id);
      if (task == null || task.user !== userId) {
        return null;
      }
      task.remindAt = until;
      delete task.reminderSentAt;
      return cloneTask(task);
    },
    async getDueReminderTasks(now) {
      return [...tasks.values()]
        .filter(
          (task) =>
            task.status === 'open' &&
            task.remindAt != null &&
            new Date(task.remindAt).getTime() <= now.getTime() &&
            task.reminderSentAt == null,
        )
        .map(cloneTask);
    },
    async claimTaskReminder(id, now) {
      const task = tasks.get(id);
      if (
        task == null ||
        task.status !== 'open' ||
        task.remindAt == null ||
        new Date(task.remindAt).getTime() > now.getTime() ||
        task.reminderSentAt != null
      ) {
        return null;
      }
      task.reminderSentAt = now;
      return cloneTask(task);
    },
    async releaseTaskReminder(id) {
      const task = tasks.get(id);
      if (task != null) {
        delete task.reminderSentAt;
      }
    },
    async getDailyBriefPreference(userId) {
      return prefs.get(userId) ?? null;
    },
    async upsertDailyBriefPreference(userId, input: DailyBriefPreferenceInput) {
      const existing = prefs.get(userId);
      const next: DailyBriefPreferenceRecord = {
        user: userId,
        enabled: input.enabled ?? existing?.enabled ?? true,
        timeOfDay: input.timeOfDay ?? existing?.timeOfDay ?? '08:00',
        timezone: input.timezone ?? existing?.timezone ?? 'UTC',
        includeTasks: input.includeTasks ?? existing?.includeTasks ?? true,
        includeNotifications: input.includeNotifications ?? existing?.includeNotifications ?? true,
        includeSchedules: input.includeSchedules ?? existing?.includeSchedules ?? true,
      };
      prefs.set(userId, next);
      return next;
    },
    async listEnabledDailyBriefPreferences() {
      return [...prefs.values()].filter((pref) => pref.enabled);
    },
    async getDailyBriefByDate(userId, dateKey) {
      return briefs.get(`${userId}:${dateKey}`) ?? null;
    },
    async getDailyBriefById(userId, id) {
      return [...briefs.values()].find((brief) => brief.user === userId && brief.id === id) ?? null;
    },
    async listDailyBriefs(userId) {
      return [...briefs.values()]
        .filter((brief) => brief.user === userId)
        .sort((a, b) => b.dateKey.localeCompare(a.dateKey));
    },
    async createDailyBriefIfAbsent(input: CreateDailyBriefInput) {
      const key = `${input.user}:${input.dateKey}`;
      const existing = briefs.get(key);
      if (existing != null) {
        return { brief: existing, created: false };
      }
      const brief: DailyBriefRecord = {
        id: `brief-${briefs.size + 1}`,
        user: input.user,
        dateKey: input.dateKey,
        timezone: input.timezone,
        summary: input.summary,
        source: input.source,
        data: input.data,
        readAt: null,
        generatedAt: input.generatedAt ?? new Date(),
      };
      briefs.set(key, brief);
      return { brief, created: true };
    },
    async markDailyBriefRead(userId, id) {
      const brief = [...briefs.values()].find((item) => item.user === userId && item.id === id);
      if (brief == null) {
        return null;
      }
      brief.readAt = new Date();
      return brief;
    },
  };
}

function createResponse() {
  let statusCode = 200;
  let payload: unknown;
  const res = {
    status(code: number) {
      statusCode = code;
      return res;
    },
    json(body: unknown) {
      payload = body;
      return res;
    },
    get statusCode() {
      return statusCode;
    },
    get payload() {
      return payload as Record<string, unknown>;
    },
  };
  return res;
}

function makeRequest(overrides: {
  body?: unknown;
  query?: Record<string, unknown>;
  params?: Record<string, string>;
  userId?: string | null;
}) {
  return {
    user: overrides.userId === null ? undefined : { id: overrides.userId ?? USER_ID },
    body: overrides.body ?? {},
    query: overrides.query ?? {},
    params: overrides.params ?? {},
  } as never;
}

function setup(
  overrides: {
    now?: () => Date;
    summarize?: (userId: string, data: DailyBriefData) => Promise<string | null>;
  } = {},
) {
  const methods = createFakeMethods();
  const service = createTasksService({
    methods,
    now: overrides.now,
    summarize: overrides.summarize,
  });
  const handlers = createTasksHandlers({ methods, service, now: overrides.now });
  return { methods, service, handlers };
}

describe('tasks handlers CRUD', () => {
  it('creates, lists, updates, fetches and deletes a task for the owner', async () => {
    const { handlers } = setup();
    const res = createResponse();
    await handlers.createTask(
      makeRequest({ body: { title: 'Write report', priority: 'high', notes: 'Q4' } }),
      res as never,
    );
    expect(res.statusCode).toBe(201);
    const created = res.payload.task as Record<string, unknown>;
    expect(created).toMatchObject({
      title: 'Write report',
      priority: 'high',
      status: 'open',
      recurrence: { frequency: 'none' },
      timezone: 'UTC',
      notes: 'Q4',
    });

    const listRes = createResponse();
    await handlers.listTasks(makeRequest({}), listRes as never);
    expect((listRes.payload.tasks as unknown[]).length).toBe(1);

    const updateRes = createResponse();
    await handlers.updateTask(
      makeRequest({
        params: { id: created.id as string },
        body: { title: 'Write final report', notes: null, status: 'completed' },
      }),
      updateRes as never,
    );
    expect(updateRes.statusCode).toBe(200);
    expect(updateRes.payload.task).toMatchObject({
      title: 'Write final report',
      status: 'completed',
    });
    expect((updateRes.payload.task as Record<string, unknown>).notes).toBeNull();
    expect((updateRes.payload.task as Record<string, unknown>).completedAt).not.toBeNull();

    const getRes = createResponse();
    await handlers.getTask(makeRequest({ params: { id: created.id as string } }), getRes as never);
    expect(getRes.payload.task).toMatchObject({ id: created.id });

    const otherGet = createResponse();
    await handlers.getTask(
      makeRequest({ userId: OTHER_ID, params: { id: created.id as string } }),
      otherGet as never,
    );
    expect(otherGet.statusCode).toBe(404);

    const deleteRes = createResponse();
    await handlers.deleteTask(
      makeRequest({ params: { id: created.id as string } }),
      deleteRes as never,
    );
    expect(deleteRes.payload).toEqual({ id: created.id });

    const missing = createResponse();
    await handlers.deleteTask(
      makeRequest({ params: { id: created.id as string } }),
      missing as never,
    );
    expect(missing.statusCode).toBe(404);
  });

  it('validates payloads and rejects anonymous requests', async () => {
    const { handlers } = setup();
    const anonymous = createResponse();
    await handlers.listTasks(makeRequest({ userId: null }), anonymous as never);
    expect(anonymous.statusCode).toBe(401);

    const badTitle = createResponse();
    await handlers.createTask(makeRequest({ body: { title: '   ' } }), badTitle as never);
    expect(badTitle.statusCode).toBe(400);

    const badTimezone = createResponse();
    await handlers.createTask(
      makeRequest({ body: { title: 'Task', timezone: 'Mars/Olympus' } }),
      badTimezone as never,
    );
    expect(badTimezone.statusCode).toBe(400);

    const badRule = createResponse();
    await handlers.createTask(
      makeRequest({
        body: { title: 'Task', recurrence: { frequency: 'custom', rrule: 'FREQ=YEARLY' } },
      }),
      badRule as never,
    );
    expect(badRule.statusCode).toBe(400);
  });
});

describe('complete and snooze', () => {
  it('completes a recurring task and spawns the next occurrence idempotently', async () => {
    const fixedNow = new Date('2026-12-21T12:00:00.000Z');
    const { handlers, methods } = setup({ now: () => fixedNow });
    const createRes = createResponse();
    await handlers.createTask(
      makeRequest({
        body: {
          title: 'Daily standup',
          dueAt: '2026-12-21T09:00:00.000Z',
          remindAt: '2026-12-21T08:30:00.000Z',
          recurrence: { frequency: 'daily' },
          timezone: 'UTC',
        },
      }),
      createRes as never,
    );
    const id = (createRes.payload.task as Record<string, unknown>).id as string;

    const completeRes = createResponse();
    await handlers.completeTask(
      makeRequest({ params: { id }, body: { completed: true } }),
      completeRes as never,
    );
    expect(completeRes.statusCode).toBe(200);
    expect(completeRes.payload.task).toMatchObject({ status: 'completed' });
    expect(completeRes.payload.nextTask).toMatchObject({
      title: 'Daily standup',
      status: 'open',
      dueAt: '2026-12-22T09:00:00.000Z',
      remindAt: '2026-12-22T08:30:00.000Z',
    });

    const repeatRes = createResponse();
    await handlers.completeTask(
      makeRequest({ params: { id }, body: { completed: true } }),
      repeatRes as never,
    );
    expect(repeatRes.payload.nextTask).toBeUndefined();
    expect(methods.tasks.size).toBe(2);
  });

  it('reopens a completed task', async () => {
    const { handlers } = setup();
    const createRes = createResponse();
    await handlers.createTask(makeRequest({ body: { title: 'Task' } }), createRes as never);
    const id = (createRes.payload.task as Record<string, unknown>).id as string;
    await handlers.completeTask(
      makeRequest({ params: { id }, body: { completed: true } }),
      createResponse() as never,
    );
    const reopen = createResponse();
    await handlers.completeTask(
      makeRequest({ params: { id }, body: { completed: false } }),
      reopen as never,
    );
    expect(reopen.payload.task).toMatchObject({ status: 'open', completedAt: null });
  });

  it('snoozes to a future reminder and rejects past times', async () => {
    const fixedNow = new Date('2026-12-21T12:00:00.000Z');
    const { handlers, methods } = setup({ now: () => fixedNow });
    const createRes = createResponse();
    await handlers.createTask(
      makeRequest({
        body: {
          title: 'Call',
          remindAt: '2026-12-21T11:00:00.000Z',
        },
      }),
      createRes as never,
    );
    const id = (createRes.payload.task as Record<string, unknown>).id as string;
    const task = methods.tasks.get(id);
    if (task != null) {
      task.reminderSentAt = fixedNow;
    }

    const past = createResponse();
    await handlers.snoozeTask(
      makeRequest({ params: { id }, body: { until: '2026-12-21T11:59:00.000Z' } }),
      past as never,
    );
    expect(past.statusCode).toBe(400);

    const ok = createResponse();
    await handlers.snoozeTask(
      makeRequest({ params: { id }, body: { until: '2026-12-21T13:00:00.000Z' } }),
      ok as never,
    );
    expect(ok.statusCode).toBe(200);
    expect(ok.payload.task).toMatchObject({
      remindAt: '2026-12-21T13:00:00.000Z',
      reminderSentAt: null,
    });
  });
});

describe('today and upcoming views', () => {
  it('filters open tasks by local day and upcoming window', async () => {
    const fixedNow = new Date('2026-12-21T15:00:00.000Z');
    const { handlers } = setup({ now: () => fixedNow });
    const create = async (body: Record<string, unknown>) => {
      const res = createResponse();
      await handlers.createTask(makeRequest({ body }), res as never);
    };
    await create({ title: 'Overdue', dueAt: '2026-12-20T10:00:00.000Z' });
    await create({ title: 'Today', dueAt: '2026-12-21T20:00:00.000Z' });
    await create({ title: 'Future', dueAt: '2026-12-23T10:00:00.000Z' });
    await create({ title: 'Done', dueAt: '2026-12-21T16:00:00.000Z', status: 'completed' });

    const todayRes = createResponse();
    await handlers.getTodayTasks(makeRequest({ query: { timezone: 'UTC' } }), todayRes as never);
    expect(todayRes.payload.dateKey).toBe('2026-12-21');
    expect((todayRes.payload.tasks as Array<{ title: string }>).map((task) => task.title)).toEqual([
      'Overdue',
      'Today',
    ]);

    const upcomingRes = createResponse();
    await handlers.getUpcomingTasks(
      makeRequest({ query: { timezone: 'UTC', days: '3' } }),
      upcomingRes as never,
    );
    expect(
      (upcomingRes.payload.tasks as Array<{ title: string }>).map((task) => task.title),
    ).toEqual(['Today', 'Future']);
  });
});

describe('daily brief handlers', () => {
  it('generates a deterministic fallback brief once per day and marks it read', async () => {
    const fixedNow = new Date('2026-12-21T12:00:00.000Z');
    const { handlers } = setup({ now: () => fixedNow });
    const createRes = createResponse();
    await handlers.createTask(
      makeRequest({
        body: { title: 'Ship release', dueAt: '2026-12-21T18:00:00.000Z', priority: 'high' },
      }),
      createRes as never,
    );

    const gen = createResponse();
    await handlers.generateBrief(makeRequest({ body: { timezone: 'UTC' } }), gen as never);
    expect(gen.statusCode).toBe(201);
    expect(gen.payload.created).toBe(true);
    const brief = gen.payload.brief as Record<string, unknown>;
    expect(brief.source).toBe('fallback');
    expect(brief.llmUsed).toBe(false);
    expect(brief.summary).toContain('Ship release');
    expect(brief.summary).toContain('Daily brief');

    const again = createResponse();
    await handlers.generateBrief(makeRequest({ body: { timezone: 'UTC' } }), again as never);
    expect(again.statusCode).toBe(200);
    expect(again.payload.created).toBe(false);

    const today = createResponse();
    await handlers.getTodayBrief(makeRequest({ query: { timezone: 'UTC' } }), today as never);
    expect((today.payload.brief as Record<string, unknown>).id).toBe(brief.id);

    const read = createResponse();
    await handlers.markBriefRead(
      makeRequest({ params: { id: brief.id as string } }),
      read as never,
    );
    expect((read.payload.brief as Record<string, unknown>).readAt).not.toBeNull();

    const list = createResponse();
    await handlers.listBriefs(makeRequest({}), list as never);
    expect((list.payload.briefs as unknown[]).length).toBe(1);
  });

  it('uses the LLM summary when available and falls back on error', async () => {
    const fixedNow = new Date('2026-12-21T12:00:00.000Z');
    const llm = setup({
      now: () => fixedNow,
      summarize: jest.fn(async () => '## LLM brief\nFocus on the launch.'),
    });
    const gen = createResponse();
    await llm.handlers.generateBrief(makeRequest({ body: { timezone: 'UTC' } }), gen as never);
    expect((gen.payload.brief as Record<string, unknown>).source).toBe('llm');
    expect((gen.payload.brief as Record<string, unknown>).llmUsed).toBe(true);
    expect((gen.payload.brief as Record<string, unknown>).summary).toContain('LLM brief');

    const failing = setup({
      now: () => fixedNow,
      summarize: jest.fn(async () => {
        throw new Error('provider down');
      }),
    });
    const fallback = createResponse();
    await failing.handlers.generateBrief(
      makeRequest({ body: { timezone: 'UTC' } }),
      fallback as never,
    );
    expect((fallback.payload.brief as Record<string, unknown>).source).toBe('fallback');
    expect((fallback.payload.brief as Record<string, unknown>).llmUsed).toBe(false);
  });

  it('reads and updates daily brief preferences', async () => {
    const { handlers } = setup();
    const initial = createResponse();
    await handlers.getPreferences(makeRequest({}), initial as never);
    expect(initial.payload.preferences).toMatchObject({
      enabled: true,
      timeOfDay: '08:00',
      timezone: 'UTC',
    });

    const bad = createResponse();
    await handlers.updatePreferences(makeRequest({ body: { timeOfDay: '25:00' } }), bad as never);
    expect(bad.statusCode).toBe(400);

    const saved = createResponse();
    await handlers.updatePreferences(
      makeRequest({
        body: {
          enabled: true,
          timeOfDay: '07:30',
          timezone: 'Asia/Kolkata',
          includeSchedules: false,
        },
      }),
      saved as never,
    );
    expect(saved.payload.preferences).toMatchObject({
      timeOfDay: '07:30',
      timezone: 'Asia/Kolkata',
      includeSchedules: false,
    });
  });
});
