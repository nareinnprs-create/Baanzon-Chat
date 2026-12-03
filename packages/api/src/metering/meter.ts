import type { TEntitlementResource, TPlanLimits } from 'librechat-data-provider';
import { UNLIMITED_LIMIT } from 'librechat-data-provider';

/**
 * Usage metering: the half the entitlement system does not have.
 *
 * Limits already resolve (`resolvePlanLimits`) and enforcement already exists
 * (`assertWithinLimit`); what was missing is the accumulation that turns a plan
 * cap into a decision - how much of a resource a user has spent inside the
 * current window.
 *
 * The window is calendar-based, not rolling: a daily cap resets at local
 * midnight and a monthly cap at the first of the month, because "resets
 * tomorrow" is something a user can reason about and "resets 24h after your
 * first request" is not.
 */
export type MeterWindow = 'day' | 'month';

export interface MeterUsage {
  /** Units already consumed in the window. */
  used: number;
  limit: number;
  remaining: number;
  allowed: boolean;
  window: MeterWindow;
  /** When the counter returns to zero. */
  resetsAt: string;
}

/** Start of the current window, in the same clock as `now`. */
export function windowStart(now: Date, window: MeterWindow): Date {
  const start = new Date(now.getTime());
  start.setHours(0, 0, 0, 0);
  if (window === 'month') {
    start.setDate(1);
  }
  return start;
}

/** Start of the next window. */
export function windowReset(now: Date, window: MeterWindow): Date {
  const start = windowStart(now, window);
  if (window === 'month') {
    return new Date(start.getFullYear(), start.getMonth() + 1, 1);
  }
  return new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1);
}

export interface MeterDeps {
  /** Sums a user's recorded usage for one resource since `from`. */
  sumUsage: (params: { userId: string; key: string; from: Date }) => Promise<number>;
  /** Resolved limits for the caller's plan. */
  limitsFor: (plan: string) => Promise<TPlanLimits> | TPlanLimits;
  now?: () => Date;
}

export function createMeter(deps: MeterDeps) {
  const now = deps.now ?? (() => new Date());

  /**
   * Reads usage and reports headroom. Never throws on a limit breach: the caller
   * decides whether to reject, degrade or warn, and a metering failure should not
   * become a chat failure.
   */
  async function check(params: {
    userId: string;
    plan: string;
    resource: TEntitlementResource;
    window?: MeterWindow;
  }): Promise<MeterUsage> {
    const window = params.window ?? 'month';
    const at = now();
    const from = windowStart(at, window);
    const resetsAt = windowReset(at, window).toISOString();

    const limits = await deps.limitsFor(params.plan);
    const limit = limits[params.resource] ?? UNLIMITED_LIMIT;

    if (!Number.isFinite(limit) || limit <= UNLIMITED_LIMIT) {
      return {
        used: 0,
        limit: UNLIMITED_LIMIT,
        remaining: UNLIMITED_LIMIT,
        allowed: true,
        window,
        resetsAt,
      };
    }

    const used = await deps.sumUsage({ userId: params.userId, key: params.resource, from });
    const remaining = Math.max(0, limit - used);

    return { used, limit, remaining, allowed: used < limit, window, resetsAt };
  }

  return { check };
}
