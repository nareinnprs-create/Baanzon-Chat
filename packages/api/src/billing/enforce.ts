import { logger } from '@librechat/data-schemas';
import {
  billingConfigSchema,
  ENTITLEMENT_PLAN_KEYS,
  UNLIMITED_LIMIT,
} from 'librechat-data-provider';
import type {
  TEntitlementLimitsConfig,
  TEntitlementOverride,
  TEntitlementPlan,
  TEntitlementResource,
  TPlanLimits,
} from 'librechat-data-provider';
import type { CreateUsageRecordInput } from '@librechat/data-schemas';
import type { MeterUsage, MeterWindow } from '../metering/meter';
import { EntitlementLimitError, assertWithinLimit, resolvePlanLimits } from './service';
import { createMeter, windowReset } from '../metering/meter';

const knownPlans = new Set<string>(ENTITLEMENT_PLAN_KEYS as readonly string[]);

/**
 * Product tier names predate the entitlement registry: `lite` is sold as the
 * basic plan. Unknown tiers fall back to `free`, matching the billing routes.
 */
export function normalizeEntitlementPlan(plan: string | null | undefined): TEntitlementPlan {
  const normalized = String(plan || 'free').toLowerCase();
  if (normalized === 'lite') {
    return 'basic';
  }
  return knownPlans.has(normalized) ? (normalized as TEntitlementPlan) : 'free';
}

/** Parses the `billing` config block from a request into its `limits` levers. */
export function resolveBillingLimitsConfig(raw: unknown): Partial<TEntitlementLimitsConfig> {
  if (!raw || typeof raw !== 'object') {
    return {};
  }
  const parsed = billingConfigSchema.safeParse(raw);
  return parsed.success ? (parsed.data.limits ?? {}) : {};
}

export interface EntitlementEnforcerDeps {
  listPlanEntitlements: (organizationId?: string) => Promise<TEntitlementOverride[]>;
  sumUsage: (params: { userId: string; key: string; from: Date }) => Promise<number>;
  createUsageRecord?: (input: CreateUsageRecordInput) => Promise<unknown>;
  now?: () => Date;
}

export interface EntitlementLimitParams {
  plan: string;
  resource: TEntitlementResource;
  config?: Partial<TEntitlementLimitsConfig>;
  organizationId?: string;
  /** Existing per-plan cap used only when no entitlement limit is configured. */
  fallbackLimit?: number;
}

export interface EntitlementCheckParams extends EntitlementLimitParams {
  userId: string;
  window?: MeterWindow;
  /** Existing counter value paired with `fallbackLimit` when no limit is configured. */
  fallbackUsed?: number;
}

export interface EntitlementCheckResult extends MeterUsage {
  /** True when a config lever or stored entitlement supplied the limit. */
  configured: boolean;
}

export interface EntitlementUsageRecord {
  userId: string;
  resource: TEntitlementResource;
  value: number;
  unit?: string;
  metadata?: Record<string, unknown>;
}

export interface EntitlementEnforcer {
  /** Configured limit, or `fallbackLimit` when the plan leaves the resource unlimited. */
  resolveEffectiveLimit(params: EntitlementLimitParams): Promise<number>;
  /** Metered usage plus the pure assertWithinLimit decision. Never throws on a breach. */
  check(params: EntitlementCheckParams): Promise<EntitlementCheckResult>;
  /** Appends one usage record; failures are logged and never fail the request. */
  record(params: EntitlementUsageRecord): Promise<void>;
}

function hasConfiguredLimit(
  config: Partial<TEntitlementLimitsConfig> | undefined,
  rows: TEntitlementOverride[],
  plan: TEntitlementPlan,
  resource: TEntitlementResource,
): boolean {
  const lever = config?.[plan]?.[resource];
  if (typeof lever === 'number') {
    return true;
  }
  return rows.some(
    (row) =>
      row.plan === plan &&
      row.resource === resource &&
      (row.scope === 'global' || row.scope === 'organization') &&
      typeof row.limit === 'number' &&
      Number.isFinite(row.limit) &&
      row.limit >= UNLIMITED_LIMIT,
  );
}

export function createEntitlementEnforcer(deps: EntitlementEnforcerDeps): EntitlementEnforcer {
  const now = deps.now ?? (() => new Date());

  async function resolvePlanState(params: EntitlementLimitParams): Promise<{
    plan: TEntitlementPlan;
    configured: boolean;
    limit: number;
    limits: TPlanLimits;
  }> {
    const plan = normalizeEntitlementPlan(params.plan);
    const rows = await deps.listPlanEntitlements(params.organizationId);
    const limits = resolvePlanLimits(params.config, rows, plan);
    return {
      plan,
      configured: hasConfiguredLimit(params.config, rows, plan, params.resource),
      limit: limits[params.resource] ?? UNLIMITED_LIMIT,
      limits,
    };
  }

  async function resolveEffectiveLimit(params: EntitlementLimitParams): Promise<number> {
    try {
      const state = await resolvePlanState(params);
      if (state.configured) {
        return state.limit;
      }
    } catch (error) {
      logger.warn(
        `[billing] Failed to resolve entitlement limit: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
    return params.fallbackLimit ?? UNLIMITED_LIMIT;
  }

  async function check(params: EntitlementCheckParams): Promise<EntitlementCheckResult> {
    const window = params.window ?? 'month';
    const at = now();
    const resetsAt = windowReset(at, window).toISOString();
    const fallbackLimit = params.fallbackLimit;

    let state: Awaited<ReturnType<typeof resolvePlanState>> | null = null;
    try {
      state = await resolvePlanState(params);
    } catch (error) {
      logger.warn(
        `[billing] Failed to resolve entitlement limit: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }

    const configured = state?.configured === true && state != null;
    let limit = configured && state ? state.limit : (fallbackLimit ?? UNLIMITED_LIMIT);
    let used = 0;
    let meterFailed = false;

    if (configured && state) {
      if (!Number.isFinite(limit) || limit <= UNLIMITED_LIMIT) {
        return {
          used: 0,
          limit: UNLIMITED_LIMIT,
          remaining: UNLIMITED_LIMIT,
          allowed: true,
          window,
          resetsAt,
          configured,
        };
      }
      const limits = state.limits;
      const meter = createMeter({
        sumUsage: deps.sumUsage,
        limitsFor: () => limits,
        now,
      });
      try {
        const usage = await meter.check({
          userId: params.userId,
          plan: state.plan,
          resource: params.resource,
          window,
        });
        used = usage.used;
        limit = usage.limit;
      } catch (error) {
        meterFailed = true;
        logger.warn(
          `[billing] Failed to meter ${params.resource}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    } else if (!Number.isFinite(limit) || limit <= UNLIMITED_LIMIT) {
      return {
        used: 0,
        limit: UNLIMITED_LIMIT,
        remaining: UNLIMITED_LIMIT,
        allowed: true,
        window,
        resetsAt,
        configured,
      };
    } else {
      used = params.fallbackUsed ?? 0;
    }

    if (meterFailed) {
      return {
        used,
        limit,
        remaining: Math.max(0, limit - used),
        allowed: true,
        window,
        resetsAt,
        configured,
      };
    }

    let allowed = true;
    try {
      assertWithinLimit({
        resource: params.resource,
        limit,
        used,
        principal: params.userId,
      });
    } catch (error) {
      if (!(error instanceof EntitlementLimitError)) {
        throw error;
      }
      allowed = false;
    }

    return {
      used,
      limit,
      remaining: Math.max(0, limit - used),
      allowed,
      window,
      resetsAt,
      configured,
    };
  }

  async function record(params: EntitlementUsageRecord): Promise<void> {
    if (!deps.createUsageRecord) {
      return;
    }
    if (!Number.isFinite(params.value) || params.value <= 0) {
      return;
    }
    try {
      await deps.createUsageRecord({
        scope: 'user',
        userId: params.userId,
        key: params.resource,
        value: params.value,
        unit: params.unit,
        metadata: params.metadata,
      });
    } catch (error) {
      logger.warn(
        `[billing] Failed to record usage for ${params.resource}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  return { resolveEffectiveLimit, check, record };
}
