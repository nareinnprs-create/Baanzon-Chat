import type { TaskRecord } from './types';
import { buildProactiveBrief } from './proactive';

const NOW = new Date('2026-12-26T02:30:00.000Z'); // 08:00 in Asia/Kolkata
const TZ = 'Asia/Kolkata';

function task(overrides: Partial<TaskRecord>): TaskRecord {
  return {
    id: 'task-1',
    user: 'user-1',
    title: 'Task',
    priority: 'medium',
    status: 'open',
    recurrence: { frequency: 'none' },
    timezone: TZ,
    ...overrides,
  };
}

describe('buildProactiveBrief', () => {
  it('combines tasks, notifications, habits and today summary deterministically', () => {
    const input = {
      now: NOW,
      timezone: TZ,
      today: { summary: 'GST filing is due this week.' },
      tasks: [
        task({
          id: 't-overdue',
          title: 'Pay GST',
          priority: 'high',
          dueAt: new Date('2026-12-25T12:00:00.000Z'),
        }),
        task({
          id: 't-today',
          title: 'Send invoice',
          priority: 'medium',
          dueAt: new Date('2026-12-26T08:00:00.000Z'),
        }),
        task({
          id: 't-upcoming',
          title: 'Plan launch',
          priority: 'low',
          dueAt: new Date('2026-12-28T06:00:00.000Z'),
        }),
        task({ id: 't-done', title: 'Done task', status: 'completed' }),
      ],
      notifications: [
        {
          id: 'n-1',
          type: 'mention',
          title: 'You were mentioned',
          link: '/c/1',
          createdAt: '2026-12-26T01:00:00.000Z',
        },
        {
          id: 'n-2',
          type: 'agent_run',
          title: 'Run finished',
          createdAt: '2026-12-26T02:00:00.000Z',
        },
        { id: 'n-3', type: 'system', title: 'Already read', read: true },
      ],
      habits: [
        { id: 'h-1', title: 'Walk', streak: 3 },
        { id: 'h-2', title: 'Read', streak: 1 },
        { id: 'h-3', title: 'Meditate', doneToday: true },
      ],
      schedules: [
        {
          id: 's-1',
          name: 'Daily standup',
          nextRunAt: '2026-12-26T04:30:00.000Z',
        },
        { id: 's-2', name: 'Tomorrow', nextRunAt: '2026-12-27T04:30:00.000Z' },
      ],
      maxActions: 10,
    };

    const first = buildProactiveBrief(input);
    const second = buildProactiveBrief(input);
    expect(first).toEqual(second);

    expect(first.greeting).toBe('Good morning');
    expect(first.dateKey).toBe('2026-12-26');
    expect(first.todaySummary).toBe('GST filing is due this week.');
    expect(first.counts).toEqual({
      overdueTasks: 1,
      dueTodayTasks: 1,
      upcomingTasks: 1,
      unreadNotifications: 2,
      habitsDone: 1,
      habitsPending: 2,
      schedulesToday: 1,
    });
    expect(first.summary).toBe(
      'Good morning. 1 task overdue, 1 task due today, 2 unread notifications, 2 habits left today, 1 scheduled chat today.',
    );
    expect(first.nextActions.map((action) => `${action.kind}:${action.title}`)).toEqual([
      'overdue_task:Pay GST',
      'due_today_task:Send invoice',
      'habit:Walk',
      'habit:Read',
      'notification:Run finished',
      'notification:You were mentioned',
      'schedule:Daily standup',
    ]);
    expect(first.nextActions[0].link).toBe('/tasks?task=t-overdue');
    expect(first.nextActions[2].detail).toBe('3 days streak');
    expect(first.nextActions[4].link).toBeUndefined();
    expect(first.nextActions[5].link).toBe('/c/1');
    expect(first.text).toContain('### Habits');
    expect(first.text).toContain('- [ ] Walk');
    expect(first.text).toContain('- [x] Meditate');
  });

  it('reports all clear when there is nothing to do', () => {
    const brief = buildProactiveBrief({ now: NOW, timezone: TZ });

    expect(brief.greeting).toBe('Good morning');
    expect(brief.summary).toBe("Good morning. You're all clear for today.");
    expect(brief.nextActions).toEqual([]);
    expect(brief.counts).toEqual({
      overdueTasks: 0,
      dueTodayTasks: 0,
      upcomingTasks: 0,
      unreadNotifications: 0,
      habitsDone: 0,
      habitsPending: 0,
      schedulesToday: 0,
    });
    expect(brief.todaySummary).toBeUndefined();
  });

  it('caps next actions and respects a caller-supplied greeting', () => {
    const tasks = Array.from({ length: 6 }, (_, index) =>
      task({
        id: `t-${index}`,
        title: `Task ${index}`,
        dueAt: new Date('2026-12-25T10:00:00.000Z'),
      }),
    );
    const brief = buildProactiveBrief({
      now: NOW,
      timezone: TZ,
      tasks,
      today: { greeting: 'Namaste' },
      maxActions: 2,
    });

    expect(brief.greeting).toBe('Namaste');
    expect(brief.nextActions).toHaveLength(2);
    expect(brief.nextActions.every((action) => action.kind === 'overdue_task')).toBe(true);
  });
});
