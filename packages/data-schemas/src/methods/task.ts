import { randomUUID } from 'node:crypto';
import type { Model, Types } from 'mongoose';
import type {
  ITask,
  ITaskDocument,
  TaskStatus,
  IDailyBrief,
  IDailyBriefDocument,
  IDailyBriefPreference,
  IDailyBriefPreferenceDocument,
} from '~/types/task';
import { isValidObjectIdString } from '~/utils/objectId';
import { createIndexesWithRetry } from '~/utils/retry';

const DEFAULT_LIST_LIMIT = 200;
const MAX_LIST_LIMIT = 500;
const DEFAULT_BRIEF_LIMIT = 30;
const MAX_BRIEF_LIMIT = 100;

const DUPLICATE_KEY = 11000;

function normalizeLimit(limit: number | undefined, fallback: number, max: number): number {
  if (limit == null || !Number.isFinite(limit) || limit <= 0) {
    return fallback;
  }
  return Math.min(Math.floor(limit), max);
}

function isDuplicateKeyError(error: unknown): boolean {
  return (error as { code?: number } | null)?.code === DUPLICATE_KEY;
}

export interface ListTasksOptions {
  status?: TaskStatus;
  from?: Date;
  to?: Date;
  limit?: number;
}

export interface UpdateTaskOptions {
  unset?: Record<string, 1>;
}

export interface CreateDailyBriefInput {
  user: string | Types.ObjectId;
  tenantId?: string;
  dateKey: string;
  timezone: string;
  summary: string;
  source: 'llm' | 'fallback';
  data?: Record<string, unknown>;
  generatedAt?: Date;
}

export interface UpsertDailyBriefPreferenceInput {
  enabled?: boolean;
  timeOfDay?: string;
  timezone?: string;
  includeTasks?: boolean;
  includeNotifications?: boolean;
  includeSchedules?: boolean;
}

export interface TaskMethods {
  ensureTaskIndexes(): Promise<void>;
  createTask(input: Partial<ITask> & { user: string | Types.ObjectId }): Promise<ITask>;
  getTaskById(id: string, userId: string): Promise<ITask | null>;
  listTasks(userId: string, options?: ListTasksOptions): Promise<ITask[]>;
  updateTask(
    id: string,
    userId: string,
    update: Partial<ITask>,
    options?: UpdateTaskOptions,
  ): Promise<ITask | null>;
  deleteTask(id: string, userId: string): Promise<boolean>;
  completeTask(id: string, userId: string, completed: boolean): Promise<ITask | null>;
  snoozeTask(id: string, userId: string, until: Date): Promise<ITask | null>;
  getDueReminderTasks(now: Date, limit?: number): Promise<ITask[]>;
  claimTaskReminder(id: string, now: Date): Promise<ITask | null>;
  releaseTaskReminder(id: string): Promise<void>;
  getDailyBriefPreference(userId: string): Promise<IDailyBriefPreference | null>;
  upsertDailyBriefPreference(
    userId: string,
    input: UpsertDailyBriefPreferenceInput,
  ): Promise<IDailyBriefPreference>;
  listEnabledDailyBriefPreferences(limit?: number): Promise<IDailyBriefPreference[]>;
  getDailyBriefByDate(userId: string, dateKey: string): Promise<IDailyBrief | null>;
  getDailyBriefById(userId: string, id: string): Promise<IDailyBrief | null>;
  listDailyBriefs(userId: string, limit?: number): Promise<IDailyBrief[]>;
  createDailyBriefIfAbsent(
    input: CreateDailyBriefInput,
  ): Promise<{ brief: IDailyBrief; created: boolean }>;
  markDailyBriefRead(userId: string, id: string): Promise<IDailyBrief | null>;
  deleteTasksByUser(userId: string | Types.ObjectId): Promise<void>;
}

export function createTaskMethods(mongoose: typeof import('mongoose')): TaskMethods {
  const Task = () => mongoose.models.Task as Model<ITaskDocument>;
  const DailyBrief = () => mongoose.models.DailyBrief as Model<IDailyBriefDocument>;
  const DailyBriefPreference = () =>
    mongoose.models.DailyBriefPreference as Model<IDailyBriefPreferenceDocument>;

  async function ensureTaskIndexes(): Promise<void> {
    await createIndexesWithRetry(Task());
    await createIndexesWithRetry(DailyBrief());
    await createIndexesWithRetry(DailyBriefPreference());
  }

  async function createTask(
    input: Partial<ITask> & { user: string | Types.ObjectId },
  ): Promise<ITask> {
    const doc = await Task().create({
      ...input,
      id: input.id ?? randomUUID(),
    });
    return doc.toObject() as ITask;
  }

  async function getTaskById(id: string, userId: string): Promise<ITask | null> {
    if (!isValidObjectIdString(userId)) {
      return null;
    }
    return await Task().findOne({ id, user: userId }).lean<ITask>();
  }

  async function listTasks(userId: string, options?: ListTasksOptions): Promise<ITask[]> {
    if (!isValidObjectIdString(userId)) {
      return [];
    }
    const filter: Record<string, unknown> = { user: userId };
    if (options?.status != null) {
      filter.status = options.status;
    }
    if (options?.from != null || options?.to != null) {
      filter.dueAt = {
        ...(options.from != null ? { $gte: options.from } : {}),
        ...(options.to != null ? { $lte: options.to } : {}),
      };
    }
    return await Task()
      .find(filter)
      .sort({ status: 1, dueAt: 1, createdAt: 1 })
      .limit(normalizeLimit(options?.limit, DEFAULT_LIST_LIMIT, MAX_LIST_LIMIT))
      .lean<ITask[]>();
  }

  async function updateTask(
    id: string,
    userId: string,
    update: Partial<ITask>,
    options?: UpdateTaskOptions,
  ): Promise<ITask | null> {
    if (!isValidObjectIdString(userId)) {
      return null;
    }
    const unset = options?.unset;
    const hasSet = Object.keys(update).length > 0;
    if (!hasSet && (unset == null || Object.keys(unset).length === 0)) {
      return await getTaskById(id, userId);
    }
    const updateDoc: Record<string, unknown> = {};
    if (hasSet) {
      updateDoc.$set = update;
    }
    if (unset != null && Object.keys(unset).length > 0) {
      updateDoc.$unset = unset;
    }
    return await Task()
      .findOneAndUpdate({ id, user: userId }, updateDoc, { new: true })
      .lean<ITask>();
  }

  async function deleteTask(id: string, userId: string): Promise<boolean> {
    if (!isValidObjectIdString(userId)) {
      return false;
    }
    const result = await Task().deleteOne({ id, user: userId });
    return (result.deletedCount ?? 0) > 0;
  }

  async function completeTask(
    id: string,
    userId: string,
    completed: boolean,
  ): Promise<ITask | null> {
    if (!isValidObjectIdString(userId)) {
      return null;
    }
    const update = completed
      ? { $set: { status: 'completed' as const, completedAt: new Date() } }
      : { $set: { status: 'open' as const }, $unset: { completedAt: 1 as const } };
    return await Task().findOneAndUpdate({ id, user: userId }, update, { new: true }).lean<ITask>();
  }

  async function snoozeTask(id: string, userId: string, until: Date): Promise<ITask | null> {
    if (!isValidObjectIdString(userId)) {
      return null;
    }
    return await Task()
      .findOneAndUpdate(
        { id, user: userId },
        { $set: { remindAt: until }, $unset: { reminderSentAt: 1 as const } },
        { new: true },
      )
      .lean<ITask>();
  }

  async function getDueReminderTasks(now: Date, limit?: number): Promise<ITask[]> {
    return await Task()
      .find({
        status: 'open',
        remindAt: { $lte: now },
        $or: [{ reminderSentAt: { $exists: false } }, { reminderSentAt: null }],
      })
      .sort({ remindAt: 1 })
      .limit(normalizeLimit(limit, 100, 500))
      .lean<ITask[]>();
  }

  async function claimTaskReminder(id: string, now: Date): Promise<ITask | null> {
    return await Task()
      .findOneAndUpdate(
        {
          id,
          status: 'open',
          remindAt: { $lte: now },
          $or: [{ reminderSentAt: { $exists: false } }, { reminderSentAt: null }],
        },
        { $set: { reminderSentAt: now } },
        { new: true },
      )
      .lean<ITask>();
  }

  async function releaseTaskReminder(id: string): Promise<void> {
    await Task().updateOne({ id }, { $unset: { reminderSentAt: 1 } });
  }

  async function getDailyBriefPreference(userId: string): Promise<IDailyBriefPreference | null> {
    if (!isValidObjectIdString(userId)) {
      return null;
    }
    return await DailyBriefPreference().findOne({ user: userId }).lean<IDailyBriefPreference>();
  }

  async function upsertDailyBriefPreference(
    userId: string,
    input: UpsertDailyBriefPreferenceInput,
  ): Promise<IDailyBriefPreference> {
    if (!isValidObjectIdString(userId)) {
      throw new Error('Invalid user id');
    }
    const set = Object.fromEntries(
      Object.entries(input).filter(([, value]) => value !== undefined),
    );
    const defaults: Record<string, unknown> = {
      enabled: true,
      timeOfDay: '08:00',
      timezone: 'UTC',
      includeTasks: true,
      includeNotifications: true,
      includeSchedules: true,
    };
    const setOnInsert: Record<string, unknown> = { user: userId };
    for (const [key, value] of Object.entries(defaults)) {
      if (!(key in set)) {
        setOnInsert[key] = value;
      }
    }
    const update: Record<string, unknown> = { $setOnInsert: setOnInsert };
    if (Object.keys(set).length > 0) {
      update.$set = set;
    }
    const doc = await DailyBriefPreference()
      .findOneAndUpdate({ user: userId }, update, { upsert: true, new: true })
      .lean<IDailyBriefPreference>();
    if (doc == null) {
      throw new Error('Failed to save daily brief preferences');
    }
    return doc;
  }

  async function listEnabledDailyBriefPreferences(
    limit?: number,
  ): Promise<IDailyBriefPreference[]> {
    return await DailyBriefPreference()
      .find({ enabled: true })
      .sort({ updatedAt: 1 })
      .limit(normalizeLimit(limit, 200, 1000))
      .lean<IDailyBriefPreference[]>();
  }

  async function getDailyBriefByDate(userId: string, dateKey: string): Promise<IDailyBrief | null> {
    if (!isValidObjectIdString(userId)) {
      return null;
    }
    return await DailyBrief().findOne({ user: userId, dateKey }).lean<IDailyBrief>();
  }

  async function getDailyBriefById(userId: string, id: string): Promise<IDailyBrief | null> {
    if (!isValidObjectIdString(userId)) {
      return null;
    }
    return await DailyBrief().findOne({ id, user: userId }).lean<IDailyBrief>();
  }

  async function listDailyBriefs(userId: string, limit?: number): Promise<IDailyBrief[]> {
    if (!isValidObjectIdString(userId)) {
      return [];
    }
    return await DailyBrief()
      .find({ user: userId })
      .sort({ dateKey: -1, generatedAt: -1 })
      .limit(normalizeLimit(limit, DEFAULT_BRIEF_LIMIT, MAX_BRIEF_LIMIT))
      .lean<IDailyBrief[]>();
  }

  async function createDailyBriefIfAbsent(
    input: CreateDailyBriefInput,
  ): Promise<{ brief: IDailyBrief; created: boolean }> {
    const userId = String(input.user);
    const existing = await getDailyBriefByDate(userId, input.dateKey);
    if (existing != null) {
      return { brief: existing, created: false };
    }
    try {
      const doc = await DailyBrief().create({
        id: randomUUID(),
        user: input.user,
        tenantId: input.tenantId,
        dateKey: input.dateKey,
        timezone: input.timezone,
        summary: input.summary,
        source: input.source,
        data: input.data,
        generatedAt: input.generatedAt ?? new Date(),
        readAt: null,
      });
      return { brief: doc.toObject() as IDailyBrief, created: true };
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        const raced = await getDailyBriefByDate(userId, input.dateKey);
        if (raced != null) {
          return { brief: raced, created: false };
        }
      }
      throw error;
    }
  }

  async function markDailyBriefRead(userId: string, id: string): Promise<IDailyBrief | null> {
    if (!isValidObjectIdString(userId)) {
      return null;
    }
    return await DailyBrief()
      .findOneAndUpdate({ id, user: userId }, { $set: { readAt: new Date() } }, { new: true })
      .lean<IDailyBrief>();
  }

  async function deleteTasksByUser(userId: string | Types.ObjectId): Promise<void> {
    await DailyBrief().deleteMany({ user: userId });
    await DailyBriefPreference().deleteMany({ user: userId });
    await Task().deleteMany({ user: userId });
  }

  return {
    ensureTaskIndexes,
    createTask,
    getTaskById,
    listTasks,
    updateTask,
    deleteTask,
    completeTask,
    snoozeTask,
    getDueReminderTasks,
    claimTaskReminder,
    releaseTaskReminder,
    getDailyBriefPreference,
    upsertDailyBriefPreference,
    listEnabledDailyBriefPreferences,
    getDailyBriefByDate,
    getDailyBriefById,
    listDailyBriefs,
    createDailyBriefIfAbsent,
    markDailyBriefRead,
    deleteTasksByUser,
  };
}
