/**
 * Per-user notification delivery rules: muted event types, quiet hours and the
 * daily digest switch.
 *
 * Quiet hours are stored as local wall-clock hours (0-23) plus the viewer's
 * UTC offset, so the window follows the user's clock rather than the server's.
 * A window that wraps midnight (`start > end`, e.g. 22 to 7) is the common
 * case and is handled explicitly.
 */

import type { NotificationPrefs } from '@librechat/data-schemas';
export type { NotificationPrefs };

/** Digest cadence accepted by the API; `weekly` extends the stored union locally. */
export type DigestNotificationPrefs = Omit<NotificationPrefs, 'digest'> & {
  digest?: 'off' | 'daily' | 'weekly';
};

const DAY_MS = 24 * 60 * 60 * 1000;

/** True when `now` falls inside the user's quiet window, in their local time. */
export function isQuietHour(now: Date, prefs: NotificationPrefs | null | undefined): boolean {
  const start = prefs?.quietHours?.start;
  const end = prefs?.quietHours?.end;
  if (start == null || end == null || start === end) {
    return false;
  }
  const offset = Number.isFinite(prefs?.timezoneOffset) ? Number(prefs?.timezoneOffset) : 0;
  const localHour = new Date(now.getTime() + offset * 60_000).getUTCHours();
  if (start < end) {
    return localHour >= start && localHour < end;
  }
  return localHour >= start || localHour < end;
}

/** Whether a notification of `type` should be created for a user with `prefs`. */
export function shouldDeliverNotification(
  prefs: NotificationPrefs | null | undefined,
  type: string,
  now: Date = new Date(),
): boolean {
  if (prefs == null) {
    return true;
  }
  if (Array.isArray(prefs.mutedTypes) && prefs.mutedTypes.includes(type)) {
    return false;
  }
  return !isQuietHour(now, prefs);
}

/**
 * True when a daily or weekly digest is due for this user at `now` (their local
 * calendar day / seven local calendar days since the last digest).
 */
export function isDigestDue(
  prefs: DigestNotificationPrefs | null | undefined,
  now: Date = new Date(),
): boolean {
  if (prefs == null) {
    return false;
  }
  const cadence = prefs.digest;
  if (cadence !== 'daily' && cadence !== 'weekly') {
    return false;
  }
  const last = prefs.digestLastSentAt ? new Date(prefs.digestLastSentAt) : null;
  if (!last || Number.isNaN(last.getTime())) {
    return true;
  }
  const offset = Number.isFinite(prefs.timezoneOffset) ? Number(prefs.timezoneOffset) : 0;
  const localDay = (date: Date) =>
    new Date(date.getTime() + offset * 60_000).toISOString().slice(0, 10);
  if (cadence === 'daily') {
    return localDay(last) !== localDay(now);
  }
  const localDayNumber = (date: Date) => Math.floor((date.getTime() + offset * 60_000) / DAY_MS);
  return localDayNumber(now) - localDayNumber(last) >= 7;
}
