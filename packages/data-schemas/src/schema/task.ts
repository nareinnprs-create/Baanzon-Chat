import { Schema } from 'mongoose';
import type {
  ITaskDocument,
  IDailyBriefDocument,
  IDailyBriefPreferenceDocument,
} from '~/types/task';

const recurrenceSchema = new Schema(
  {
    frequency: {
      type: String,
      enum: ['none', 'daily', 'weekly', 'monthly', 'custom'],
      default: 'none',
      required: true,
    },
    interval: {
      type: Number,
      min: 1,
      max: 365,
      default: 1,
    },
    daysOfWeek: {
      type: [Number],
      default: undefined,
    },
    dayOfMonth: {
      type: Number,
      min: 1,
      max: 31,
    },
    rrule: {
      type: String,
      maxlength: 512,
    },
  },
  { _id: false },
);

const taskSchema: Schema<ITaskDocument> = new Schema(
  {
    id: {
      type: String,
      required: true,
      index: true,
    },
    user: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    tenantId: {
      type: String,
      index: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 500,
    },
    notes: {
      type: String,
      maxlength: 10000,
    },
    dueAt: {
      type: Date,
    },
    remindAt: {
      type: Date,
    },
    recurrence: {
      type: recurrenceSchema,
      default: () => ({ frequency: 'none' }),
      required: true,
    },
    priority: {
      type: String,
      enum: ['low', 'medium', 'high'],
      default: 'medium',
      required: true,
    },
    status: {
      type: String,
      enum: ['open', 'completed'],
      default: 'open',
      required: true,
    },
    conversationId: {
      type: String,
    },
    chatProjectId: {
      type: String,
    },
    completedAt: {
      type: Date,
    },
    reminderSentAt: {
      type: Date,
    },
    timezone: {
      type: String,
      required: true,
      default: 'UTC',
    },
  },
  {
    timestamps: true,
  },
);

taskSchema.index({ id: 1, tenantId: 1 }, { unique: true });
taskSchema.index({ user: 1, status: 1, dueAt: 1 });
taskSchema.index({ status: 1, remindAt: 1, reminderSentAt: 1 });

const dailyBriefPreferenceSchema: Schema<IDailyBriefPreferenceDocument> = new Schema(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
    },
    tenantId: {
      type: String,
      index: true,
    },
    enabled: {
      type: Boolean,
      default: true,
      required: true,
    },
    timeOfDay: {
      type: String,
      default: '08:00',
      required: true,
    },
    timezone: {
      type: String,
      default: 'UTC',
      required: true,
    },
    includeTasks: {
      type: Boolean,
      default: true,
      required: true,
    },
    includeNotifications: {
      type: Boolean,
      default: true,
      required: true,
    },
    includeSchedules: {
      type: Boolean,
      default: true,
      required: true,
    },
    lastRunAt: {
      type: Date,
    },
  },
  { timestamps: true },
);

const dailyBriefSchema: Schema<IDailyBriefDocument> = new Schema(
  {
    id: {
      type: String,
      required: true,
      index: true,
    },
    user: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    tenantId: {
      type: String,
      index: true,
    },
    dateKey: {
      type: String,
      required: true,
    },
    timezone: {
      type: String,
      required: true,
      default: 'UTC',
    },
    summary: {
      type: String,
      required: true,
      maxlength: 20000,
    },
    source: {
      type: String,
      enum: ['llm', 'fallback'],
      default: 'fallback',
      required: true,
    },
    data: {
      type: Schema.Types.Mixed,
      default: undefined,
    },
    readAt: {
      type: Date,
      default: null,
    },
    generatedAt: {
      type: Date,
      required: true,
    },
  },
  { timestamps: true },
);

dailyBriefSchema.index({ user: 1, dateKey: 1 }, { unique: true });
dailyBriefSchema.index({ user: 1, generatedAt: -1 });

export { dailyBriefSchema, dailyBriefPreferenceSchema };
export default taskSchema;
