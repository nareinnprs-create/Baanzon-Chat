import type { IndiaRecordLike } from './types';
import { buildTodayDashboard, greetingForLocalHour } from './today';

const FIXED_DATE = new Date('2026-12-22T03:30:00.000Z'); // 09:00 IST

function record(
  id: string,
  data: Record<string, unknown>,
  createdAt = '2026-12-22T02:00:00.000Z',
): IndiaRecordLike {
  return {
    id,
    data,
    createdAt,
    updatedAt: createdAt,
  };
}

describe('India core today dashboard', () => {
  it('computes local dateKey, timezone and greeting', () => {
    const dashboard = buildTodayDashboard({ date: FIXED_DATE, timezone: 'Asia/Kolkata' });
    expect(dashboard.dateKey).toBe('2026-12-22');
    expect(dashboard.timezone).toBe('Asia/Kolkata');
    expect(dashboard.greeting).toBe('Good morning');
    expect(greetingForLocalHour(9)).toBe('Good morning');
    expect(greetingForLocalHour(14)).toBe('Good afternoon');
    expect(greetingForLocalHour(19)).toBe('Good evening');
    expect(greetingForLocalHour(23)).toBe('Good night');
  });

  it('aggregates tasks, habits, study, business, documents, reminders and notifications', () => {
    const dashboard = buildTodayDashboard({
      date: FIXED_DATE,
      timezone: 'Asia/Kolkata',
      tasks: [
        {
          id: 't1',
          title: 'Pay GST',
          status: 'open',
          priority: 'high',
          dueAt: '2026-12-22T10:00:00.000Z',
          remindAt: '2026-12-22T04:00:00.000Z',
        },
        { id: 't2', title: 'Old task', status: 'open', dueAt: '2026-12-20T10:00:00.000Z' },
        {
          id: 't3',
          title: 'Finished',
          status: 'completed',
          completedAt: '2026-12-22T02:30:00.000Z',
        },
      ],
      studySets: [{ id: 's1', title: 'Physics', topic: 'Optics' }],
      habits: [
        record('h1', {
          title: 'Read',
          cadence: 'daily',
          targetPerWeek: 7,
          checkins: ['2026-12-21', '2026-12-22'],
        }),
      ],
      invoices: [
        record('i1', { invoiceNo: 'INV-1', customerName: 'Ravi', total: 1000, status: 'unpaid' }),
        record('i2', { invoiceNo: 'INV-2', total: 500, status: 'paid' }),
      ],
      udhaar: [
        record('u1', { customerId: 'c1', type: 'credit', amount: 500, note: 'Rice' }),
        record('u2', { customerId: 'c1', type: 'payment', amount: 200 }),
      ],
      expenses: [
        record('e1', { amount: 100, category: 'travel', note: 'Auto' }),
        record('e2', { amount: 50, category: 'food' }, '2026-12-20T02:00:00.000Z'),
      ],
      documents: [record('d1', { title: 'aadhaar.jpg', type: 'aadhaar' })],
      research: [record('r1', { title: 'Paper A', status: 'drafting' })],
      reminders: [record('rem1', { title: 'Call CA', date: '2026-12-22' })],
      notifications: [
        {
          id: 'n1',
          type: 'system',
          title: 'Welcome',
          body: 'Hi',
          read: false,
          createdAt: '2026-12-22T01:00:00.000Z',
        },
        { id: 'n2', type: 'system', title: 'Read one', body: 'Done', read: true },
      ],
      schedules: [
        { id: 's1', name: 'Daily standup', nextRunAt: '2026-12-22T04:30:00.000Z' },
        { id: 's2', name: 'Tomorrow', nextRunAt: '2026-12-23T04:30:00.000Z' },
      ],
    });

    expect(dashboard.sections.tasks).toMatchObject({
      total: 3,
      open: 2,
      dueToday: 1,
      completedToday: 1,
    });
    expect(
      (dashboard.sections.habits as { items: Array<Record<string, unknown>> }).items[0],
    ).toMatchObject({
      id: 'h1',
      streak: 2,
      doneToday: true,
    });
    expect(dashboard.sections.study).toMatchObject({
      totalSets: 1,
      items: [{ id: 's1', title: 'Physics', topic: 'Optics' }],
    });
    const business = dashboard.sections.business as {
      invoices: { count: number; outstanding: number };
      udhaar: { count: number; outstanding: number };
      expenses: { today: number; total: number };
    };
    expect(business.invoices).toMatchObject({ count: 2, outstanding: 1000 });
    expect(business.udhaar).toMatchObject({ count: 2, outstanding: 300 });
    expect(business.expenses).toMatchObject({ today: 100, total: 150 });
    expect(dashboard.sections.research).toMatchObject({ count: 1 });
    expect(
      (dashboard.sections.reminders as { items: Array<Record<string, unknown>> }).items,
    ).toHaveLength(2);
    expect(dashboard.sections.notifications).toMatchObject({ unread: 1 });
    expect(dashboard.summary).toContain('2 open tasks (1 due today)');
    expect(dashboard.summary).toContain('1/1 habits done');
    expect(dashboard.summary).toContain('₹1000 outstanding');

    expect(dashboard.proactive).toMatchObject({
      dateKey: '2026-12-22',
      timezone: 'Asia/Kolkata',
      greeting: 'Good morning',
      counts: {
        overdueTasks: 1,
        dueTodayTasks: 1,
        upcomingTasks: 0,
        unreadNotifications: 1,
        habitsDone: 1,
        habitsPending: 0,
        schedulesToday: 1,
      },
    });
    expect(dashboard.proactive.summary).toContain('1 task overdue');
    expect(dashboard.proactive.summary).toContain('1 task due today');
    expect(dashboard.proactive.summary).toContain('1 unread notification');
    expect(dashboard.proactive.summary).toContain('1 scheduled chat today');
    expect(dashboard.proactive.nextActions.map((action) => action.title)).toEqual(
      expect.arrayContaining(['Old task', 'Pay GST', 'Welcome', 'Daily standup']),
    );
    expect(dashboard.proactive.nextActions[0]).toMatchObject({
      kind: 'overdue_task',
      title: 'Old task',
      link: '/tasks?task=t2',
    });
    expect(dashboard.proactive.text).toContain('### Due today');
    expect(dashboard.proactive.todaySummary).toBe(dashboard.summary);
    expect(dashboard.proactive.greeting).toBe(dashboard.greeting);
    expect(dashboard.proactive.text).toContain('- [x] Read');
  });

  it('tolerates an empty or partial database', () => {
    const dashboard = buildTodayDashboard({
      date: FIXED_DATE,
      timezone: 'Asia/Kolkata',
      tasks: [],
      studySets: [],
      habits: [],
      invoices: [],
      udhaar: [],
      expenses: [],
      documents: [],
      research: [],
      reminders: [],
      notifications: [],
    });
    expect(dashboard.sections.tasks).toMatchObject({ total: 0, open: 0, dueToday: 0 });
    expect(dashboard.sections.habits).toMatchObject({ total: 0, completedToday: 0 });
    expect(dashboard.sections.study).toMatchObject({ totalSets: 0 });
    expect(dashboard.summary).toContain('0 open tasks (0 due today)');
    expect(dashboard.summary).toContain('0 unread notifications');
    expect(dashboard.proactive.summary).toBe("Good morning. You're all clear for today.");
    expect(dashboard.proactive.nextActions).toEqual([]);
  });
});
