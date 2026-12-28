import type {
  CreateDailyBriefInput,
  DailyBriefPreferenceRecord,
  DailyBriefRecord,
  TaskCreateInput,
  TaskMethodsLike,
  TaskRecord,
  TaskUpdateInput,
} from './types';
import { createTasksService } from './service';
import { createTaskScheduler } from './jobs';

const USER_ID = '507f1f77bcf86cd799439011';

function createFakeMethods() {
  const tasks = new Map<string, TaskRecord>();
  const prefs = new Map<string, DailyBriefPreferenceRecord>();
  const briefs = new Map<string, DailyBriefRecord>();
  let counter = 0;
  const methods: TaskMethodsLike = {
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
        timezone: input.timezone,
      };
      tasks.set(task.id, task);
      return { ...task };
    },
    async getTaskById(id, userId) {
      const task = tasks.get(id);
      return task != null && task.user === userId ? { ...task } : null;
    },
    async listTasks(userId, options) {
      return [...tasks.values()].filter(
        (task) =>
          task.user === userId && (options?.status == null || task.status === options.status),
      );
    },
    async updateTask(id, userId, update: TaskUpdateInput) {
      const task = tasks.get(id);
      if (task == null || task.user !== userId) {
        return null;
      }
      Object.assign(task, update);
      return { ...task };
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
      return { ...task };
    },
    async snoozeTask(id, userId, until) {
      const task = tasks.get(id);
      if (task == null || task.user !== userId) {
        return null;
      }
      task.remindAt = until;
      delete task.reminderSentAt;
      return { ...task };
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
        .map((task) => ({ ...task }));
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
      return { ...task };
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
    async upsertDailyBriefPreference(userId, input) {
      const next: DailyBriefPreferenceRecord = {
        user: userId,
        enabled: input.enabled ?? true,
        timeOfDay: input.timeOfDay ?? '08:00',
        timezone: input.timezone ?? 'UTC',
        includeTasks: input.includeTasks ?? true,
        includeNotifications: input.includeNotifications ?? true,
        includeSchedules: input.includeSchedules ?? true,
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
      return [...briefs.values()].filter((brief) => brief.user === userId);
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
      return brief ?? null;
    },
  };
  return { methods, tasks, prefs, briefs };
}

function setup(options: {
  now: () => Date;
  shouldDeliver?: jest.Mock;
  create?: jest.Mock;
  includeNotifications?: boolean;
}) {
  const fake = createFakeMethods();
  const service = createTasksService({ methods: fake.methods, now: options.now });
  const create = options.create ?? jest.fn(async () => ({ id: 'notif-1', title: 'Notification' }));
  const notifications =
    options.includeNotifications === false
      ? undefined
      : {
          create,
          shouldDeliver: options.shouldDeliver ?? jest.fn(async () => true),
          unreadCount: jest.fn(async () => 1),
        };
  const hub = { publish: jest.fn() };
  const scheduler = createTaskScheduler({
    methods: fake.methods,
    service,
    notifications,
    hub,
    now: options.now,
  });
  return { ...fake, service, scheduler, create, hub };
}

describe('task scheduler reminder job', () => {
  it('sends a reminder once and records reminderSentAt', async () => {
    const now = new Date('2026-12-21T12:00:00.000Z');
    const ctx = setup({ now: () => now });
    const task = await ctx.methods.createTask({
      user: USER_ID,
      title: 'Pay invoice',
      notes: 'Before noon',
      remindAt: new Date('2026-12-21T11:55:00.000Z'),
      recurrence: { frequency: 'none' },
      priority: 'high',
      status: 'open',
      timezone: 'UTC',
    });

    const first = await ctx.scheduler.runTick();
    expect(first.remindersSent).toBe(1);
    expect(ctx.create).toHaveBeenCalledTimes(1);
    expect(ctx.create).toHaveBeenCalledWith(
      USER_ID,
      expect.objectContaining({
        type: 'system',
        title: 'Reminder: Pay invoice',
        body: 'Before noon',
        link: `/tasks?task=${encodeURIComponent(task.id)}`,
        data: { kind: 'task_reminder', taskId: task.id },
      }),
    );
    expect(ctx.hub.publish).toHaveBeenCalledTimes(1);
    expect(ctx.tasks.get(task.id)?.reminderSentAt).toEqual(now);

    const second = await ctx.scheduler.runTick();
    expect(second.remindersSent).toBe(0);
    expect(ctx.create).toHaveBeenCalledTimes(1);
  });

  it('releases the reminder claim when notification creation fails so it retries', async () => {
    const now = new Date('2026-12-21T12:00:00.000Z');
    const create = jest
      .fn()
      .mockRejectedValueOnce(new Error('db down'))
      .mockResolvedValueOnce({ id: 'notif-1' });
    const ctx = setup({ now: () => now, create });
    const task = await ctx.methods.createTask({
      user: USER_ID,
      title: 'Retry me',
      remindAt: new Date('2026-12-21T11:00:00.000Z'),
      recurrence: { frequency: 'none' },
      priority: 'medium',
      status: 'open',
      timezone: 'UTC',
    });

    const first = await ctx.scheduler.runTick();
    expect(first.remindersSent).toBe(0);
    expect(ctx.tasks.get(task.id)?.reminderSentAt).toBeUndefined();

    const second = await ctx.scheduler.runTick();
    expect(second.remindersSent).toBe(1);
    expect(ctx.tasks.get(task.id)?.reminderSentAt).toEqual(now);
  });

  it('skips suppressed reminders without claiming them', async () => {
    const now = new Date('2026-12-21T12:00:00.000Z');
    const shouldDeliver = jest.fn(async () => false);
    const ctx = setup({ now: () => now, shouldDeliver });
    const task = await ctx.methods.createTask({
      user: USER_ID,
      title: 'Quiet hours task',
      remindAt: new Date('2026-12-21T11:00:00.000Z'),
      recurrence: { frequency: 'none' },
      priority: 'medium',
      status: 'open',
      timezone: 'UTC',
    });

    const result = await ctx.scheduler.runTick();
    expect(result.remindersSent).toBe(0);
    expect(ctx.create).not.toHaveBeenCalled();
    expect(ctx.tasks.get(task.id)?.reminderSentAt).toBeUndefined();
  });
});

describe('task scheduler daily brief job', () => {
  it('waits for the user-local scheduled time and generates once per local day', async () => {
    let now = new Date('2026-12-21T12:30:00.000Z'); // 07:30 in New York
    const ctx = setup({ now: () => now });
    await ctx.methods.upsertDailyBriefPreference(USER_ID, {
      enabled: true,
      timeOfDay: '08:00',
      timezone: 'America/New_York',
    });

    const before = await ctx.scheduler.runTick();
    expect(before.briefsGenerated).toBe(0);
    expect(ctx.briefs.size).toBe(0);

    now = new Date('2026-12-21T13:05:00.000Z'); // 08:05 in New York
    const due = await ctx.scheduler.runTick();
    expect(due.briefsGenerated).toBe(1);
    expect(ctx.briefs.size).toBe(1);
    const brief = [...ctx.briefs.values()][0];
    expect(brief.dateKey).toBe('2026-12-21');
    expect(brief.timezone).toBe('America/New_York');
    expect(brief.source).toBe('fallback');
    expect(ctx.create).toHaveBeenCalledWith(
      USER_ID,
      expect.objectContaining({
        title: 'Your daily brief is ready',
        link: `/tasks?brief=${brief.id}`,
        data: expect.objectContaining({ kind: 'daily_brief', dateKey: '2026-12-21' }),
      }),
    );

    const again = await ctx.scheduler.runTick();
    expect(again.briefsGenerated).toBe(0);
    expect(ctx.create).toHaveBeenCalledTimes(1);
  });

  it('ignores disabled brief preferences', async () => {
    const now = new Date('2026-12-21T14:00:00.000Z');
    const ctx = setup({ now: () => now });
    await ctx.methods.upsertDailyBriefPreference(USER_ID, {
      enabled: false,
      timeOfDay: '08:00',
      timezone: 'UTC',
    });
    const result = await ctx.scheduler.runTick();
    expect(result.briefsGenerated).toBe(0);
    expect(ctx.briefs.size).toBe(0);
  });
});

describe('task scheduler digest delivery hook', () => {
  it('runs the injected digest pass on each tick and reports sent count', async () => {
    const now = new Date('2026-12-21T14:00:00.000Z');
    const fake = createFakeMethods();
    const runDue = jest.fn(async () => ({ sent: 2 }));
    const scheduler = createTaskScheduler({
      methods: fake.methods,
      service: createTasksService({ methods: fake.methods, now: () => now }),
      digestDelivery: { runDue },
      now: () => now,
    });

    const result = await scheduler.runTick();

    expect(runDue).toHaveBeenCalledWith(now);
    expect(result.digestsSent).toBe(2);
  });

  it('isolates a failing digest pass from reminders and briefs', async () => {
    const now = new Date('2026-12-21T14:00:00.000Z');
    const fake = createFakeMethods();
    const runDue = jest.fn(async () => {
      throw new Error('smtp down');
    });
    const scheduler = createTaskScheduler({
      methods: fake.methods,
      service: createTasksService({ methods: fake.methods, now: () => now }),
      digestDelivery: { runDue },
      now: () => now,
      logger: { error: jest.fn(), warn: jest.fn() },
    });

    const result = await scheduler.runTick();

    expect(result.digestsSent).toBe(0);
  });

  it('skips the whole tick on follower replicas and runs it on the leader', async () => {
    const now = new Date('2026-12-21T14:00:00.000Z');
    const fake = createFakeMethods();
    const runDue = jest.fn(async () => ({ sent: 1 }));
    let leader = false;
    const scheduler = createTaskScheduler({
      methods: fake.methods,
      service: createTasksService({ methods: fake.methods, now: () => now }),
      digestDelivery: { runDue },
      now: () => now,
      isLeader: async () => leader,
    });

    const follower = await scheduler.runTick();
    expect(follower).toEqual({ remindersSent: 0, briefsGenerated: 0, digestsSent: 0 });
    expect(runDue).not.toHaveBeenCalled();

    leader = true;
    const leaderResult = await scheduler.runTick();
    expect(leaderResult.digestsSent).toBe(1);
    expect(runDue).toHaveBeenCalledWith(now);
  });
});
