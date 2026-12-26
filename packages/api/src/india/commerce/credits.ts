import { logger } from '@librechat/data-schemas';
import { CommerceError, hydrateRecord, type IndiaStore } from './errors';

export const INDIA_CREDIT_USAGE_KIND = 'india_credit_usage';
export const INDIA_PAYMENT_KIND = 'india_payment';
export const INDIA_REFERRAL_KIND = 'india_referral';

export type IndiaUsageAction =
  | 'invoice.create'
  | 'expense.from_bill'
  | 'whatsapp.copilot'
  | 'udhaar.reminder';

/**
 * Default per-action credit costs. Enforcement is opt-in, so these only apply
 * once `india.enforcement.enabled` (or `INDIA_ENFORCEMENT_ENABLED`) is on.
 */
export const DEFAULT_INDIA_ACTION_COSTS: Record<IndiaUsageAction, number> = {
  'invoice.create': 5,
  'expense.from_bill': 5,
  'whatsapp.copilot': 2,
  'udhaar.reminder': 1,
};

export interface IndiaEnforcementConfig {
  enabled: boolean;
  costs: Record<string, number>;
  allowedPlans?: string[];
}

interface RawEnforcementBlock {
  enabled?: unknown;
  costs?: unknown;
  allowedPlans?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseBooleanFlag(value: unknown): boolean | undefined {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value !== 'string') return undefined;
  const normalized = value.trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(normalized)) return true;
  if (['0', 'false', 'no', 'off'].includes(normalized)) return false;
  return undefined;
}

function parseCosts(value: unknown): Record<string, number> {
  const costs: Record<string, number> = {};
  if (!isRecord(value)) return costs;
  for (const [action, raw] of Object.entries(value)) {
    const cost = typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : raw;
    if (typeof cost === 'number' && Number.isFinite(cost) && cost >= 0) {
      costs[action] = Math.floor(cost);
    }
  }
  return costs;
}

function parseAllowedPlans(value: unknown): string[] | undefined {
  const raw =
    typeof value === 'string'
      ? value
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean)
      : Array.isArray(value)
        ? value.filter((item): item is string => typeof item === 'string' && item.trim() !== '')
        : undefined;
  if (!raw || raw.length === 0) return undefined;
  return [...new Set(raw.map((plan) => plan.trim().toLowerCase()))];
}

/**
 * Resolves the opt-in India enforcement config from `baanzon.yaml`
 * (`india.enforcement` or the enforcement block itself) plus env overrides.
 * Disabled by default so existing deployments keep today's free behaviour.
 */
export function resolveIndiaEnforcementConfig(params?: {
  config?: unknown;
  env?: NodeJS.ProcessEnv;
}): IndiaEnforcementConfig {
  const env = params?.env ?? process.env;
  const raw = params?.config;
  const block: RawEnforcementBlock = isRecord(raw)
    ? isRecord(raw.enforcement)
      ? raw.enforcement
      : raw
    : {};

  const envEnabled = parseBooleanFlag(env.INDIA_ENFORCEMENT_ENABLED);
  const enabled = envEnabled ?? parseBooleanFlag(block.enabled) ?? false;
  const envPlans = parseAllowedPlans(env.INDIA_ENFORCEMENT_ALLOWED_PLANS);
  const allowedPlans = envPlans ?? parseAllowedPlans(block.allowedPlans);
  return {
    enabled,
    costs: { ...DEFAULT_INDIA_ACTION_COSTS, ...parseCosts(block.costs) },
    ...(allowedPlans ? { allowedPlans } : {}),
  };
}

export interface IndiaCreditUsageEntry {
  id: string;
  action: string;
  credits: number;
  status: 'committed' | 'refunded';
  referenceId: string | null;
  metadata?: Record<string, unknown>;
  createdAt?: string;
  refundedAt?: string | null;
  refundReason?: string | null;
}

export interface IndiaCreditCharge {
  id: string;
  action: string;
  credits: number;
  balanceAfter: number;
  createdAt: string;
}

export interface IndiaCreditUsageRecordInput {
  userId: string;
  action: string;
  credits: number;
  chargeId: string;
  metadata?: Record<string, unknown>;
}

export interface IndiaCreditGuardDeps {
  db: IndiaStore;
  env?: NodeJS.ProcessEnv;
  config?: unknown;
  resolvePlan?: (userId: string) => Promise<string | null | undefined>;
  recordUsage?: (input: IndiaCreditUsageRecordInput) => Promise<void> | void;
  now?: () => Date;
}

export interface IndiaCreditChargeInput {
  userId: string;
  action: string;
  referenceId?: string;
  metadata?: Record<string, unknown>;
  config?: unknown;
}

export interface IndiaCreditGuard {
  /** Deducts credits for an action; returns null when enforcement is disabled or free. */
  charge(input: IndiaCreditChargeInput): Promise<IndiaCreditCharge | null>;
  /** Reverses a committed charge when the guarded action fails. */
  refund(params: {
    userId: string;
    charge: IndiaCreditCharge | null;
    reason?: string;
  }): Promise<void>;
  /** Emits a usage record for a completed action (best-effort). */
  recordUsage(input: IndiaCreditUsageRecordInput): Promise<void>;
}

function toUsageEntry(record: {
  id: string;
  data: Record<string, unknown>;
  createdAt?: string;
}): IndiaCreditUsageEntry {
  const hydrated = hydrateRecord<Record<string, unknown>>(record);
  return {
    id: hydrated.id,
    action: String(hydrated.action ?? ''),
    credits: Number(hydrated.credits) || 0,
    status: hydrated.status === 'refunded' ? 'refunded' : 'committed',
    referenceId:
      typeof hydrated.referenceId === 'string' && hydrated.referenceId
        ? hydrated.referenceId
        : null,
    ...(isRecord(hydrated.metadata) ? { metadata: hydrated.metadata } : {}),
    createdAt: hydrated.createdAt,
    refundedAt: typeof hydrated.refundedAt === 'string' ? hydrated.refundedAt : null,
    refundReason: typeof hydrated.refundReason === 'string' ? hydrated.refundReason : null,
  };
}

export async function listIndiaCreditUsage(params: {
  db: IndiaStore;
  userId: string;
}): Promise<IndiaCreditUsageEntry[]> {
  const records = await params.db.listIndiaRecords(params.userId, INDIA_CREDIT_USAGE_KIND, {
    limit: 200,
  });
  return records.map(toUsageEntry);
}

export async function sumIndiaCommittedCreditUsage(params: {
  db: IndiaStore;
  userId: string;
}): Promise<number> {
  const usage = await listIndiaCreditUsage(params);
  return usage
    .filter((entry) => entry.status === 'committed')
    .reduce((sum, entry) => sum + entry.credits, 0);
}

/**
 * Net credit balance: paid payments + rewarded referrals - committed usage.
 * Uses the same user-scoped record store as the rest of the India module.
 */
export async function computeIndiaCreditBalance(params: {
  db: IndiaStore;
  userId: string;
}): Promise<number> {
  const [payments, referrals, usage] = await Promise.all([
    params.db.listIndiaRecords(params.userId, INDIA_PAYMENT_KIND, { limit: 200 }),
    params.db.listIndiaRecords(params.userId, INDIA_REFERRAL_KIND, { limit: 200 }),
    listIndiaCreditUsage(params),
  ]);
  const paidCredits = payments
    .filter((record) => record.data.status === 'paid')
    .reduce((sum, record) => sum + (Number(record.data.credits) || 0), 0);
  const referralCredits = referrals
    .filter((record) => record.data.role === 'applied' && record.data.status === 'rewarded')
    .reduce((sum, record) => sum + (Number(record.data.rewardCredits) || 0), 0);
  // shortcut: the store caps listings at 200 rows, so very heavy ledgers can
  // undercount; move to an aggregate/sum method before large-scale paid usage.
  const usedCredits = usage
    .filter((entry) => entry.status === 'committed')
    .reduce((sum, entry) => sum + entry.credits, 0);
  return paidCredits + referralCredits - usedCredits;
}

export function createIndiaCreditGuard(deps: IndiaCreditGuardDeps): IndiaCreditGuard {
  const now = deps.now ?? (() => new Date());

  async function charge(input: IndiaCreditChargeInput): Promise<IndiaCreditCharge | null> {
    const config = resolveIndiaEnforcementConfig({
      config: input.config ?? deps.config,
      env: deps.env,
    });
    if (!config.enabled) {
      return null;
    }
    const credits = config.costs[input.action] ?? 0;
    if (credits <= 0) {
      return null;
    }

    if (config.allowedPlans && config.allowedPlans.length > 0) {
      let plan = 'free';
      try {
        const resolved = await deps.resolvePlan?.(input.userId);
        plan = String(resolved || 'free').toLowerCase();
      } catch (error) {
        logger.warn(
          `[india] Failed to resolve plan for ${input.userId}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
      if (!config.allowedPlans.includes(plan)) {
        throw new CommerceError(403, 'Your current plan does not include this feature', {
          code: 'plan_not_eligible',
          action: input.action,
          plan,
        });
      }
    }

    const balance = await computeIndiaCreditBalance({ db: deps.db, userId: input.userId });
    if (balance < credits) {
      throw new CommerceError(402, 'Not enough credits for this action', {
        code: 'insufficient_credits',
        action: input.action,
        requiredCredits: credits,
        balance,
      });
    }

    const createdAt = now().toISOString();
    const record = await deps.db.createIndiaRecord(input.userId, INDIA_CREDIT_USAGE_KIND, {
      action: input.action,
      credits,
      status: 'committed',
      referenceId: input.referenceId ?? null,
      metadata: input.metadata ?? {},
      createdAt,
      refundedAt: null,
      refundReason: null,
    });
    const balanceAfter = await computeIndiaCreditBalance({ db: deps.db, userId: input.userId });
    if (balanceAfter < 0) {
      await deps.db.updateIndiaRecord(input.userId, INDIA_CREDIT_USAGE_KIND, record.id, {
        status: 'refunded',
        refundedAt: now().toISOString(),
        refundReason: 'insufficient_credits',
      });
      throw new CommerceError(402, 'Not enough credits for this action', {
        code: 'insufficient_credits',
        action: input.action,
        requiredCredits: credits,
        balance: 0,
      });
    }
    return { id: record.id, action: input.action, credits, balanceAfter, createdAt };
  }

  async function refund(params: {
    userId: string;
    charge: IndiaCreditCharge | null;
    reason?: string;
  }): Promise<void> {
    const { charge, userId } = params;
    if (!charge) {
      return;
    }
    try {
      const existing = await deps.db.getIndiaRecord(userId, INDIA_CREDIT_USAGE_KIND, charge.id);
      if (!existing || existing.data.status === 'refunded') {
        return;
      }
      await deps.db.updateIndiaRecord(userId, INDIA_CREDIT_USAGE_KIND, charge.id, {
        status: 'refunded',
        refundedAt: now().toISOString(),
        refundReason: params.reason?.slice(0, 200) || 'action_failed',
      });
    } catch (error) {
      logger.warn(
        `[india] Failed to refund credit charge ${charge.id}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  async function recordUsage(input: IndiaCreditUsageRecordInput): Promise<void> {
    if (!deps.recordUsage) {
      return;
    }
    try {
      await deps.recordUsage(input);
    } catch (error) {
      logger.warn(
        `[india] Failed to record usage for ${input.action}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  return { charge, refund, recordUsage };
}
