import type { DailyBriefSchedule } from '../../tasks/brief';
import type { ProactiveBrief } from '../../tasks/proactive';
import type { TaskRecord } from '../../tasks/types';
import type { IndiaRecordLike } from './types';
import { buildProactiveBrief } from '../../tasks/proactive';
import { getLocalDateKey } from '../../tasks/time';
import { serializeHabit } from './habits';

export interface TodayDashboardInput {
  date: Date;
  timezone: string;
  tasks?: Array<Record<string, unknown>>;
  studySets?: Array<Record<string, unknown>>;
  habits?: IndiaRecordLike[];
  invoices?: IndiaRecordLike[];
  udhaar?: IndiaRecordLike[];
  expenses?: IndiaRecordLike[];
  documents?: IndiaRecordLike[];
  research?: IndiaRecordLike[];
  reminders?: IndiaRecordLike[];
  notifications?: Array<Record<string, unknown>>;
  schedules?: DailyBriefSchedule[];
}

export interface TodayDashboard {
  dateKey: string;
  timezone: string;
  greeting: string;
  proactive: ProactiveBrief;
  sections: {
    tasks: Record<string, unknown>;
    habits: Record<string, unknown>;
    study: Record<string, unknown>;
    business: Record<string, unknown>;
    research: Record<string, unknown>;
    reminders: Record<string, unknown>;
    notifications: Record<string, unknown>;
  };
  summary: string;
}

function toNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value.replace(/,/g, ''));
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

function toIso(value: unknown): string | null {
  if (value == null) {
    return null;
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  if (typeof value === 'string' || typeof value === 'number') {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }
  return null;
}

function localDateKeyOf(value: unknown, timezone: string): string | null {
  const iso = toIso(value);
  if (!iso) {
    return null;
  }
  try {
    return getLocalDateKey(new Date(iso), timezone);
  } catch {
    return null;
  }
}

export function greetingForLocalHour(hour: number): string {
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

function getLocalHour(date: Date, timezone: string): number {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      hour: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(date);
    const hour = Number.parseInt(parts.find((part) => part.type === 'hour')?.value ?? '0', 10);
    return Number.isFinite(hour) ? hour : 0;
  } catch {
    return 0;
  }
}

function text(value: unknown, fallback = ''): string {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback;
}

export function buildTodayDashboard(input: TodayDashboardInput): TodayDashboard {
  const { date, timezone } = input;
  const dateKey = getLocalDateKey(date, timezone);
  const hour = getLocalHour(date, timezone);
  const greeting = greetingForLocalHour(hour);

  const rawTasks = input.tasks ?? [];
  const taskItems = rawTasks.map((task) => {
    const status = text(task.status, 'open');
    const dueAt = toIso(task.dueAt);
    const dueToday = dueAt != null && localDateKeyOf(dueAt, timezone) === dateKey;
    const completedToday =
      status === 'completed' &&
      task.completedAt != null &&
      localDateKeyOf(task.completedAt, timezone) === dateKey;
    return {
      id: text(task.id),
      title: text(task.title, 'Untitled task'),
      status,
      priority: text(task.priority, 'medium'),
      dueAt,
      dueToday,
      completedToday,
    };
  });
  const openTasks = taskItems.filter((task) => task.status !== 'completed');
  const dueTodayTasks = openTasks.filter((task) => task.dueToday);
  const completedTodayTasks = taskItems.filter((task) => task.completedToday);

  const habitItems = (input.habits ?? []).map((record) => serializeHabit(record, dateKey));
  const habitsDoneToday = habitItems.filter((habit) => habit.doneToday).length;

  const studyItems = (input.studySets ?? []).map((set) => ({
    id: text(set.id),
    title: text(set.title, 'Untitled study set'),
    topic: text(set.topic),
  }));

  const invoiceItems = (input.invoices ?? []).map((record) => {
    const data = record.data ?? {};
    const amount =
      toNumber(data.total) ??
      toNumber(data.totalAmount) ??
      toNumber(data.amount) ??
      toNumber(data.grandTotal) ??
      0;
    const status = text(data.status, 'unpaid');
    const balance =
      toNumber(data.balance) ??
      (status === 'paid'
        ? 0
        : toNumber(data.paid) != null
          ? amount - (toNumber(data.paid) ?? 0)
          : amount);
    return {
      id: record.id,
      invoiceNo: text(data.invoiceNo ?? data.number ?? data.invoiceNumber),
      customer: text(data.customerName ?? data.customer ?? data.client),
      amount: roundMoney(amount),
      status,
      outstanding: roundMoney(Math.max(0, balance)),
    };
  });
  const invoiceOutstanding = roundMoney(
    invoiceItems.reduce((sum, invoice) => sum + invoice.outstanding, 0),
  );

  const udhaarItems = (input.udhaar ?? []).map((record) => {
    const data = record.data ?? {};
    const type = text(data.type, 'credit');
    const amount = toNumber(data.amount) ?? 0;
    return {
      id: record.id,
      type,
      customerId: text(data.customerId),
      amount: roundMoney(amount),
      note: text(data.note),
      dueAt: toIso(data.dueAt),
      signedAmount: roundMoney(type === 'payment' ? -amount : amount),
    };
  });
  const udhaarOutstanding = roundMoney(
    udhaarItems.reduce((sum, entry) => sum + entry.signedAmount, 0),
  );

  let expensesToday = 0;
  let expensesTotal = 0;
  const expenseItems = (input.expenses ?? []).map((record) => {
    const data = record.data ?? {};
    const amount = toNumber(data.amount ?? data.total) ?? 0;
    const dateValue = data.date ?? data.spentAt ?? record.createdAt;
    const expenseDateKey = localDateKeyOf(dateValue, timezone);
    if (expenseDateKey === dateKey) {
      expensesToday += amount;
    }
    expensesTotal += amount;
    return {
      id: record.id,
      amount: roundMoney(amount),
      category: text(data.category, 'general'),
      note: text(data.note ?? data.title),
      date: toIso(dateValue),
    };
  });

  const documentItems = (input.documents ?? []).map((record) => ({
    id: record.id,
    title: text(record.data?.title, 'Document'),
    type: text(record.data?.type, 'other'),
    createdAt: record.createdAt,
  }));

  const researchItems = (input.research ?? []).map((record) => ({
    id: record.id,
    title: text(record.data?.title, 'Untitled paper'),
    status: text(record.data?.status, 'planned'),
  }));

  const reminderItems: Array<Record<string, unknown>> = [];
  for (const task of rawTasks) {
    if (task.status === 'completed' || task.remindAt == null) {
      continue;
    }
    const remindAt = toIso(task.remindAt);
    if (remindAt && localDateKeyOf(remindAt, timezone) === dateKey) {
      reminderItems.push({
        id: `task:${text(task.id)}`,
        title: text(task.title, 'Task reminder'),
        remindAt,
        source: 'task',
      });
    }
  }
  for (const record of input.reminders ?? []) {
    if (record.data?.done === true) {
      continue;
    }
    const dateValue = record.data?.remindAt ?? record.data?.date ?? record.createdAt;
    const reminderKey = localDateKeyOf(dateValue, timezone);
    if (reminderKey === dateKey || reminderKey == null) {
      reminderItems.push({
        id: record.id,
        title: text(record.data?.title, 'Reminder'),
        remindAt: toIso(dateValue),
        source: 'reminder',
      });
    }
  }

  const notificationItems = (input.notifications ?? []).slice(0, 10).map((notification) => ({
    id: text(notification.id ?? notification._id),
    title: text(notification.title, 'Notification'),
    body: text(notification.body ?? notification.message),
    read: notification.read === true,
    createdAt: toIso(notification.createdAt),
  }));
  const unreadNotifications = (input.notifications ?? []).filter(
    (notification) => notification.read !== true,
  ).length;

  const proactiveTasks: TaskRecord[] = taskItems.map((task) => ({
    id: task.id,
    user: '',
    title: task.title,
    status: task.status === 'completed' ? 'completed' : 'open',
    priority: task.priority === 'high' || task.priority === 'low' ? task.priority : 'medium',
    ...(task.dueAt != null ? { dueAt: task.dueAt } : {}),
  }));
  const proactiveNotifications = (input.notifications ?? []).map((notification) => {
    const id = text(notification.id ?? notification._id);
    const link = text(notification.link);
    return {
      ...(id !== '' ? { id } : {}),
      type: text(notification.type, 'system'),
      title: text(notification.title, 'Notification'),
      ...(link !== '' ? { link } : {}),
      read: notification.read === true,
      createdAt: toIso(notification.createdAt),
    };
  });
  const summaryParts = [
    `${openTasks.length} open task${openTasks.length === 1 ? '' : 's'} (${dueTodayTasks.length} due today)`,
    `${habitsDoneToday}/${habitItems.length} habits done`,
    `${studyItems.length} study set${studyItems.length === 1 ? '' : 's'}`,
    `${invoiceItems.length} invoice${invoiceItems.length === 1 ? '' : 's'} (₹${invoiceOutstanding} outstanding)`,
    `${documentItems.length} document${documentItems.length === 1 ? '' : 's'}`,
    `${unreadNotifications} unread notification${unreadNotifications === 1 ? '' : 's'}`,
  ];
  const summary = summaryParts.join(', ') + '.';

  const proactive = buildProactiveBrief({
    now: date,
    timezone,
    tasks: proactiveTasks,
    notifications: proactiveNotifications,
    habits: habitItems.map((habit) => ({
      id: habit.id,
      title: habit.title,
      doneToday: habit.doneToday,
      streak: habit.streak,
    })),
    today: { greeting, summary },
    schedules: input.schedules ?? [],
  });

  return {
    dateKey,
    timezone,
    greeting,
    proactive,
    sections: {
      tasks: {
        total: taskItems.length,
        open: openTasks.length,
        dueToday: dueTodayTasks.length,
        completedToday: completedTodayTasks.length,
        items: taskItems,
      },
      habits: {
        total: habitItems.length,
        completedToday: habitsDoneToday,
        items: habitItems,
      },
      study: {
        totalSets: studyItems.length,
        items: studyItems,
      },
      business: {
        invoices: {
          count: invoiceItems.length,
          outstanding: invoiceOutstanding,
          items: invoiceItems,
        },
        udhaar: {
          count: udhaarItems.length,
          outstanding: udhaarOutstanding,
          items: udhaarItems,
        },
        expenses: {
          count: expenseItems.length,
          today: roundMoney(expensesToday),
          total: roundMoney(expensesTotal),
          items: expenseItems,
        },
      },
      research: {
        count: researchItems.length,
        items: researchItems,
      },
      reminders: {
        count: reminderItems.length,
        items: reminderItems,
      },
      notifications: {
        unread: unreadNotifications,
        items: notificationItems,
      },
    },
    summary,
  };
}
