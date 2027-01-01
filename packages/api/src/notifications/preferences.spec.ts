import { isDigestDue, isQuietHour, shouldDeliverNotification } from './preferences';

describe('notification preferences', () => {
  it('delivers everything when the user has no rules', () => {
    expect(shouldDeliverNotification(null, 'share')).toBe(true);
    expect(shouldDeliverNotification({}, 'share')).toBe(true);
  });

  it('suppresses a muted type and keeps the others', () => {
    const prefs = { mutedTypes: ['agent_run'] };
    expect(shouldDeliverNotification(prefs, 'agent_run')).toBe(false);
    expect(shouldDeliverNotification(prefs, 'share')).toBe(true);
  });

  it('handles a quiet window that wraps midnight', () => {
    const prefs = { quietHours: { start: 22, end: 7 }, timezoneOffset: 330 };
    // 23:00 IST = 17:30 UTC
    expect(isQuietHour(new Date('2026-01-01T17:30:00Z'), prefs)).toBe(true);
    // 02:00 IST = 20:30 UTC previous day
    expect(isQuietHour(new Date('2026-01-01T20:30:00Z'), prefs)).toBe(true);
    // 12:00 IST = 06:30 UTC
    expect(isQuietHour(new Date('2026-01-01T06:30:00Z'), prefs)).toBe(false);
  });

  it('handles a same-day quiet window', () => {
    const prefs = { quietHours: { start: 9, end: 17 }, timezoneOffset: 0 };
    expect(isQuietHour(new Date('2026-01-01T10:00:00Z'), prefs)).toBe(true);
    expect(isQuietHour(new Date('2026-01-01T17:00:00Z'), prefs)).toBe(false);
  });

  it('treats an empty or zero-width window as no quiet hours', () => {
    expect(isQuietHour(new Date(), { quietHours: { start: 5, end: 5 } })).toBe(false);
    expect(isQuietHour(new Date(), {})).toBe(false);
  });

  it('marks the digest due once per local calendar day', () => {
    const now = new Date('2026-01-01T10:00:00Z');
    expect(isDigestDue({ digest: 'off' }, now)).toBe(false);
    expect(isDigestDue({ digest: 'daily' }, now)).toBe(true);
    expect(
      isDigestDue({ digest: 'daily', digestLastSentAt: new Date('2026-01-01T09:00:00Z') }, now),
    ).toBe(false);
    expect(
      isDigestDue({ digest: 'daily', digestLastSentAt: new Date('2025-12-31T23:00:00Z') }, now),
    ).toBe(true);
  });

  it('marks a weekly digest due after seven local calendar days', () => {
    const now = new Date('2026-01-08T10:00:00Z');
    expect(isDigestDue({ digest: 'weekly' }, now)).toBe(true);
    expect(
      isDigestDue({ digest: 'weekly', digestLastSentAt: new Date('2026-01-01T09:00:00Z') }, now),
    ).toBe(true);
    expect(
      isDigestDue({ digest: 'weekly', digestLastSentAt: new Date('2026-01-02T09:00:00Z') }, now),
    ).toBe(false);
  });
});
