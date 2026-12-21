import type { Document, Types } from 'mongoose';

export type TaskPriority = 'low' | 'medium' | 'high';
export type TaskStatus = 'open' | 'completed';
export type TaskRecurrenceFrequency = 'none' | 'daily' | 'weekly' | 'monthly' | 'custom';

export interface TaskRecurrence {
  frequency: TaskRecurrenceFrequency;
  /** Every N periods (days/weeks/months). Defaults to 1. */
  interval?: number;
  /** 0 = Sunday .. 6 = Saturday, used by weekly/custom recurrences. */
  daysOfWeek?: number[];
  /** 1..31, used by monthly/custom recurrences. */
  dayOfMonth?: number;
  /** RRULE subset for `frequency: 'custom'`, e.g. `FREQ=WEEKLY;BYDAY=MO,WE`. */
  rrule?: string;
}

export interface ITask {
  _id?: Types.ObjectId;
  id: string;
  user: Types.ObjectId;
  tenantId?: string;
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
  reminderSentAt?: Date;
  timezone: string;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface ITaskDocument extends Omit<ITask, '_id'> {
  _id: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

export type TaskDocument = ITaskDocument & Document;

export interface IDailyBriefPreference {
  _id?: Types.ObjectId;
  user: Types.ObjectId;
  tenantId?: string;
  enabled: boolean;
  /** Local wall-clock time in `HH:MM`. */
  timeOfDay: string;
  timezone: string;
  includeTasks: boolean;
  includeNotifications: boolean;
  includeSchedules: boolean;
  lastRunAt?: Date;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface IDailyBriefPreferenceDocument extends Omit<IDailyBriefPreference, '_id'> {
  _id: Types.ObjectId;
}

export type DailyBriefPreferenceDocument = IDailyBriefPreferenceDocument & Document;

export type DailyBriefSource = 'llm' | 'fallback';

export interface IDailyBrief {
  _id?: Types.ObjectId;
  id: string;
  user: Types.ObjectId;
  tenantId?: string;
  /** User-local calendar day, `YYYY-MM-DD`. */
  dateKey: string;
  timezone: string;
  summary: string;
  source: DailyBriefSource;
  data?: Record<string, unknown>;
  readAt?: Date | null;
  generatedAt: Date;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface IDailyBriefDocument extends Omit<IDailyBrief, '_id'> {
  _id: Types.ObjectId;
}

export type DailyBriefDocument = IDailyBriefDocument & Document;
