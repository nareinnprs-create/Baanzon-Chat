import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import type { Model } from 'mongoose';
import type {
  ITaskDocument,
  IDailyBriefDocument,
  IDailyBriefPreferenceDocument,
} from '~/types/task';
import {
  createDailyBriefModel,
  createDailyBriefPreferenceModel,
  createTaskModel,
} from '~/models/task';
import { createTaskMethods, type TaskMethods } from './task';

jest.mock('~/config/winston', () => ({
  error: jest.fn(),
  warn: jest.fn(),
  info: jest.fn(),
  debug: jest.fn(),
}));

let mongoServer: MongoMemoryServer;
let Task: Model<ITaskDocument>;
let DailyBrief: Model<IDailyBriefDocument>;
let DailyBriefPreference: Model<IDailyBriefPreferenceDocument>;
let methods: TaskMethods;

const DB_SETUP_TIMEOUT_MS = 60_000;
const userId = new mongoose.Types.ObjectId().toString();
const otherUserId = new mongoose.Types.ObjectId().toString();

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  Task = createTaskModel(mongoose);
  DailyBrief = createDailyBriefModel(mongoose);
  DailyBriefPreference = createDailyBriefPreferenceModel(mongoose);
  await Task.init();
  await DailyBrief.init();
  await DailyBriefPreference.init();
  methods = createTaskMethods(mongoose);
}, DB_SETUP_TIMEOUT_MS);

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer?.stop();
}, DB_SETUP_TIMEOUT_MS);

beforeEach(async () => {
  await Task.deleteMany({});
  await DailyBrief.deleteMany({});
  await DailyBriefPreference.deleteMany({});
});

async function createTask(overrides: Record<string, unknown> = {}) {
  return await methods.createTask({
    user: userId as unknown as mongoose.Types.ObjectId,
    title: 'Test task',
    recurrence: { frequency: 'none' },
    priority: 'medium',
    status: 'open',
    timezone: 'UTC',
    ...overrides,
  });
}

describe('task methods CRUD', () => {
  it('creates, reads, updates and deletes tasks scoped to the owner', async () => {
    const created = await createTask({ title: 'Write spec', notes: 'draft' });
    expect(created.id).toBeTruthy();

    const fetched = await methods.getTaskById(created.id, userId);
    expect(fetched).toMatchObject({ title: 'Write spec', notes: 'draft' });
    expect(await methods.getTaskById(created.id, otherUserId)).toBeNull();

    const updated = await methods.updateTask(
      created.id,
      userId,
      { title: 'Write final spec' },
      { unset: { notes: 1 } },
    );
    expect(updated).toMatchObject({ title: 'Write final spec' });
    expect(updated?.notes).toBeUndefined();

    const listed = await methods.listTasks(userId, { status: 'open' });
    expect(listed).toHaveLength(1);
    expect(await methods.listTasks(otherUserId)).toHaveLength(0);

    expect(await methods.deleteTask(created.id, otherUserId)).toBe(false);
    expect(await methods.deleteTask(created.id, userId)).toBe(true);
    expect(await methods.getTaskById(created.id, userId)).toBeNull();
  });

  it('completes, reopens and snoozes tasks', async () => {
    const created = await createTask({ remindAt: new Date('2026-12-21T10:00:00.000Z') });
    const completed = await methods.completeTask(created.id, userId, true);
    expect(completed?.status).toBe('completed');
    expect(completed?.completedAt).toBeInstanceOf(Date);

    const reopened = await methods.completeTask(created.id, userId, false);
    expect(reopened?.status).toBe('open');
    expect(reopened?.completedAt).toBeUndefined();

    await Task.updateOne({ id: created.id }, { $set: { reminderSentAt: new Date() } });
    const until = new Date('2026-12-21T12:00:00.000Z');
    const snoozed = await methods.snoozeTask(created.id, userId, until);
    expect(snoozed?.remindAt).toEqual(until);
    expect(snoozed?.reminderSentAt).toBeUndefined();
  });

  it('claims due reminders once and releases failed claims', async () => {
    const due = await createTask({
      title: 'Due reminder',
      remindAt: new Date('2026-12-21T10:00:00.000Z'),
    });
    await createTask({
      title: 'Future reminder',
      remindAt: new Date('2026-12-22T10:00:00.000Z'),
    });
    await createTask({
      title: 'Completed reminder',
      status: 'completed',
      remindAt: new Date('2026-12-21T09:00:00.000Z'),
    });

    const now = new Date('2026-12-21T11:00:00.000Z');
    const candidates = await methods.getDueReminderTasks(now);
    expect(candidates.map((task) => task.id)).toEqual([due.id]);

    const claimed = await methods.claimTaskReminder(due.id, now);
    expect(claimed?.reminderSentAt).toEqual(now);
    expect(await methods.claimTaskReminder(due.id, now)).toBeNull();
    expect(await methods.getDueReminderTasks(now)).toHaveLength(0);

    await methods.releaseTaskReminder(due.id);
    expect(await methods.getDueReminderTasks(now)).toHaveLength(1);
  });
});

describe('daily brief methods', () => {
  it('upserts preferences and lists only enabled ones', async () => {
    const saved = await methods.upsertDailyBriefPreference(userId, {
      timeOfDay: '07:30',
      timezone: 'Asia/Kolkata',
    });
    expect(saved).toMatchObject({
      enabled: true,
      timeOfDay: '07:30',
      timezone: 'Asia/Kolkata',
      includeTasks: true,
    });

    const updated = await methods.upsertDailyBriefPreference(userId, { enabled: false });
    expect(updated).toMatchObject({ enabled: false, timeOfDay: '07:30' });
    expect(await methods.listEnabledDailyBriefPreferences()).toHaveLength(0);

    await methods.upsertDailyBriefPreference(otherUserId, { enabled: true });
    expect(await methods.listEnabledDailyBriefPreferences()).toHaveLength(1);
  });

  it('creates one brief per user/day idempotently and marks it read', async () => {
    const first = await methods.createDailyBriefIfAbsent({
      user: userId,
      dateKey: '2026-12-21',
      timezone: 'UTC',
      summary: 'First',
      source: 'fallback',
    });
    expect(first.created).toBe(true);

    const second = await methods.createDailyBriefIfAbsent({
      user: userId,
      dateKey: '2026-12-21',
      timezone: 'UTC',
      summary: 'Second',
      source: 'llm',
    });
    expect(second.created).toBe(false);
    expect(second.brief.summary).toBe('First');

    const listed = await methods.listDailyBriefs(userId);
    expect(listed).toHaveLength(1);

    const read = await methods.markDailyBriefRead(userId, first.brief.id);
    expect(read?.readAt).toBeInstanceOf(Date);
    expect(await methods.markDailyBriefRead(otherUserId, first.brief.id)).toBeNull();
  });

  it('cascades user deletion across tasks, briefs and preferences', async () => {
    await createTask();
    await methods.upsertDailyBriefPreference(userId, {});
    await methods.createDailyBriefIfAbsent({
      user: userId,
      dateKey: '2026-12-21',
      timezone: 'UTC',
      summary: 'Brief',
      source: 'fallback',
    });
    await methods.deleteTasksByUser(userId);
    expect(await methods.listTasks(userId)).toHaveLength(0);
    expect(await methods.listDailyBriefs(userId)).toHaveLength(0);
    expect(await methods.getDailyBriefPreference(userId)).toBeNull();
  });
});
