import { createHash, randomUUID } from 'crypto';
import {
  INDIA_CREDIT_GRANT_KIND,
  computeIndiaCreditBalance,
  computeIndiaCreditBalanceBreakdown,
  listIndiaCreditGrants,
  listIndiaCreditUsage,
  type IndiaCreditGrantEntry,
  type IndiaCreditGrantSource,
  type IndiaCreditUsageEntry,
} from './credits';
import { CommerceError, hydrateRecord, requireString, type IndiaStore } from './errors';

export type PaymentAudience = 'student' | 'family' | 'sme' | 'group' | 'college';
export type PaymentPeriod = 'daily' | 'weekly' | 'monthly' | 'annual' | 'pack';

export interface IndiaPaymentPlan {
  id: string;
  name: string;
  audience: PaymentAudience;
  period: PaymentPeriod;
  priceInr: number;
  credits: number;
  description: string;
  features: string[];
}

export const INDIA_PAYMENT_PLANS: IndiaPaymentPlan[] = [
  {
    id: 'student-daily',
    name: 'Student Daily Saver',
    audience: 'student',
    period: 'daily',
    priceInr: 9,
    credits: 30,
    description: 'Daily study credits for assignments, notes and quick doubts.',
    features: ['30 credits', 'Valid for 1 day', 'UPI auto top-up optional'],
  },
  {
    id: 'student-weekly',
    name: 'Student Weekly Pack',
    audience: 'student',
    period: 'weekly',
    priceInr: 49,
    credits: 200,
    description: 'Weekly credits for exam prep, lab reports and coding practice.',
    features: ['200 credits', 'Valid for 7 days', 'Priority study templates'],
  },
  {
    id: 'student-monthly',
    name: 'Student Monthly Pro',
    audience: 'student',
    period: 'monthly',
    priceInr: 149,
    credits: 750,
    description: 'Monthly student plan covering semester, placement and exam prep.',
    features: ['750 credits', 'Valid for 30 days', 'Placement resume and mock interview'],
  },
  {
    id: 'student-credit-pack',
    name: 'Student Micro-Credit Pack',
    audience: 'student',
    period: 'pack',
    priceInr: 29,
    credits: 100,
    description: 'No-expiry micro-credit pack for students.',
    features: ['100 credits', 'No expiry', 'Use across all student tools'],
  },
  {
    id: 'family-weekly',
    name: 'Family Weekly',
    audience: 'family',
    period: 'weekly',
    priceInr: 79,
    credits: 300,
    description: 'Shared weekly credits for family documents, bills and learning.',
    features: ['300 credits', 'Valid for 7 days', 'Document AI and OCR'],
  },
  {
    id: 'family-monthly',
    name: 'Family Monthly',
    audience: 'family',
    period: 'monthly',
    priceInr: 249,
    credits: 1200,
    description: 'Monthly family plan for study, health records and household admin.',
    features: ['1200 credits', 'Valid for 30 days', 'Up to 4 family profiles'],
  },
  {
    id: 'family-credit-pack',
    name: 'Family Micro-Credit Pack',
    audience: 'family',
    period: 'pack',
    priceInr: 59,
    credits: 250,
    description: 'No-expiry credit pack for occasional family usage.',
    features: ['250 credits', 'No expiry', 'Share across family profiles'],
  },
  {
    id: 'sme-weekly',
    name: 'SME Weekly',
    audience: 'sme',
    period: 'weekly',
    priceInr: 199,
    credits: 800,
    description: 'Weekly credits for GST invoices, udhaar reminders and WhatsApp replies.',
    features: ['800 credits', 'Valid for 7 days', 'SME templates and connectors'],
  },
  {
    id: 'sme-monthly',
    name: 'SME Monthly Growth',
    audience: 'sme',
    period: 'monthly',
    priceInr: 599,
    credits: 3000,
    description: 'Monthly business plan for invoices, expenses, cashflow and reports.',
    features: ['3000 credits', 'Valid for 30 days', 'GST invoice and cashflow reports'],
  },
  {
    id: 'sme-credit-pack',
    name: 'SME Micro-Credit Pack',
    audience: 'sme',
    period: 'pack',
    priceInr: 149,
    credits: 600,
    description: 'No-expiry micro-credit pack for small businesses.',
    features: ['600 credits', 'No expiry', 'Use across all SME tools'],
  },
  {
    id: 'group-family-annual',
    name: 'Family & Friends Annual',
    audience: 'group',
    period: 'annual',
    priceInr: 1499,
    credits: 9000,
    description: 'Annual shared credits for families and small friend groups.',
    features: ['9000 credits', 'Valid for 365 days', 'Up to 6 profiles or seats'],
  },
  {
    id: 'group-seat-pack',
    name: 'Group Seat Pack',
    audience: 'group',
    period: 'pack',
    priceInr: 299,
    credits: 1200,
    description: 'No-expiry seat pack for a small family or study group.',
    features: ['1200 credits', 'No expiry', 'Up to 3 profiles or seats'],
  },
  {
    id: 'college-cohort-monthly',
    name: 'College Cohort Monthly',
    audience: 'college',
    period: 'monthly',
    priceInr: 1999,
    credits: 10000,
    description: 'Monthly cohort plan for colleges, classes and study groups.',
    features: [
      '10000 credits',
      'Valid for 30 days',
      'Up to 30 student seats',
      'Shared cohort pool',
    ],
  },
  {
    id: 'college-seat-pack',
    name: 'College Seat Pack',
    audience: 'college',
    period: 'pack',
    priceInr: 499,
    credits: 2000,
    description: 'No-expiry seat pack for a small college cohort or department.',
    features: ['2000 credits', 'No expiry', 'Up to 5 student seats'],
  },
];

export interface UpiConfig {
  configured: boolean;
  mode: 'live' | 'mock' | 'unconfigured';
  provider: string;
  vpa: string | null;
  payeeName: string;
}

export function resolveUpiConfig(env: NodeJS.ProcessEnv = process.env): UpiConfig {
  const vpa = typeof env.UPI_VPA === 'string' ? env.UPI_VPA.trim() : '';
  const provider = typeof env.UPI_PROVIDER === 'string' ? env.UPI_PROVIDER.trim() : '';
  const configured = Boolean(vpa && provider);
  const production = env.NODE_ENV === 'production';
  const mode = configured ? 'live' : production ? 'unconfigured' : 'mock';
  return {
    configured,
    mode,
    provider: configured ? provider : production ? provider || 'upi' : 'mock',
    vpa: configured ? vpa : production ? null : vpa || 'mock@baanzon',
    payeeName:
      (typeof env.UPI_PAYEE_NAME === 'string' && env.UPI_PAYEE_NAME.trim()) || 'Baanzon Chat',
  };
}

export interface UpiUriInput {
  pa: string;
  pn: string;
  am: number;
  tr: string;
  tn?: string;
  cu?: string;
}

const VPA_PATTERN = /^[a-zA-Z0-9._-]{2,}@[a-zA-Z0-9.-]{2,}$/;
const TR_PATTERN = /^[A-Za-z0-9_-]{1,35}$/;

export function normalizeAmountInr(value: unknown): number {
  const amount = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof amount !== 'number' || !Number.isFinite(amount)) {
    throw new CommerceError(400, 'amountInr must be a valid number');
  }
  if (amount < 1) {
    throw new CommerceError(400, 'amountInr must be at least 1 INR');
  }
  if (amount > 500000) {
    throw new CommerceError(400, 'amountInr must be at most 500000 INR');
  }
  const rounded = Math.round(amount * 100) / 100;
  if (Math.abs(rounded - amount) > 1e-9) {
    throw new CommerceError(400, 'amountInr can have at most 2 decimal places');
  }
  return rounded;
}

export function buildUpiUri(input: UpiUriInput): string {
  const pa = requireString(input.pa, 'pa', { maxLength: 100 });
  if (!VPA_PATTERN.test(pa)) {
    throw new CommerceError(400, 'pa must be a valid UPI VPA (name@bank)');
  }
  const pn = requireString(input.pn, 'pn', { maxLength: 100 });
  const am = normalizeAmountInr(input.am);
  const tr = requireString(input.tr, 'tr', { maxLength: 35 });
  if (!TR_PATTERN.test(tr)) {
    throw new CommerceError(400, 'tr must be alphanumeric (max 35 characters)');
  }
  const tn =
    typeof input.tn === 'string' && input.tn.trim() ? input.tn.trim().slice(0, 50) : undefined;
  const cu = (input.cu ?? 'INR').trim().toUpperCase();
  if (cu !== 'INR') {
    throw new CommerceError(400, 'cu must be INR');
  }
  const params = [
    `pa=${encodeURIComponent(pa)}`,
    `pn=${encodeURIComponent(pn)}`,
    `am=${encodeURIComponent(am.toFixed(2))}`,
    `cu=${cu}`,
    `tr=${encodeURIComponent(tr)}`,
  ];
  if (tn) {
    params.push(`tn=${encodeURIComponent(tn)}`);
  }
  return `upi://pay?${params.join('&')}`;
}

export interface IndiaPayment {
  id: string;
  planId: string | null;
  planName: string | null;
  amountInr: number;
  currency: 'INR';
  credits: number;
  purpose: string;
  status: 'pending' | 'paid' | 'refunded';
  provider: string;
  mode: string;
  tr: string;
  upiUri: string;
  qrPayload: string;
  providerTxnId: string | null;
  createdAt?: string;
  updatedAt?: string;
  paidAt: string | null;
  refundedAt?: string | null;
  refundReason?: string | null;
}

export function listIndiaPaymentPlans(): { plans: IndiaPaymentPlan[] } {
  return { plans: INDIA_PAYMENT_PLANS };
}

export function findIndiaPaymentPlan(planId: string): IndiaPaymentPlan {
  const plan = INDIA_PAYMENT_PLANS.find((item) => item.id === planId);
  if (!plan) {
    throw new CommerceError(404, `Unknown planId: ${planId}`);
  }
  return plan;
}

const findPlan = findIndiaPaymentPlan;

export async function createIndiaUpiPayment(params: {
  db: IndiaStore;
  userId: string;
  body: Record<string, unknown>;
  env?: NodeJS.ProcessEnv;
  now?: Date;
}): Promise<{ ok: true; payment: IndiaPayment; upiUri: string; qrPayload: string; mode: string }> {
  const { db, userId, body = {}, env = process.env } = params;
  const now = params.now ?? new Date();
  const config = resolveUpiConfig(env);
  if (config.mode === 'unconfigured') {
    throw new CommerceError(
      503,
      'UPI payments are not configured. Set UPI_VPA and UPI_PROVIDER on the server.',
    );
  }

  let plan: IndiaPaymentPlan | null = null;
  let amountInr: number;
  let credits: number;
  if (body.planId !== undefined && body.planId !== null && body.planId !== '') {
    plan = findPlan(requireString(body.planId, 'planId', { maxLength: 80 }));
    amountInr = plan.priceInr;
    credits = plan.credits;
  } else {
    amountInr = normalizeAmountInr(body.amountInr);
    credits = Math.floor(amountInr);
  }

  const purpose =
    typeof body.purpose === 'string' && body.purpose.trim()
      ? body.purpose.trim().slice(0, 50)
      : plan
        ? `Baanzon ${plan.name}`
        : 'Baanzon credits';

  const tr = `BZ${now.getTime().toString(36).toUpperCase()}${randomUUID()
    .replace(/-/g, '')
    .slice(0, 8)
    .toUpperCase()}`;
  const upiUri = buildUpiUri({
    pa: config.vpa as string,
    pn: config.payeeName,
    am: amountInr,
    tr,
    tn: purpose,
    cu: 'INR',
  });

  const data: Record<string, unknown> = {
    planId: plan?.id ?? null,
    planName: plan?.name ?? null,
    amountInr,
    currency: 'INR',
    credits,
    purpose,
    status: 'pending',
    provider: config.provider,
    mode: config.mode,
    tr,
    upiUri,
    qrPayload: upiUri,
    providerTxnId: null,
    paidAt: null,
  };
  const record = await db.createIndiaRecord(userId, 'india_payment', data);
  const payment = hydrateRecord<IndiaPayment>(record);
  return { ok: true, payment, upiUri, qrPayload: upiUri, mode: config.mode };
}

export async function verifyIndiaUpiPayment(params: {
  db: IndiaStore;
  userId: string;
  body: Record<string, unknown>;
  env?: NodeJS.ProcessEnv;
  now?: Date;
  fetchImpl?: typeof fetch;
}): Promise<{
  ok: true;
  payment: IndiaPayment;
  mode?: string;
  referralRewardCredits?: number;
}> {
  const { db, userId, body = {}, env = process.env } = params;
  const now = params.now ?? new Date();
  const paymentId = requireString(body.paymentId, 'paymentId', { maxLength: 100 });
  const record = await db.getIndiaRecord(userId, 'india_payment', paymentId);
  if (!record) {
    throw new CommerceError(404, 'Payment not found');
  }
  const payment = hydrateRecord<IndiaPayment>(record);
  if (payment.status === 'paid') {
    return { ok: true, payment, mode: payment.mode };
  }
  if (payment.status === 'refunded') {
    throw new CommerceError(409, 'Refunded payments cannot be verified again');
  }

  const config = resolveUpiConfig(env);
  if (config.mode === 'unconfigured') {
    throw new CommerceError(
      503,
      'UPI verification is not configured. Set UPI_VPA and UPI_PROVIDER on the server.',
    );
  }

  let providerTxnId: string | null = null;
  if (config.mode === 'mock') {
    providerTxnId =
      typeof body.providerTxnId === 'string' && body.providerTxnId.trim()
        ? body.providerTxnId.trim()
        : `MOCK-${payment.tr}`;
  } else {
    const supplied =
      typeof body.providerTxnId === 'string' && body.providerTxnId.trim()
        ? body.providerTxnId.trim()
        : '';
    const verifyUrl =
      typeof env.UPI_VERIFY_URL === 'string' && env.UPI_VERIFY_URL.trim()
        ? env.UPI_VERIFY_URL.trim()
        : '';
    if (verifyUrl) {
      const fetchFn = params.fetchImpl ?? fetch;
      let response: Response;
      try {
        response = await fetchFn(verifyUrl, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            provider: config.provider,
            tr: payment.tr,
            providerTxnId: supplied || undefined,
            amountInr: payment.amountInr,
          }),
        });
      } catch {
        throw new CommerceError(502, 'UPI provider verification request failed');
      }
      if (!response.ok) {
        throw new CommerceError(502, 'UPI provider verification failed');
      }
      const payload = (await response.json()) as {
        paid?: boolean;
        providerTxnId?: string;
      };
      if (!payload?.paid) {
        throw new CommerceError(400, 'Payment is not confirmed by the UPI provider');
      }
      providerTxnId =
        (typeof payload.providerTxnId === 'string' && payload.providerTxnId.trim()) ||
        supplied ||
        `UPI-${payment.tr}`;
    } else {
      if (!supplied) {
        throw new CommerceError(
          400,
          'providerTxnId is required to verify a live UPI payment when UPI_VERIFY_URL is not set',
        );
      }
      // shortcut: without UPI_VERIFY_URL the reference is trusted as supplied; add a provider
      // webhook or UPI_VERIFY_URL before scaling live payments.
      if (!/^[A-Za-z0-9._-]{6,64}$/.test(supplied)) {
        throw new CommerceError(
          400,
          'providerTxnId must be 6-64 characters (letters, digits, dot, underscore or hyphen)',
        );
      }
      providerTxnId = supplied;
    }
  }

  const paidPatch = {
    status: 'paid',
    providerTxnId,
    paidAt: now.toISOString(),
  };
  const updated = db.updateIndiaRecordIf
    ? await db.updateIndiaRecordIf(
        userId,
        'india_payment',
        payment.id,
        { status: 'pending' },
        paidPatch,
      )
    : await db.updateIndiaRecord(userId, 'india_payment', payment.id, paidPatch);
  if (!updated) {
    const latest = await db.getIndiaRecord(userId, 'india_payment', payment.id);
    if (!latest) {
      throw new CommerceError(404, 'Payment not found');
    }
    const latestPayment = hydrateRecord<IndiaPayment>(latest);
    if (latestPayment.status === 'paid') {
      return { ok: true, payment: latestPayment, mode: config.mode };
    }
    throw new CommerceError(404, 'Payment not found');
  }
  const paidPayment = hydrateRecord<IndiaPayment>(updated);
  if (paidPayment.planId) {
    await grantIndiaPlanCredits({
      db,
      userId,
      planId: paidPayment.planId,
      credits: paidPayment.credits,
      amountInr: paidPayment.amountInr,
      source: 'payment',
      referenceId: paidPayment.id,
      metadata: { tr: paidPayment.tr, providerTxnId },
      now,
    });
  }
  const rewardCredits = await rewardPendingReferral(db, userId, payment.id, now);
  return {
    ok: true,
    payment: paidPayment,
    mode: config.mode,
    ...(rewardCredits > 0 ? { referralRewardCredits: rewardCredits } : {}),
  };
}

export async function listIndiaPaymentTransactions(params: {
  db: IndiaStore;
  userId: string;
}): Promise<{ transactions: IndiaPayment[] }> {
  const records = await params.db.listIndiaRecords(params.userId, 'india_payment', {
    limit: 200,
  });
  return { transactions: records.map((record) => hydrateRecord<IndiaPayment>(record)) };
}

export const REFERRAL_KIND = 'india_referral';
export const REFERRAL_REWARD_CREDITS = 50;
const REFERRAL_CODE_PATTERN = /^BZ[A-Z0-9]{8}$/;

export type IndiaReferralRole = 'code' | 'applied';
export type IndiaReferralStatus = 'active' | 'pending' | 'rewarded' | 'reversed';

export interface IndiaReferral {
  id: string;
  role: IndiaReferralRole;
  code: string;
  status: IndiaReferralStatus;
  rewardCredits: number;
  paymentId?: string | null;
  appliedAt?: string;
  rewardedAt?: string | null;
  reversedAt?: string | null;
  reversalReason?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface IndiaReferralSummary {
  code: string;
  shareUrl: string;
  rewardCredits: number;
  totalRewardCredits: number;
  pendingCount: number;
  rewardedCount: number;
  referrals: IndiaReferral[];
}

function generateReferralCode(userId: string): string {
  const digest = createHash('sha256').update(userId).digest('hex').toUpperCase();
  return `BZ${digest.slice(0, 8)}`;
}

function referralShareUrl(code: string, env: NodeJS.ProcessEnv): string {
  const base =
    (typeof env.APP_PUBLIC_URL === 'string' && env.APP_PUBLIC_URL.trim()) ||
    (typeof env.PUBLIC_APP_URL === 'string' && env.PUBLIC_APP_URL.trim()) ||
    '';
  const path = `/register?ref=${encodeURIComponent(code)}`;
  return base ? `${base.replace(/\/+$/, '')}${path}` : path;
}

function summarizeReferral(
  code: string,
  applied: IndiaReferral[],
  env: NodeJS.ProcessEnv,
): IndiaReferralSummary {
  const rewarded = applied.filter((item) => item.status === 'rewarded');
  return {
    code,
    shareUrl: referralShareUrl(code, env),
    rewardCredits: REFERRAL_REWARD_CREDITS,
    totalRewardCredits: rewarded.reduce((sum, item) => sum + (Number(item.rewardCredits) || 0), 0),
    pendingCount: applied.filter((item) => item.status === 'pending').length,
    rewardedCount: rewarded.length,
    referrals: applied,
  };
}

async function loadReferralRecords(
  db: IndiaStore,
  userId: string,
): Promise<{ codeRecord: IndiaReferral | null; applied: IndiaReferral[] }> {
  const records = await db.listIndiaRecords(userId, REFERRAL_KIND, { limit: 200 });
  const hydrated = records.map((record) => hydrateRecord<IndiaReferral>(record));
  return {
    codeRecord: hydrated.find((item) => item.role === 'code') ?? null,
    applied: hydrated.filter((item) => item.role === 'applied'),
  };
}

async function ensureReferralCodeRecord(
  db: IndiaStore,
  userId: string,
  now: Date,
): Promise<IndiaReferral> {
  const { codeRecord } = await loadReferralRecords(db, userId);
  if (codeRecord) {
    return codeRecord;
  }
  const record = await db.createIndiaRecord(userId, REFERRAL_KIND, {
    role: 'code',
    code: generateReferralCode(userId),
    status: 'active',
    rewardCredits: REFERRAL_REWARD_CREDITS,
    createdAt: now.toISOString(),
  });
  return hydrateRecord<IndiaReferral>(record);
}

async function rewardPendingReferral(
  db: IndiaStore,
  userId: string,
  paymentId: string,
  now: Date,
): Promise<number> {
  const { applied } = await loadReferralRecords(db, userId);
  const pending = applied.find((item) => item.status === 'pending');
  if (!pending) {
    return 0;
  }
  const updated = await db.updateIndiaRecord(userId, REFERRAL_KIND, pending.id, {
    status: 'rewarded',
    rewardCredits: REFERRAL_REWARD_CREDITS,
    paymentId,
    rewardedAt: now.toISOString(),
  });
  return updated ? REFERRAL_REWARD_CREDITS : 0;
}

export async function getOrCreateReferral(params: {
  db: IndiaStore;
  userId: string;
  env?: NodeJS.ProcessEnv;
  now?: Date;
}): Promise<IndiaReferralSummary> {
  const { db, userId, env = process.env } = params;
  const now = params.now ?? new Date();
  const codeRecord = await ensureReferralCodeRecord(db, userId, now);
  const { applied } = await loadReferralRecords(db, userId);
  return summarizeReferral(codeRecord.code, applied, env);
}

export async function listReferrals(params: {
  db: IndiaStore;
  userId: string;
  env?: NodeJS.ProcessEnv;
  now?: Date;
}): Promise<IndiaReferralSummary> {
  return getOrCreateReferral(params);
}

export async function applyReferralCode(params: {
  db: IndiaStore;
  userId: string;
  body: Record<string, unknown>;
  env?: NodeJS.ProcessEnv;
  now?: Date;
}): Promise<{ ok: true; referral: IndiaReferral; summary: IndiaReferralSummary }> {
  const { db, userId, body = {}, env = process.env } = params;
  const now = params.now ?? new Date();
  const raw = requireString(body.code, 'code', { maxLength: 16 }).toUpperCase();
  if (!REFERRAL_CODE_PATTERN.test(raw)) {
    throw new CommerceError(
      400,
      'code must be a valid referral code (BZ followed by 8 characters)',
    );
  }
  const codeRecord = await ensureReferralCodeRecord(db, userId, now);
  if (raw === codeRecord.code) {
    throw new CommerceError(400, 'You cannot apply your own referral code');
  }
  const { applied } = await loadReferralRecords(db, userId);
  if (applied.some((item) => item.code === raw)) {
    throw new CommerceError(409, 'Referral code already applied');
  }
  const record = await db.createIndiaRecord(userId, REFERRAL_KIND, {
    role: 'applied',
    code: raw,
    status: 'pending',
    rewardCredits: REFERRAL_REWARD_CREDITS,
    paymentId: null,
    appliedAt: now.toISOString(),
    rewardedAt: null,
  });
  const referral = hydrateRecord<IndiaReferral>(record);
  return {
    ok: true,
    referral,
    summary: summarizeReferral(codeRecord.code, [...applied, referral], env),
  };
}

export interface IndiaCreditEntry {
  paymentId: string;
  tr: string;
  planId: string | null;
  planName: string | null;
  credits: number;
  amountInr: number;
  paidAt: string | null;
  createdAt?: string;
}

export function planExpiry(period: PaymentPeriod, now: Date): string | null {
  const days: Record<PaymentPeriod, number | null> = {
    daily: 1,
    weekly: 7,
    monthly: 30,
    annual: 365,
    pack: null,
  };
  const windowDays = days[period];
  if (windowDays == null) {
    return null;
  }
  return new Date(now.getTime() + windowDays * 24 * 60 * 60 * 1000).toISOString();
}

/**
 * Grants plan credits from a verified payment, an operator/plan activation or a
 * renewal. Idempotent when `referenceId` is supplied: a repeat call with the
 * same source + reference returns the existing grant instead of double
 * crediting. Payment-linked grants replace the matching paid-payment credit in
 * the balance calculation (see `computeIndiaCreditBalanceBreakdown`).
 */
export async function grantIndiaPlanCredits(params: {
  db: IndiaStore;
  userId: string;
  planId?: string | null;
  credits?: number;
  amountInr?: number | null;
  source?: IndiaCreditGrantSource;
  referenceId?: string | null;
  metadata?: Record<string, unknown>;
  now?: Date;
}): Promise<{
  ok: true;
  grant: IndiaCreditGrantEntry;
  created: boolean;
  balance: number;
}> {
  const { db, userId } = params;
  const now = params.now ?? new Date();
  const source: IndiaCreditGrantSource = params.source ?? 'plan';
  const plan =
    params.planId != null && params.planId !== ''
      ? findPlan(requireString(params.planId, 'planId', { maxLength: 80 }))
      : null;
  const credits = params.credits ?? plan?.credits;
  if (typeof credits !== 'number' || !Number.isFinite(credits) || credits <= 0) {
    throw new CommerceError(400, 'credits must be a positive number');
  }
  const referenceId =
    typeof params.referenceId === 'string' && params.referenceId.trim()
      ? params.referenceId.trim().slice(0, 120)
      : null;
  if (referenceId) {
    const existing = await listIndiaCreditGrants({ db, userId });
    const match = existing.find(
      (grant) =>
        grant.status === 'granted' && grant.source === source && grant.referenceId === referenceId,
    );
    if (match) {
      return {
        ok: true,
        grant: match,
        created: false,
        balance: await computeIndiaCreditBalance({ db, userId }),
      };
    }
  }
  const amountInr =
    typeof params.amountInr === 'number' && Number.isFinite(params.amountInr)
      ? params.amountInr
      : (plan?.priceInr ?? null);
  const record = await db.createIndiaRecord(userId, INDIA_CREDIT_GRANT_KIND, {
    planId: plan?.id ?? null,
    planName: plan?.name ?? null,
    credits: Math.floor(credits),
    amountInr,
    source,
    status: 'granted',
    referenceId,
    expiresAt: plan ? planExpiry(plan.period, now) : null,
    metadata: params.metadata ?? {},
    createdAt: now.toISOString(),
    revokedAt: null,
  });
  const grant = hydrateRecord<IndiaCreditGrantEntry>(record);
  return {
    ok: true,
    grant,
    created: true,
    balance: await computeIndiaCreditBalance({ db, userId }),
  };
}

/**
 * Renews a catalogue plan for a user, granting its credits and expiry window.
 * Internal/operator helper: not exposed as a public route because it does not
 * collect payment itself; call it only after verified payment or approval.
 */
export async function renewIndiaPlan(params: {
  db: IndiaStore;
  userId: string;
  planId: string;
  source?: Extract<IndiaCreditGrantSource, 'plan' | 'renewal'>;
  referenceId?: string | null;
  metadata?: Record<string, unknown>;
  now?: Date;
}): Promise<{
  ok: true;
  grant: IndiaCreditGrantEntry;
  created: boolean;
  balance: number;
}> {
  const plan = findPlan(requireString(params.planId, 'planId', { maxLength: 80 }));
  return grantIndiaPlanCredits({
    db: params.db,
    userId: params.userId,
    planId: plan.id,
    credits: plan.credits,
    amountInr: plan.priceInr,
    source: params.source ?? 'renewal',
    referenceId: params.referenceId ?? null,
    metadata: params.metadata,
    now: params.now,
  });
}

export async function getIndiaPaymentCredits(params: { db: IndiaStore; userId: string }): Promise<{
  balance: number;
  currency: 'INR';
  totalSpentInr: number;
  usedCredits: number;
  credits: IndiaCreditEntry[];
  usage: IndiaCreditUsageEntry[];
  referralRewards: { total: number; count: number };
  grants: IndiaCreditGrantEntry[];
}> {
  const { transactions } = await listIndiaPaymentTransactions(params);
  const paid = transactions.filter((txn) => txn.status === 'paid');
  const credits: IndiaCreditEntry[] = paid.map((txn) => ({
    paymentId: txn.id,
    tr: txn.tr,
    planId: txn.planId,
    planName: txn.planName,
    credits: txn.credits,
    amountInr: txn.amountInr,
    paidAt: txn.paidAt,
    createdAt: txn.createdAt,
  }));
  const [usage, breakdown] = await Promise.all([
    listIndiaCreditUsage(params),
    computeIndiaCreditBalanceBreakdown(params),
  ]);
  return {
    balance: breakdown.balance,
    currency: 'INR',
    totalSpentInr: paid.reduce((sum, txn) => sum + txn.amountInr, 0),
    usedCredits: breakdown.usedCredits,
    credits,
    usage,
    referralRewards: { total: breakdown.referralCredits, count: breakdown.referralCount },
    grants: breakdown.grants,
  };
}
