import type { DigestNotificationInput, NotificationDigestItem } from '../notifications/digest';
import type { DailyBriefData, DailyBriefSchedule, DailyBriefTask } from './brief';
import type { TaskRecord } from './types';
import { buildDailyBriefData, renderDeterministicBrief } from './brief';
import { buildNotificationDigest } from '../notifications/digest';
import { getLocalMinutesOfDay } from './time';

export interface ProactiveHabit {
  id?: string;
  title: string;
  doneToday?: boolean;
  streak?: number;
}

export interface ProactiveTodaySummary {
  greeting?: string;
  summary?: string;
}

export interface ProactiveBriefInput {
  now: Date;
  timezone: string;
  tasks?: TaskRecord[];
  notifications?: DigestNotificationInput[];
  habits?: ProactiveHabit[];
  today?: ProactiveTodaySummary | null;
  schedules?: DailyBriefSchedule[];
  maxActions?: number;
}

export type ProactiveActionKind =
  | 'overdue_task'
  | 'due_today_task'
  | 'habit'
  | 'notification'
  | 'schedule';

export interface ProactiveNextAction {
  kind: ProactiveActionKind;
  title: string;
  detail?: string;
  link?: string;
}

export interface ProactiveBriefCounts {
  overdueTasks: number;
  dueTodayTasks: number;
  upcomingTasks: number;
  unreadNotifications: number;
  habitsDone: number;
  habitsPending: number;
  schedulesToday: number;
}

export interface ProactiveBriefSections {
  overdueTasks: DailyBriefTask[];
  dueTodayTasks: DailyBriefTask[];
  upcomingTasks: DailyBriefTask[];
  schedulesToday: DailyBriefSchedule[];
  unreadNotifications: NotificationDigestItem[];
  habitsPending: ProactiveHabit[];
  habitsDone: ProactiveHabit[];
}

export interface ProactiveBrief {
  dateKey: string;
  timezone: string;
  generatedAt: string;
  greeting: string;
  summary: string;
  todaySummary?: string;
  counts: ProactiveBriefCounts;
  nextActions: ProactiveNextAction[];
  sections: ProactiveBriefSections;
  text: string;
}

const DEFAULT_MAX_ACTIONS = 5;

function greetingForHour(hour: number): string {
  if (hour >= 5 && hour < 12) {
    return 'Good morning';
  }
  if (hour >= 12 && hour < 17) {
    return 'Good afternoon';
  }
  if (hour >= 17 && hour < 21) {
    return 'Good evening';
  }
  return 'Good night';
}

function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

function taskAction(
  kind: 'overdue_task' | 'due_today_task',
  task: DailyBriefTask,
): ProactiveNextAction {
  const when = task.dueAt != null ? `, due ${task.dueAt}` : '';
  return {
    kind,
    title: task.title,
    detail: `${task.priority}${when}`,
    link: `/tasks?task=${encodeURIComponent(task.id)}`,
  };
}

function normalizeHabits(habits: ProactiveHabit[] | undefined): ProactiveHabit[] {
  if (!Array.isArray(habits)) {
    return [];
  }
  return habits
    .filter(
      (habit) => habit != null && typeof habit.title === 'string' && habit.title.trim() !== '',
    )
    .map((habit) => ({
      ...(habit.id != null ? { id: habit.id } : {}),
      title: habit.title.trim(),
      doneToday: habit.doneToday === true,
      ...(habit.streak != null && Number.isFinite(habit.streak) ? { streak: habit.streak } : {}),
    }));
}

/**
 * Deterministic proactive morning brief: combines open tasks, unread
 * notifications, habits and an optional Today summary into a greeting,
 * counts, ranked next actions and plain text. Same inputs always produce the
 * same output (no LLM, no clock reads beyond `input.now`).
 */
export function buildProactiveBrief(input: ProactiveBriefInput): ProactiveBrief {
  const { now, timezone } = input;
  const rawTasks = input.tasks ?? [];
  const notifications = input.notifications ?? [];
  const unread = notifications.filter((notification) => notification.read !== true);
  const habits = normalizeHabits(input.habits);
  const pendingHabits = habits
    .filter((habit) => habit.doneToday !== true)
    .sort(
      (a, b) =>
        (b.streak ?? 0) - (a.streak ?? 0) ||
        a.title.localeCompare(b.title) ||
        (a.id ?? '').localeCompare(b.id ?? ''),
    );
  const doneHabits = habits.filter((habit) => habit.doneToday === true);

  const briefData = buildDailyBriefData({
    tasks: rawTasks,
    schedules: input.schedules ?? [],
    notifications: unread.map((notification) => ({
      title: notification.title,
      ...(notification.createdAt != null ? { createdAt: notification.createdAt } : {}),
    })),
    now,
    timezone,
  });
  const digest = buildNotificationDigest(unread);

  const counts: ProactiveBriefCounts = {
    overdueTasks: briefData.tasksOverdue.length,
    dueTodayTasks: briefData.tasksDueToday.length,
    upcomingTasks: briefData.tasksUpcoming.length,
    unreadNotifications: digest?.total ?? 0,
    habitsDone: doneHabits.length,
    habitsPending: pendingHabits.length,
    schedulesToday: briefData.schedulesToday.length,
  };

  const hour = Math.floor(getLocalMinutesOfDay(now, timezone) / 60);
  const todayGreeting =
    input.today?.greeting != null && input.today.greeting.trim() !== ''
      ? input.today.greeting.trim()
      : undefined;
  const greeting = todayGreeting ?? greetingForHour(hour);
  const todaySummary =
    input.today?.summary != null && input.today.summary.trim() !== ''
      ? input.today.summary.trim()
      : undefined;

  const parts: string[] = [];
  if (counts.overdueTasks > 0) {
    parts.push(`${plural(counts.overdueTasks, 'task')} overdue`);
  }
  if (counts.dueTodayTasks > 0) {
    parts.push(`${plural(counts.dueTodayTasks, 'task')} due today`);
  }
  if (counts.unreadNotifications > 0) {
    parts.push(`${plural(counts.unreadNotifications, 'unread notification')}`);
  }
  if (counts.habitsPending > 0) {
    parts.push(`${plural(counts.habitsPending, 'habit')} left today`);
  }
  if (counts.schedulesToday > 0) {
    parts.push(`${plural(counts.schedulesToday, 'scheduled chat')} today`);
  }
  const summary =
    parts.length === 0
      ? `${greeting}. You're all clear for today.`
      : `${greeting}. ${parts.join(', ')}.`;

  const actions: ProactiveNextAction[] = [
    ...briefData.tasksOverdue.map((task) => taskAction('overdue_task', task)),
    ...briefData.tasksDueToday.map((task) => taskAction('due_today_task', task)),
    ...pendingHabits.map((habit) => ({
      kind: 'habit' as const,
      title: habit.title,
      ...(habit.streak != null && habit.streak > 0
        ? { detail: plural(habit.streak, 'day') + ' streak' }
        : {}),
      link: '/today',
    })),
    ...(digest?.items ?? []).map((item) => ({
      kind: 'notification' as const,
      title: item.title,
      detail: item.type,
      ...(item.link != null ? { link: item.link } : {}),
    })),
    ...briefData.schedulesToday.map((schedule) => ({
      kind: 'schedule' as const,
      title: schedule.name,
      ...(schedule.nextRunAt != null ? { detail: schedule.nextRunAt } : {}),
    })),
  ];
  const maxActions =
    input.maxActions != null && Number.isFinite(input.maxActions)
      ? Math.max(1, Math.min(20, Math.floor(input.maxActions)))
      : DEFAULT_MAX_ACTIONS;

  let text = renderDeterministicBrief(briefData as DailyBriefData);
  if (habits.length > 0) {
    text += [
      '',
      '### Habits',
      ...pendingHabits.map((habit) => `- [ ] ${habit.title}`),
      ...doneHabits.map((habit) => `- [x] ${habit.title}`),
    ].join('\n');
  }

  return {
    dateKey: briefData.dateKey,
    timezone,
    generatedAt: now.toISOString(),
    greeting,
    summary,
    ...(todaySummary != null ? { todaySummary } : {}),
    counts,
    nextActions: actions.slice(0, maxActions),
    sections: {
      overdueTasks: briefData.tasksOverdue,
      dueTodayTasks: briefData.tasksDueToday,
      upcomingTasks: briefData.tasksUpcoming,
      schedulesToday: briefData.schedulesToday,
      unreadNotifications: digest?.items ?? [],
      habitsPending: pendingHabits,
      habitsDone: doneHabits,
    },
    text,
  };
}
