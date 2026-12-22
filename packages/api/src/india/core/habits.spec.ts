import {
  applyHabitCheckin,
  computeHabitStreak,
  normalizeHabitInput,
  serializeHabit,
  weekStartDateKey,
} from './habits';

describe('India core habits', () => {
  it('normalizes habit input with cadence-aware defaults', () => {
    expect(normalizeHabitInput({ title: '  Drink water ', cadence: 'daily' })).toEqual({
      title: 'Drink water',
      cadence: 'daily',
      targetPerWeek: 7,
    });
    expect(normalizeHabitInput({ title: 'Gym', cadence: 'weekly' }).targetPerWeek).toBe(1);
    expect(normalizeHabitInput({ title: 'Revision', cadence: 'custom', targetPerWeek: 4 })).toEqual(
      { title: 'Revision', cadence: 'custom', targetPerWeek: 4 },
    );
    expect(() => normalizeHabitInput({ title: '' })).toThrow(/title is required/);
    expect(() => normalizeHabitInput({ title: 'X', cadence: 'yearly' })).toThrow(/cadence/);
    expect(() => normalizeHabitInput({ title: 'X', cadence: 'daily', targetPerWeek: 9 })).toThrow(
      /targetPerWeek/,
    );
  });

  it('computes daily streaks with today or yesterday grace', () => {
    const checkins = ['2026-12-20', '2026-12-21', '2026-12-22'];
    expect(computeHabitStreak(checkins, '2026-12-22')).toBe(3);
    expect(computeHabitStreak(['2026-12-20', '2026-12-21'], '2026-12-22')).toBe(2);
    expect(computeHabitStreak(['2026-12-19', '2026-12-21'], '2026-12-22')).toBe(1);
    expect(computeHabitStreak(['2026-12-20'], '2026-12-22')).toBe(0);
    expect(computeHabitStreak([], '2026-12-22')).toBe(0);
    expect(computeHabitStreak(['not-a-date', '2026-12-22'], '2026-12-22')).toBe(1);
  });

  it('computes weekly streaks against the target per week', () => {
    expect(weekStartDateKey('2026-12-22')).toBe('2026-12-21');
    const checkins = ['2026-12-21', '2026-12-22', '2026-12-14', '2026-12-15', '2026-12-07'];
    expect(computeHabitStreak(checkins, '2026-12-22', 'weekly', 2)).toBe(2);
    expect(computeHabitStreak(checkins, '2026-12-22', 'weekly', 1)).toBe(3);
  });

  it('checks in idempotently and serializes habit state', () => {
    const first = applyHabitCheckin(
      { title: 'Read', cadence: 'daily', targetPerWeek: 7, checkins: ['2026-12-21'] },
      '2026-12-22',
    );
    expect(first.checkins).toEqual(['2026-12-21', '2026-12-22']);
    expect(first.streak).toBe(2);
    expect(first.lastCheckinDate).toBe('2026-12-22');

    const again = applyHabitCheckin(first, '2026-12-22');
    expect(again.checkins).toEqual(['2026-12-21', '2026-12-22']);
    expect(() => applyHabitCheckin(first, '22-12-2026')).toThrow(/Invalid check-in/);

    const habit = serializeHabit(
      {
        id: 'habit-1',
        data: {
          title: 'Read',
          cadence: 'daily',
          targetPerWeek: 7,
          checkins: ['2026-12-21', '2026-12-22'],
        },
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-22T00:00:00.000Z',
      },
      '2026-12-22',
    );
    expect(habit).toMatchObject({
      id: 'habit-1',
      title: 'Read',
      cadence: 'daily',
      targetPerWeek: 7,
      streak: 2,
      doneToday: true,
      weekCount: 2,
      totalCheckins: 2,
      lastCheckinDate: '2026-12-22',
    });
  });
});
