import { logger } from '@librechat/data-schemas';
import { CommerceError, hydrateRecord, type IndiaStore, type IndiaStoreRecord } from './errors';

export const INDIA_CREDIT_USAGE_KIND = 'india_credit_usage';
export const INDIA_CREDIT_GRANT_KIND = 'india_credit_grant';
export const INDIA_CREDIT_BALANCE_KIND = 'india_credit_balance';
export const INDIA_PAYMENT_KIND = 'india_payment';
export const INDIA_REFERRAL_KIND = 'india_referral';

export type IndiaUsageAction =
  | 'invoice.create'
  | 'expense.from_bill'
  | 'whatsapp.copilot'
  | 'udhaar.reminder'
  | 'connector.execute'
  | 'template.apply'
  | 'document.ocr'
  | 'messaging.send'
  | 'trust.citations.verify'
  | 'language.transform'
  | 'student.exam.generate'
  | 'student.exam.attempt'
  | 'student.medical.attempt'
  | 'student.engineering.lab_report'
  | 'student.engineering.viva'
  | 'student.engineering.solve'
  | 'student.placement.resume'
  | 'student.placement.mock_interview'
  | 'student.coding.practice'
  | 'student.coding.judge'
  | 'research.paper.create'
  | 'research.business_plan'
  | 'research.thesis.originality'
  | 'research.thesis.format'
  | 'research.dpr.generate'
  | 'research.citation.lookup'
  | 'marketplace.booking';

/**
 * Default per-action credit costs. Enforcement is opt-in, so these only apply
 * once `india.enforcement.enabled` (or `INDIA_ENFORCEMENT_ENABLED`) is on.
 */
export const DEFAULT_INDIA_ACTION_COSTS: Record<IndiaUsageAction, number> = {
  'invoice.create': 5,
  'expense.from_bill': 5,
  'whatsapp.copilot': 2,
  'udhaar.reminder': 1,
  'connector.execute': 2,
  'template.apply': 1,
  'document.ocr': 3,
  'messaging.send': 1,
  'trust.citations.verify': 1,
  'language.transform': 1,
  'student.exam.generate': 3,
  'student.exam.attempt': 1,
  'student.medical.attempt': 1,
  'student.engineering.lab_report': 3,
  'student.engineering.viva': 1,
  'student.engineering.solve': 3,
  'student.placement.resume': 2,
  'student.placement.mock_interview': 2,
  'student.coding.practice': 2,
  'student.coding.judge': 1,
  'research.paper.create': 2,
  'research.business_plan': 5,
  'research.thesis.originality': 3,
  'research.thesis.format': 2,
  'research.dpr.generate': 5,
  'research.citation.lookup': 1,
  'marketplace.booking': 5,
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

export type IndiaCreditGrantSource = 'payment' | 'plan' | 'renewal' | 'manual';

export interface IndiaCreditGrantEntry {
  id: string;
  planId: string | null;
  planName: string | null;
  credits: number;
  amountInr: number | null;
  source: IndiaCreditGrantSource;
  status: 'granted' | 'revoked';
  referenceId: string | null;
  expiresAt: string | null;
  metadata?: Record<string, unknown>;
  createdAt?: string;
  revokedAt?: string | null;
  revokedReason?: string | null;
}

export interface IndiaCreditBalanceBreakdown {
  balance: number;
  paidCredits: number;
  grantedCredits: number;
  referralCredits: number;
  referralCount: number;
  usedCredits: number;
  grants: IndiaCreditGrantEntry[];
  paymentLinkedGrantIds: string[];
}

export interface IndiaCreditEnforcementDeps {
  env?: NodeJS.ProcessEnv;
  config?: unknown;
  resolvePlan?: (userId: string) => Promise<string | null | undefined>;
  recordUsage?: (input: IndiaCreditUsageRecordInput) => Promise<void> | void;
}

export interface IndiaCreditRouteStore extends IndiaStore {
  getUserById?: (
    userId: string,
    fields?: string | string[] | null,
  ) => Promise<Record<string, unknown> | null>;
  createUsageRecord?: (input: Record<string, unknown>) => Promise<unknown>;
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

export function toGrantEntry(record: {
  id: string;
  data: Record<string, unknown>;
  createdAt?: string;
}): IndiaCreditGrantEntry {
  const data = record.data ?? {};
  const sourceRaw = String(data.source ?? 'manual');
  const source: IndiaCreditGrantSource =
    sourceRaw === 'payment' || sourceRaw === 'plan' || sourceRaw === 'renewal'
      ? sourceRaw
      : 'manual';
  return {
    id: record.id,
    planId: typeof data.planId === 'string' && data.planId ? data.planId : null,
    planName: typeof data.planName === 'string' && data.planName ? data.planName : null,
    credits: Number(data.credits) || 0,
    amountInr: typeof data.amountInr === 'number' ? data.amountInr : null,
    source,
    status: data.status === 'revoked' ? 'revoked' : 'granted',
    referenceId: typeof data.referenceId === 'string' && data.referenceId ? data.referenceId : null,
    expiresAt: typeof data.expiresAt === 'string' && data.expiresAt ? data.expiresAt : null,
    ...(isRecord(data.metadata) ? { metadata: data.metadata } : {}),
    createdAt: record.createdAt,
    revokedAt: typeof data.revokedAt === 'string' ? data.revokedAt : null,
    revokedReason: typeof data.revokedReason === 'string' ? data.revokedReason : null,
  };
}

export async function listIndiaCreditGrants(params: {
  db: IndiaStore;
  userId: string;
}): Promise<IndiaCreditGrantEntry[]> {
  const records = await params.db.listIndiaRecords(params.userId, INDIA_CREDIT_GRANT_KIND, {
    limit: 200,
  });
  return records.map(toGrantEntry);
}

/**
 * Credit balance breakdown: paid payments not covered by a plan grant + active
 * grants + rewarded referrals - committed usage. Payment-linked grants replace
 * the matching paid-payment credit so a verified payment is never double
 * counted, while legacy paid payments without a grant still count.
 */
export async function computeIndiaCreditBalanceBreakdown(params: {
  db: IndiaStore;
  userId: string;
}): Promise<IndiaCreditBalanceBreakdown> {
  const [payments, referrals, usage, grants] = await Promise.all([
    params.db.listIndiaRecords(params.userId, INDIA_PAYMENT_KIND, { limit: 200 }),
    params.db.listIndiaRecords(params.userId, INDIA_REFERRAL_KIND, { limit: 200 }),
    listIndiaCreditUsage(params),
    listIndiaCreditGrants(params),
  ]);
  const activeGrants = grants.filter((grant) => grant.status === 'granted');
  const paymentLinkedGrantIds = activeGrants
    .filter((grant) => grant.source === 'payment' && grant.referenceId)
    .map((grant) => grant.referenceId as string);
  const linkedPayments = new Set(paymentLinkedGrantIds);
  const paidCredits = payments
    .filter((record) => record.data.status === 'paid' && !linkedPayments.has(record.id))
    .reduce((sum, record) => sum + (Number(record.data.credits) || 0), 0);
  const grantedCredits = activeGrants.reduce((sum, grant) => sum + grant.credits, 0);
  const rewardedReferrals = referrals.filter(
    (record) =>
      (record.data.role === 'applied' || record.data.role === 'referrer') &&
      record.data.status === 'rewarded',
  );
  const referralCredits = rewardedReferrals.reduce(
    (sum, record) => sum + (Number(record.data.rewardCredits) || 0),
    0,
  );
  // shortcut: the store caps listings at 200 rows, so very heavy ledgers can
  // undercount; move to an aggregate/sum method before large-scale paid usage.
  const usedCredits = usage
    .filter((entry) => entry.status === 'committed')
    .reduce((sum, entry) => sum + entry.credits, 0);
  return {
    balance: paidCredits + grantedCredits + referralCredits - usedCredits,
    paidCredits,
    grantedCredits,
    referralCredits,
    referralCount: rewardedReferrals.length,
    usedCredits,
    grants,
    paymentLinkedGrantIds,
  };
}

/**
 * Net credit balance: paid payments (or payment-linked plan grants) + active
 * plan/renewal grants + rewarded referrals - committed usage.
 */
export async function computeIndiaCreditBalance(params: {
  db: IndiaStore;
  userId: string;
}): Promise<number> {
  const breakdown = await computeIndiaCreditBalanceBreakdown(params);
  return breakdown.balance;
}

function accountBalance(record: IndiaStoreRecord | null | undefined): number {
  const raw = Number(record?.data?.balance);
  return Number.isFinite(raw) ? Math.floor(raw) : 0;
}

function sortOldestRecords(records: IndiaStoreRecord[]): IndiaStoreRecord[] {
  return [...records].sort((a, b) => {
    const timeA = String(a.createdAt ?? '');
    const timeB = String(b.createdAt ?? '');
    return timeA === timeB ? a.id.localeCompare(b.id) : timeA.localeCompare(timeB);
  });
}

// shortcut: the per-user balance record is initialized with read-then-create
// because IndiaRecord has no unique index on (user, kind); a duplicate created
// by two simultaneous first charges is collapsed onto the oldest record.
async function ensureCreditBalanceAccount(
  db: IndiaStore,
  userId: string,
  now: Date,
): Promise<IndiaStoreRecord> {
  const existing = sortOldestRecords(
    await db.listIndiaRecords(userId, INDIA_CREDIT_BALANCE_KIND, { limit: 10, sort: 'asc' }),
  )[0];
  if (existing) {
    return existing;
  }
  const derived = await computeIndiaCreditBalance({ db, userId });
  const created = await db.createIndiaRecord(userId, INDIA_CREDIT_BALANCE_KIND, {
    balance: derived,
    updatedAt: now.toISOString(),
  });
  const after = sortOldestRecords(
    await db.listIndiaRecords(userId, INDIA_CREDIT_BALANCE_KIND, { limit: 10, sort: 'asc' }),
  );
  const oldest = after[0];
  if (oldest && oldest.id !== created.id) {
    try {
      await db.deleteIndiaRecord(userId, INDIA_CREDIT_BALANCE_KIND, created.id);
    } catch {
      // best-effort duplicate cleanup; the oldest record remains authoritative
    }
    return oldest;
  }
  return created;
}

/**
 * Reconciles the per-user balance record to the derived ledger balance so
 * external changes (payments, grants, refunds, referral rewards) are picked up
 * before a conditional debit. Reconciliation can only tighten the balance
 * relative to pending debits, so concurrent charges cannot overdraw.
 */
async function reconcileCreditBalanceAccount(
  db: IndiaStore,
  userId: string,
  now: Date,
): Promise<IndiaStoreRecord> {
  let account = await ensureCreditBalanceAccount(db, userId, now);
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const derived = await computeIndiaCreditBalance({ db, userId });
    const latest = await db.getIndiaRecord(userId, INDIA_CREDIT_BALANCE_KIND, account.id);
    if (!latest) {
      account = await ensureCreditBalanceAccount(db, userId, now);
      continue;
    }
    const current = accountBalance(latest);
    if (current === derived) {
      return latest;
    }
    const updated = await db.updateIndiaRecordIf!(
      userId,
      INDIA_CREDIT_BALANCE_KIND,
      latest.id,
      { balance: current },
      { balance: derived, updatedAt: now.toISOString() },
    );
    if (updated) {
      return updated;
    }
    account = latest;
  }
  return account;
}

async function debitCreditBalanceAccount(
  db: IndiaStore,
  userId: string,
  accountId: string,
  credits: number,
  now: Date,
): Promise<{ ok: true; balanceAfter: number } | { ok: false; balance: number }> {
  let lastBalance = 0;
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const latest = await db.getIndiaRecord(userId, INDIA_CREDIT_BALANCE_KIND, accountId);
    const current = accountBalance(latest);
    lastBalance = current;
    if (current < credits) {
      return { ok: false, balance: Math.max(0, current) };
    }
    const updated = await db.updateIndiaRecordIf!(
      userId,
      INDIA_CREDIT_BALANCE_KIND,
      accountId,
      { balance: current },
      { balance: current - credits, updatedAt: now.toISOString() },
    );
    if (updated) {
      return { ok: true, balanceAfter: current - credits };
    }
  }
  return { ok: false, balance: Math.max(0, lastBalance) };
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

    const createdAt = now().toISOString();
    if (deps.db.updateIndiaRecordIf) {
      const account = await reconcileCreditBalanceAccount(deps.db, input.userId, now());
      const available = accountBalance(account);
      if (available < credits) {
        throw new CommerceError(402, 'Not enough credits for this action', {
          code: 'insufficient_credits',
          action: input.action,
          requiredCredits: credits,
          balance: Math.max(0, available),
        });
      }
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
      const debit = await debitCreditBalanceAccount(
        deps.db,
        input.userId,
        account.id,
        credits,
        now(),
      );
      if (!debit.ok) {
        await deps.db.updateIndiaRecordIf(
          input.userId,
          INDIA_CREDIT_USAGE_KIND,
          record.id,
          { status: 'committed' },
          {
            status: 'refunded',
            refundedAt: now().toISOString(),
            refundReason: 'insufficient_credits',
          },
        );
        throw new CommerceError(402, 'Not enough credits for this action', {
          code: 'insufficient_credits',
          action: input.action,
          requiredCredits: credits,
          balance: debit.balance,
        });
      }
      return {
        id: record.id,
        action: input.action,
        credits,
        balanceAfter: debit.balanceAfter,
        createdAt,
      };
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
      const refundPatch = {
        status: 'refunded',
        refundedAt: now().toISOString(),
        refundReason: 'insufficient_credits',
      };
      await deps.db.updateIndiaRecord(
        input.userId,
        INDIA_CREDIT_USAGE_KIND,
        record.id,
        refundPatch,
      );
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
      const patch = {
        status: 'refunded',
        refundedAt: now().toISOString(),
        refundReason: params.reason?.slice(0, 200) || 'action_failed',
      };
      if (deps.db.updateIndiaRecordIf) {
        await deps.db.updateIndiaRecordIf(
          userId,
          INDIA_CREDIT_USAGE_KIND,
          charge.id,
          {
            status: 'committed',
          },
          patch,
        );
        return;
      }
      const existing = await deps.db.getIndiaRecord(userId, INDIA_CREDIT_USAGE_KIND, charge.id);
      if (!existing || existing.data.status === 'refunded') {
        return;
      }
      await deps.db.updateIndiaRecord(userId, INDIA_CREDIT_USAGE_KIND, charge.id, patch);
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

/**
 * Builds the plan-resolution and usage-record hooks for an India route from the
 * app's user/usage store methods. Missing optional methods degrade safely:
 * plan resolution falls back to `free`, usage emission is a no-op.
 */
export function createIndiaCreditEnforcement(params: {
  db: IndiaCreditRouteStore;
  env?: NodeJS.ProcessEnv;
  config?: unknown;
}): IndiaCreditEnforcementDeps {
  return {
    env: params.env,
    config: params.config,
    resolvePlan: async (userId) => {
      const user = await params.db.getUserById?.(userId, 'subscriptionTier subscriptionStatus');
      const tier = String(user?.subscriptionTier || 'free').toLowerCase();
      if (user?.subscriptionStatus === 'canceled' || user?.subscriptionStatus === 'expired') {
        return 'free';
      }
      return tier;
    },
    recordUsage: async ({ userId, action, credits, metadata }) => {
      await params.db.createUsageRecord?.({
        scope: 'user',
        userId,
        key: `india.${action}`,
        value: credits,
        unit: 'credit',
        metadata,
      });
    },
  };
}

/**
 * Runs a route action behind the opt-in India credit guard: charges before the
 * action, emits usage after success, and refunds the debit when the action
 * throws. When enforcement is disabled the action runs unchanged.
 */
export async function runIndiaCreditedAction<T>(params: {
  db: IndiaStore;
  userId: string;
  action: IndiaUsageAction;
  enforcement?: IndiaCreditEnforcementDeps;
  metadata?: Record<string, unknown>;
  config?: unknown;
  execute: () => Promise<T>;
}): Promise<T> {
  const guard = createIndiaCreditGuard({
    db: params.db,
    env: params.enforcement?.env,
    config: params.config ?? params.enforcement?.config,
    resolvePlan: params.enforcement?.resolvePlan,
    recordUsage: params.enforcement?.recordUsage,
  });
  const charge = await guard.charge({
    userId: params.userId,
    action: params.action,
    metadata: params.metadata,
    config: params.config ?? params.enforcement?.config,
  });
  try {
    const result = await params.execute();
    if (charge) {
      await guard.recordUsage({
        userId: params.userId,
        action: params.action,
        credits: charge.credits,
        chargeId: charge.id,
        metadata: params.metadata,
      });
    }
    return result;
  } catch (error) {
    await guard.refund({
      userId: params.userId,
      charge,
      reason: error instanceof Error ? error.message : 'action_failed',
    });
    throw error;
  }
}
