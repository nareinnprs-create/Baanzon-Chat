export type TaskPriority = 'low' | 'medium' | 'high';
export type TaskStatus = 'open' | 'completed';
export type TaskRecurrenceFrequency = 'none' | 'daily' | 'weekly' | 'monthly' | 'custom';

export interface TaskRecurrence {
  frequency: TaskRecurrenceFrequency;
  interval?: number;
  daysOfWeek?: number[];
  dayOfMonth?: number;
  rrule?: string;
}

export interface TaskRecord {
  _id?: unknown;
  id: string;
  user: unknown;
  tenantId?: string;
  title: string;
  notes?: string;
  dueAt?: Date | string;
  remindAt?: Date | string;
  recurrence?: TaskRecurrence;
  priority?: TaskPriority;
  status?: TaskStatus;
  conversationId?: string;
  chatProjectId?: string;
  completedAt?: Date | string;
  reminderSentAt?: Date | string;
  timezone?: string;
  createdAt?: Date | string;
  updatedAt?: Date | string;
}

export interface TaskCreateInput {
  id?: string;
  user: string;
  title: string;
  notes?: string;
  dueAt?: Date;
  remindAt?: Date;
  recurrence: TaskRecurrence;
  priority: TaskPriority;
  status: TaskStatus;
  conversationId?: string;
  chatProjectId?: string;
  completedAt?: Date;
  timezone: string;
}

export interface TaskUpdateInput {
  title?: string;
  notes?: string;
  dueAt?: Date;
  remindAt?: Date;
  recurrence?: TaskRecurrence;
  priority?: TaskPriority;
  status?: TaskStatus;
  conversationId?: string;
  chatProjectId?: string;
  completedAt?: Date;
  timezone?: string;
}

export interface TaskListOptions {
  status?: TaskStatus;
  from?: Date;
  to?: Date;
  limit?: number;
}

export interface DailyBriefPreferenceRecord {
  _id?: unknown;
  user: unknown;
  enabled: boolean;
  timeOfDay: string;
  timezone: string;
  includeTasks: boolean;
  includeNotifications: boolean;
  includeSchedules: boolean;
  lastRunAt?: Date | string;
  createdAt?: Date | string;
  updatedAt?: Date | string;
}

export interface DailyBriefPreferenceInput {
  enabled?: boolean;
  timeOfDay?: string;
  timezone?: string;
  includeTasks?: boolean;
  includeNotifications?: boolean;
  includeSchedules?: boolean;
}

export interface DailyBriefRecord {
  _id?: unknown;
  id: string;
  user: unknown;
  tenantId?: string;
  dateKey: string;
  timezone: string;
  summary: string;
  source: 'llm' | 'fallback';
  data?: Record<string, unknown>;
  readAt?: Date | string | null;
  generatedAt: Date | string;
  createdAt?: Date | string;
  updatedAt?: Date | string;
}

export interface CreateDailyBriefInput {
  user: string;
  tenantId?: string;
  dateKey: string;
  timezone: string;
  summary: string;
  source: 'llm' | 'fallback';
  data?: Record<string, unknown>;
  generatedAt?: Date;
}

/** Structural subset of `@librechat/data-schemas` task methods. */
export interface TaskMethodsLike {
  ensureTaskIndexes?: () => Promise<void>;
  createTask: (input: TaskCreateInput) => Promise<TaskRecord>;
  getTaskById: (id: string, userId: string) => Promise<TaskRecord | null>;
  listTasks: (userId: string, options?: TaskListOptions) => Promise<TaskRecord[]>;
  updateTask: (
    id: string,
    userId: string,
    update: TaskUpdateInput,
    options?: { unset?: Record<string, 1> },
  ) => Promise<TaskRecord | null>;
  deleteTask: (id: string, userId: string) => Promise<boolean>;
  completeTask: (id: string, userId: string, completed: boolean) => Promise<TaskRecord | null>;
  snoozeTask: (id: string, userId: string, until: Date) => Promise<TaskRecord | null>;
  getDueReminderTasks: (now: Date, limit?: number) => Promise<TaskRecord[]>;
  claimTaskReminder: (id: string, now: Date) => Promise<TaskRecord | null>;
  releaseTaskReminder: (id: string) => Promise<void>;
  getDailyBriefPreference: (userId: string) => Promise<DailyBriefPreferenceRecord | null>;
  upsertDailyBriefPreference: (
    userId: string,
    input: DailyBriefPreferenceInput,
  ) => Promise<DailyBriefPreferenceRecord>;
  listEnabledDailyBriefPreferences: (limit?: number) => Promise<DailyBriefPreferenceRecord[]>;
  getDailyBriefByDate: (userId: string, dateKey: string) => Promise<DailyBriefRecord | null>;
  getDailyBriefById: (userId: string, id: string) => Promise<DailyBriefRecord | null>;
  listDailyBriefs: (userId: string, limit?: number) => Promise<DailyBriefRecord[]>;
  createDailyBriefIfAbsent: (
    input: CreateDailyBriefInput,
  ) => Promise<{ brief: DailyBriefRecord; created: boolean }>;
  markDailyBriefRead: (userId: string, id: string) => Promise<DailyBriefRecord | null>;
  deleteTasksByUser?: (userId: string) => Promise<void>;
}

export const DEFAULT_BRIEF_PREFERENCES: DailyBriefPreferenceInput & {
  enabled: boolean;
  timeOfDay: string;
  timezone: string;
  includeTasks: boolean;
  includeNotifications: boolean;
  includeSchedules: boolean;
} = {
  enabled: true,
  timeOfDay: '08:00',
  timezone: 'UTC',
  includeTasks: true,
  includeNotifications: true,
  includeSchedules: true,
};
