import { logger as defaultLogger } from '@librechat/data-schemas';
import type { TaskMethodsLike } from './types';
import type { TasksService } from './service';
import {
  getLocalDateKey,
  getLocalMinutesOfDay,
  isValidTaskTimezone,
  parseTimeOfDayMinutes,
} from './time';
import { registerShutdownTask } from '~/app/shutdown';

const DEFAULT_TICK_INTERVAL_MS = 60_000;
const REMINDER_BATCH_LIMIT = 100;
const BRIEF_PREFERENCE_BATCH_LIMIT = 200;
const NOTIFICATION_TYPE = 'system' as const;

export interface TaskNotificationInput {
  type: typeof NOTIFICATION_TYPE;
  title: string;
  body?: string;
  link?: string;
  data?: Record<string, unknown>;
}

export interface TaskNotificationsService {
  create: (userId: string, input: TaskNotificationInput) => Promise<unknown>;
  shouldDeliver?: (userId: string, type: string) => Promise<boolean>;
  unreadCount?: (userId: string) => Promise<number>;
}

export interface TaskNotificationHub {
  publish: (userId: string, notification: unknown, unreadCount: number) => void;
}

export interface TaskJobsLogger {
  error: (...args: unknown[]) => void;
  warn: (...args: unknown[]) => void;
  info?: (...args: unknown[]) => void;
  debug?: (...args: unknown[]) => void;
}

export interface TaskDigestDelivery {
  /** Runs one digest delivery pass; returns how many digests were actually sent. */
  runDue: (now: Date) => Promise<{ sent?: number; failed?: number } | void>;
}

export interface TaskJobsDeps {
  methods: TaskMethodsLike;
  service: TasksService;
  notifications?: TaskNotificationsService;
  hub?: TaskNotificationHub;
  digestDelivery?: TaskDigestDelivery;
  now?: () => Date;
  intervalMs?: number;
  logger?: TaskJobsLogger;
  /** Leadership gate; when it resolves false the tick is skipped. Defaults to true. */
  isLeader?: () => Promise<boolean>;
}

export interface TaskTickResult {
  remindersSent: number;
  briefsGenerated: number;
  digestsSent: number;
}

export interface TaskScheduler {
  start: () => void;
  stop: () => void;
  runTick: () => Promise<TaskTickResult>;
  isRunning: () => boolean;
}

function truncate(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

export function createTaskScheduler(deps: TaskJobsDeps): TaskScheduler {
  const now = deps.now ?? (() => new Date());
  const log = deps.logger ?? defaultLogger;
  const intervalMs =
    deps.intervalMs != null && Number.isFinite(deps.intervalMs) && deps.intervalMs > 0
      ? deps.intervalMs
      : DEFAULT_TICK_INTERVAL_MS;

  let started = false;
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  let activePass: Promise<TaskTickResult> | null = null;

  async function isDeliverable(userId: string): Promise<boolean> {
    if (deps.notifications?.shouldDeliver == null) {
      return true;
    }
    try {
      return await deps.notifications.shouldDeliver(userId, NOTIFICATION_TYPE);
    } catch (error) {
      log.warn('[tasks] notification preference check failed:', error);
      return true;
    }
  }

  async function publishNotification(
    userId: string,
    input: TaskNotificationInput,
  ): Promise<boolean> {
    if (deps.notifications == null) {
      return false;
    }
    const notification = await deps.notifications.create(userId, input);
    if (deps.hub != null) {
      try {
        const unreadCount =
          deps.notifications.unreadCount != null ? await deps.notifications.unreadCount(userId) : 0;
        deps.hub.publish(userId, notification, unreadCount);
      } catch (error) {
        log.warn('[tasks] notification stream publish failed:', error);
      }
    }
    return true;
  }

  async function runReminders(current: Date): Promise<number> {
    if (deps.notifications == null) {
      return 0;
    }
    const dueTasks = await deps.methods.getDueReminderTasks(current, REMINDER_BATCH_LIMIT);
    let sent = 0;
    for (const task of dueTasks) {
      const userId = String(task.user);
      try {
        if (!(await isDeliverable(userId))) {
          continue;
        }
        const claimed = await deps.methods.claimTaskReminder(task.id, current);
        if (claimed == null) {
          continue;
        }
        try {
          let body = 'Task reminder';
          if (claimed.notes != null && claimed.notes.length > 0) {
            body = truncate(claimed.notes, 500);
          } else if (claimed.dueAt != null) {
            body = `Due ${new Date(claimed.dueAt).toISOString()}`;
          }
          await publishNotification(userId, {
            type: NOTIFICATION_TYPE,
            title: `Reminder: ${truncate(claimed.title, 200)}`,
            body,
            link: `/tasks?task=${encodeURIComponent(claimed.id)}`,
            data: { kind: 'task_reminder', taskId: claimed.id },
          });
          sent += 1;
        } catch (error) {
          await deps.methods.releaseTaskReminder(claimed.id).catch(() => undefined);
          throw error;
        }
      } catch (error) {
        log.error('[tasks] reminder failed for task', task.id, error);
      }
    }
    return sent;
  }

  async function runDailyBriefs(current: Date): Promise<number> {
    const preferences = await deps.methods.listEnabledDailyBriefPreferences(
      BRIEF_PREFERENCE_BATCH_LIMIT,
    );
    let generated = 0;
    for (const preference of preferences) {
      const userId = String(preference.user);
      try {
        const timezone =
          preference.timezone != null && isValidTaskTimezone(preference.timezone)
            ? preference.timezone
            : 'UTC';
        const localMinutes = getLocalMinutesOfDay(current, timezone);
        const scheduledMinutes = parseTimeOfDayMinutes(preference.timeOfDay ?? '08:00');
        if (localMinutes < scheduledMinutes) {
          continue;
        }
        const dateKey = getLocalDateKey(current, timezone);
        const existing = await deps.methods.getDailyBriefByDate(userId, dateKey);
        if (existing != null) {
          continue;
        }
        const result = await deps.service.generateDailyBrief(userId, { timezone, date: dateKey });
        if (!result.created) {
          continue;
        }
        generated += 1;
        if (deps.notifications != null && (await isDeliverable(userId))) {
          try {
            const firstLine =
              result.brief.summary
                .split('\n')
                .map((line) => line.trim())
                .find((line) => line.length > 0 && !line.startsWith('#')) ?? '';
            await publishNotification(userId, {
              type: NOTIFICATION_TYPE,
              title: 'Your daily brief is ready',
              ...(firstLine.length > 0 && { body: truncate(firstLine, 300) }),
              link: `/tasks?brief=${encodeURIComponent(result.brief.id)}`,
              data: {
                kind: 'daily_brief',
                briefId: result.brief.id,
                dateKey: result.brief.dateKey,
              },
            });
          } catch (error) {
            log.warn('[tasks] daily brief notification failed:', error);
          }
        }
      } catch (error) {
        log.error('[tasks] daily brief failed for user', userId, error);
      }
    }
    return generated;
  }

  async function runDigestDelivery(current: Date): Promise<number> {
    if (deps.digestDelivery == null) {
      return 0;
    }
    try {
      const result = await deps.digestDelivery.runDue(current);
      return result != null && typeof result.sent === 'number' ? result.sent : 0;
    } catch (error) {
      log.error('[tasks] digest delivery pass failed:', error);
      return 0;
    }
  }

  async function executeTick(): Promise<TaskTickResult> {
    if (deps.isLeader != null) {
      let leader = false;
      try {
        leader = await deps.isLeader();
      } catch (error) {
        log.warn('[tasks] leadership check failed:', error);
      }
      if (!leader) {
        return { remindersSent: 0, briefsGenerated: 0, digestsSent: 0 };
      }
    }
    const current = now();
    const [remindersSent, briefsGenerated, digestsSent] = await Promise.all([
      runReminders(current).catch((error) => {
        log.error('[tasks] reminder pass failed:', error);
        return 0;
      }),
      runDailyBriefs(current).catch((error) => {
        log.error('[tasks] daily brief pass failed:', error);
        return 0;
      }),
      runDigestDelivery(current),
    ]);
    return { remindersSent, briefsGenerated, digestsSent };
  }

  function runTick(): Promise<TaskTickResult> {
    if (activePass != null) {
      return activePass;
    }
    activePass = executeTick().finally(() => {
      activePass = null;
    });
    return activePass;
  }

  function scheduleNext(): void {
    if (stopped) {
      return;
    }
    timer = setTimeout(() => {
      void runTick()
        .catch((error) => log.error('[tasks] scheduler tick failed:', error))
        .finally(() => scheduleNext());
    }, intervalMs);
    timer.unref?.();
  }

  function start(): void {
    if (started && !stopped) {
      return;
    }
    started = true;
    stopped = false;
    void runTick()
      .catch((error) => log.error('[tasks] scheduler initial tick failed:', error))
      .finally(() => scheduleNext());
  }

  function stop(): void {
    stopped = true;
    started = false;
    if (timer != null) {
      clearTimeout(timer);
      timer = undefined;
    }
  }

  return {
    start,
    stop,
    runTick,
    isRunning: () => started && !stopped,
  };
}

let activeScheduler: TaskScheduler | null = null;

/**
 * Process-wide idempotent task scheduler entry point. The server calls this once
 * at boot; repeated calls return the already-running scheduler.
 */
export function startTaskScheduler(deps: TaskJobsDeps): TaskScheduler {
  if (activeScheduler != null && activeScheduler.isRunning()) {
    return activeScheduler;
  }
  const scheduler = createTaskScheduler(deps);
  activeScheduler = scheduler;
  registerShutdownTask(
    'task scheduler',
    () => {
      scheduler.stop();
      if (activeScheduler === scheduler) {
        activeScheduler = null;
      }
    },
    { priority: 5 },
  );
  scheduler.start();
  return scheduler;
}

export function __resetActiveTaskSchedulerForTests(): void {
  activeScheduler?.stop();
  activeScheduler = null;
}
