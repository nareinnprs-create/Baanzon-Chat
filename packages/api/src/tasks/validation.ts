import { z } from 'zod';
import type { TaskRecurrence } from './types';
import { validateRecurrence } from './recurrence';
import { isValidTaskTimezone } from './time';

const dateValueSchema = z
  .union([z.string().min(1), z.date()])
  .transform((value) => (value instanceof Date ? value : new Date(value)))
  .refine((value) => !Number.isNaN(value.getTime()), { message: 'Invalid date' });

const nullableDateSchema = dateValueSchema.nullable();

const recurrenceSchema = z
  .object({
    frequency: z.enum(['none', 'daily', 'weekly', 'monthly', 'custom']).default('none'),
    interval: z.number().int().min(1).max(365).optional(),
    daysOfWeek: z.array(z.number().int().min(0).max(6)).max(7).optional(),
    dayOfMonth: z.number().int().min(1).max(31).optional(),
    rrule: z.string().trim().min(1).max(512).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    const error = validateRecurrence(value as TaskRecurrence);
    if (error != null) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: error });
    }
  });

const timezoneSchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .refine(isValidTaskTimezone, { message: 'Invalid IANA timezone' });

export const createTaskPayloadSchema = z
  .object({
    title: z.string().trim().min(1).max(500),
    notes: z.string().trim().max(10000).nullable().optional(),
    dueAt: nullableDateSchema.optional(),
    remindAt: nullableDateSchema.optional(),
    recurrence: recurrenceSchema.optional(),
    priority: z.enum(['low', 'medium', 'high']).optional(),
    status: z.enum(['open', 'completed']).optional(),
    conversationId: z.string().trim().min(1).max(200).nullable().optional(),
    chatProjectId: z.string().trim().min(1).max(200).nullable().optional(),
    timezone: timezoneSchema.optional(),
  })
  .strict();

export const updateTaskPayloadSchema = z
  .object({
    title: z.string().trim().min(1).max(500).optional(),
    notes: z.string().trim().max(10000).nullable().optional(),
    dueAt: nullableDateSchema.optional(),
    remindAt: nullableDateSchema.optional(),
    recurrence: recurrenceSchema.optional(),
    priority: z.enum(['low', 'medium', 'high']).optional(),
    status: z.enum(['open', 'completed']).optional(),
    conversationId: z.string().trim().min(1).max(200).nullable().optional(),
    chatProjectId: z.string().trim().min(1).max(200).nullable().optional(),
    timezone: timezoneSchema.optional(),
  })
  .strict();

export const completeTaskPayloadSchema = z
  .object({
    completed: z.boolean().optional(),
  })
  .strict();

export const snoozeTaskPayloadSchema = z
  .object({
    until: dateValueSchema,
  })
  .strict();

export const dailyBriefPreferenceSchema = z
  .object({
    enabled: z.boolean().optional(),
    timeOfDay: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'timeOfDay must be HH:MM')
      .optional(),
    timezone: timezoneSchema.optional(),
    includeTasks: z.boolean().optional(),
    includeNotifications: z.boolean().optional(),
    includeSchedules: z.boolean().optional(),
  })
  .strict();

export const generateBriefPayloadSchema = z
  .object({
    timezone: timezoneSchema.optional(),
    date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'date must be YYYY-MM-DD')
      .optional(),
  })
  .strict();

export type CreateTaskPayload = z.infer<typeof createTaskPayloadSchema>;
export type UpdateTaskPayload = z.infer<typeof updateTaskPayloadSchema>;
export type DailyBriefPreferencePayload = z.infer<typeof dailyBriefPreferenceSchema>;
export type GenerateBriefPayload = z.infer<typeof generateBriefPayloadSchema>;
