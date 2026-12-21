import type { TaskRecord } from './types';
import { getLocalDayBounds } from './time';

export interface DailyBriefTask {
  id: string;
  title: string;
  priority: string;
  dueAt?: string;
  remindAt?: string;
}

export interface DailyBriefSchedule {
  id?: string;
  name: string;
  nextRunAt?: string;
  enabled?: boolean;
}

export interface DailyBriefNotification {
  title: string;
  createdAt?: string;
}

export interface DailyBriefData {
  dateKey: string;
  timezone: string;
  generatedAt: string;
  tasksDueToday: DailyBriefTask[];
  tasksOverdue: DailyBriefTask[];
  tasksUpcoming: DailyBriefTask[];
  schedulesToday: DailyBriefSchedule[];
  notifications: DailyBriefNotification[];
}

const MAX_ITEMS_PER_SECTION = 20;

function toIso(value: Date | string | undefined): string | undefined {
  if (value == null) {
    return undefined;
  }
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

function toDate(value: Date | string | undefined): Date | undefined {
  if (value == null) {
    return undefined;
  }
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

function priorityRank(priority: string | undefined): number {
  if (priority === 'high') {
    return 0;
  }
  if (priority === 'low') {
    return 2;
  }
  return 1;
}

function toBriefTask(task: TaskRecord): DailyBriefTask {
  return {
    id: task.id,
    title: task.title,
    priority: task.priority ?? 'medium',
    ...(toIso(task.dueAt) != null && { dueAt: toIso(task.dueAt) }),
    ...(toIso(task.remindAt) != null && { remindAt: toIso(task.remindAt) }),
  };
}

function sortTasks(tasks: DailyBriefTask[]): DailyBriefTask[] {
  return tasks.sort((a, b) => {
    const dueDiff = (a.dueAt ?? '').localeCompare(b.dueAt ?? '');
    if (dueDiff !== 0) {
      return dueDiff;
    }
    return priorityRank(a.priority) - priorityRank(b.priority);
  });
}

export function buildDailyBriefData(params: {
  tasks: TaskRecord[];
  schedules?: DailyBriefSchedule[];
  notifications?: DailyBriefNotification[];
  now: Date;
  timezone: string;
  date?: string;
  includeTasks?: boolean;
  includeNotifications?: boolean;
  includeSchedules?: boolean;
}): DailyBriefData {
  const {
    tasks,
    schedules = [],
    notifications = [],
    now,
    timezone,
    includeTasks = true,
    includeNotifications = true,
    includeSchedules = true,
  } = params;
  const bounds = getLocalDayBounds(now, timezone);
  const upcomingEnd = new Date(bounds.end.getTime() + 7 * 86_400_000);

  const dueToday: DailyBriefTask[] = [];
  const overdue: DailyBriefTask[] = [];
  const upcoming: DailyBriefTask[] = [];

  if (includeTasks) {
    for (const task of tasks) {
      if ((task.status ?? 'open') !== 'open') {
        continue;
      }
      const due = toDate(task.dueAt);
      if (due == null) {
        continue;
      }
      if (due.getTime() < bounds.start.getTime()) {
        overdue.push(toBriefTask(task));
      } else if (due.getTime() < bounds.end.getTime()) {
        dueToday.push(toBriefTask(task));
      } else if (due.getTime() <= upcomingEnd.getTime()) {
        upcoming.push(toBriefTask(task));
      }
    }
  }

  const schedulesToday = includeSchedules
    ? schedules
        .filter((schedule) => {
          if (schedule.enabled === false) {
            return false;
          }
          const next = toDate(schedule.nextRunAt);
          if (next == null) {
            return false;
          }
          return next.getTime() >= bounds.start.getTime() && next.getTime() < bounds.end.getTime();
        })
        .slice(0, MAX_ITEMS_PER_SECTION)
    : [];

  const briefNotifications = includeNotifications
    ? notifications.slice(0, MAX_ITEMS_PER_SECTION)
    : [];

  return {
    dateKey: params.date ?? bounds.dateKey,
    timezone,
    generatedAt: now.toISOString(),
    tasksDueToday: sortTasks(dueToday).slice(0, MAX_ITEMS_PER_SECTION),
    tasksOverdue: sortTasks(overdue).slice(0, MAX_ITEMS_PER_SECTION),
    tasksUpcoming: sortTasks(upcoming).slice(0, MAX_ITEMS_PER_SECTION),
    schedulesToday,
    notifications: briefNotifications,
  };
}

function formatTime(iso: string | undefined, timezone: string): string {
  if (iso == null) {
    return '';
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      hour: 'numeric',
      minute: '2-digit',
    }).format(date);
  } catch {
    return date.toISOString().slice(11, 16);
  }
}

export function renderDeterministicBrief(data: DailyBriefData): string {
  const lines: string[] = [`## Daily brief — ${data.dateKey}`];
  const totalTasks =
    data.tasksOverdue.length + data.tasksDueToday.length + data.tasksUpcoming.length;

  if (totalTasks === 0 && data.schedulesToday.length === 0 && data.notifications.length === 0) {
    lines.push('', "Nothing due today. You're all clear.");
    return lines.join('\n');
  }

  lines.push(
    '',
    `You have ${data.tasksDueToday.length} task(s) due today, ${data.tasksOverdue.length} overdue, and ${data.tasksUpcoming.length} coming up this week.`,
  );

  if (data.tasksOverdue.length > 0) {
    lines.push('', '### Overdue');
    for (const task of data.tasksOverdue) {
      lines.push(
        `- [ ] ${task.title} (${task.priority}, due ${formatTime(task.dueAt, data.timezone)})`,
      );
    }
  }
  if (data.tasksDueToday.length > 0) {
    lines.push('', '### Due today');
    for (const task of data.tasksDueToday) {
      lines.push(
        `- [ ] ${task.title} (${task.priority}, ${formatTime(task.dueAt, data.timezone)})`,
      );
    }
  }
  if (data.tasksUpcoming.length > 0) {
    lines.push('', '### Coming up');
    for (const task of data.tasksUpcoming) {
      lines.push(
        `- [ ] ${task.title} (${task.priority}, ${formatTime(task.dueAt, data.timezone)})`,
      );
    }
  }
  if (data.schedulesToday.length > 0) {
    lines.push('', '### Scheduled chats');
    for (const schedule of data.schedulesToday) {
      const at = formatTime(schedule.nextRunAt, data.timezone);
      lines.push(at.length > 0 ? `- ${schedule.name} at ${at}` : `- ${schedule.name}`);
    }
  }
  if (data.notifications.length > 0) {
    lines.push('', '### Notifications');
    for (const notification of data.notifications) {
      lines.push(`- ${notification.title}`);
    }
  }
  return lines.join('\n');
}

export function buildBriefSummaryPrompt(data: DailyBriefData): {
  system: string;
  user: string;
} {
  return {
    system:
      'You write a concise daily brief for a busy user from their tasks, scheduled chats, and unread notifications. ' +
      'Use short Markdown sections (Overview, Priorities, Coming up) and at most 150 words. ' +
      'Be factual: only mention items present in the JSON data. Do not invent tasks, times, or events. ' +
      'Return only the brief with no preamble.',
    user: JSON.stringify({
      date: data.dateKey,
      timezone: data.timezone,
      overdue: data.tasksOverdue,
      dueToday: data.tasksDueToday,
      upcoming: data.tasksUpcoming,
      scheduledChats: data.schedulesToday,
      notifications: data.notifications,
    }),
  };
}
