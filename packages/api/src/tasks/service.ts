import { logger } from '@librechat/data-schemas';
import type { DailyBriefPreferenceRecord, DailyBriefRecord, TaskMethodsLike } from './types';
import type { DailyBriefData, DailyBriefNotification, DailyBriefSchedule } from './brief';
import { buildDailyBriefData, renderDeterministicBrief } from './brief';
import { getLocalDateKey, isValidTaskTimezone } from './time';

export const TASKS_DEFAULT_BRIEF_LIMIT = 30;
const MAX_BRIEF_SUMMARY_LENGTH = 18000;

export interface TasksServiceDeps {
  methods: TaskMethodsLike;
  now?: () => Date;
  summarize?: (userId: string, data: DailyBriefData) => Promise<string | null>;
  listSchedules?: (userId: string) => Promise<DailyBriefSchedule[]>;
  listNotifications?: (userId: string) => Promise<DailyBriefNotification[]>;
}

export interface GenerateDailyBriefOptions {
  timezone?: string;
  date?: string;
}

export interface GenerateDailyBriefResult {
  brief: DailyBriefRecord;
  created: boolean;
}

export interface TasksService {
  getPreferences(userId: string): Promise<DailyBriefPreferenceRecord | null>;
  getTimezoneForUser(userId: string, timezone?: string): Promise<string>;
  buildDataForUser(
    userId: string,
    options?: GenerateDailyBriefOptions,
  ): Promise<{ data: DailyBriefData; preference: DailyBriefPreferenceRecord | null }>;
  generateDailyBrief(
    userId: string,
    options?: GenerateDailyBriefOptions,
  ): Promise<GenerateDailyBriefResult>;
}

export function createTasksService(deps: TasksServiceDeps): TasksService {
  const now = deps.now ?? (() => new Date());

  async function getPreferences(userId: string): Promise<DailyBriefPreferenceRecord | null> {
    try {
      return await deps.methods.getDailyBriefPreference(userId);
    } catch (error) {
      logger.warn('[tasks] failed to read daily brief preferences:', error);
      return null;
    }
  }

  async function getTimezoneForUser(userId: string, timezone?: string): Promise<string> {
    if (timezone != null && isValidTaskTimezone(timezone)) {
      return timezone;
    }
    const preference = await getPreferences(userId);
    if (preference?.timezone != null && isValidTaskTimezone(preference.timezone)) {
      return preference.timezone;
    }
    return 'UTC';
  }

  async function buildDataForUser(
    userId: string,
    options?: GenerateDailyBriefOptions,
  ): Promise<{ data: DailyBriefData; preference: DailyBriefPreferenceRecord | null }> {
    const current = now();
    const preference = await getPreferences(userId);
    let timezone = 'UTC';
    if (options?.timezone != null && isValidTaskTimezone(options.timezone)) {
      timezone = options.timezone;
    } else if (preference?.timezone != null && isValidTaskTimezone(preference.timezone)) {
      timezone = preference.timezone;
    }
    const includeTasks = preference?.includeTasks !== false;
    const includeNotifications = preference?.includeNotifications !== false;
    const includeSchedules = preference?.includeSchedules !== false;

    const [tasks, schedules, notifications] = await Promise.all([
      includeTasks ? deps.methods.listTasks(userId, { status: 'open', limit: 500 }) : [],
      includeSchedules && deps.listSchedules != null
        ? deps.listSchedules(userId).catch((error) => {
            logger.warn('[tasks] failed to list schedules for brief:', error);
            return [];
          })
        : [],
      includeNotifications && deps.listNotifications != null
        ? deps.listNotifications(userId).catch((error) => {
            logger.warn('[tasks] failed to list notifications for brief:', error);
            return [];
          })
        : [],
    ]);

    const data = buildDailyBriefData({
      tasks,
      schedules,
      notifications,
      now: current,
      timezone,
      date: options?.date,
      includeTasks,
      includeNotifications,
      includeSchedules,
    });
    return { data, preference };
  }

  async function generateDailyBrief(
    userId: string,
    options?: GenerateDailyBriefOptions,
  ): Promise<GenerateDailyBriefResult> {
    const { data } = await buildDataForUser(userId, options);
    const dateKey = data.dateKey;

    const existing = await deps.methods.getDailyBriefByDate(userId, dateKey);
    if (existing != null) {
      return { brief: existing, created: false };
    }

    let summary = renderDeterministicBrief(data);
    let source: 'llm' | 'fallback' = 'fallback';
    if (deps.summarize != null) {
      try {
        const generated = await deps.summarize(userId, data);
        const trimmed = generated?.trim();
        if (trimmed != null && trimmed.length > 0) {
          summary = trimmed.slice(0, MAX_BRIEF_SUMMARY_LENGTH);
          source = 'llm';
        }
      } catch (error) {
        logger.warn('[tasks] LLM daily brief failed, using fallback:', error);
      }
    }

    return await deps.methods.createDailyBriefIfAbsent({
      user: userId,
      dateKey,
      timezone: data.timezone,
      summary: summary.slice(0, MAX_BRIEF_SUMMARY_LENGTH),
      source,
      data: data as unknown as Record<string, unknown>,
      generatedAt: now(),
    });
  }

  return {
    getPreferences,
    getTimezoneForUser,
    buildDataForUser,
    generateDailyBrief,
  };
}

export function currentLocalDateKey(date: Date, timezone: string): string {
  return getLocalDateKey(date, timezone);
}
