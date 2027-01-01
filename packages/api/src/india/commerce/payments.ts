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
import {
  CommerceError,
  hydrateRecord,
  requireString,
  type IndiaStore,
  type IndiaStoreRecord,
} from './errors';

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
  /** Included seats for group/college/family plans (defaults to 1). */
  seats?: number;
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
    seats: 4,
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
    seats: 5,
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
    seats: 6,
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
    seats: 3,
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
    seats: 30,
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
    seats: 5,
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
const UPI_REFERENCE_PATTERN = /^[A-Za-z0-9._-]{6,64}$/;

function firstNonEmptyString(...values: unknown[]): string | null {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) {
      return value.trim();
    }
  }
  return null;
}

/** Returns undefined when the provider omitted the amount, null when it is invalid. */
function parseResponseAmount(value: unknown): number | null | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const amount = typeof value === 'string' ? Number(value) : value;
  if (typeof amount !== 'number' || !Number.isFinite(amount)) return null;
  return Math.round(amount * 100) / 100;
}

type IndiaPaymentLookupStore = IndiaStore & {
  findIndiaRecordsByFilter?: (
    kind: string,
    filter: Record<string, unknown>,
  ) => Promise<IndiaStoreRecord[]>;
};

function isDuplicateKeyError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = (error as { code?: unknown }).code;
  return code === 11000 || code === 11001;
}

async function paymentReferenceAlreadyUsed(params: {
  db: IndiaStore;
  userId: string;
  paymentId: string;
  reference: string;
}): Promise<boolean> {
  const { db, userId, paymentId, reference } = params;
  const lookup = (db as IndiaPaymentLookupStore).findIndiaRecordsByFilter;
  const records =
    typeof lookup === 'function'
      ? await lookup('india_payment', { providerTxnId: reference })
      : await db.listIndiaRecords(userId, 'india_payment', {
          limit: 200,
          filter: { providerTxnId: reference },
        });
  return records.some((record) => {
    if (record.id === paymentId) return false;
    return record.data?.providerTxnId === reference;
  });
}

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
  status: 'pending' | 'paid' | 'partially_refunded' | 'refunded';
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
  refundedAmountInr?: number;
  refundedCredits?: number;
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
  planInvoice?: IndiaPlanInvoice;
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
    if (!verifyUrl) {
      // Fail closed: never trust a client-supplied UTR as proof of payment.
      throw new CommerceError(
        503,
        'UPI verification is not configured. Set UPI_VERIFY_URL on the server.',
      );
    }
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
    const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    if (!payload || typeof payload !== 'object') {
      throw new CommerceError(502, 'UPI provider verification returned an invalid response');
    }
    if (!payload.paid) {
      throw new CommerceError(400, 'Payment is not confirmed by the UPI provider');
    }
    const responseAmount = parseResponseAmount(payload.amountInr ?? payload.amount);
    if (responseAmount === null) {
      throw new CommerceError(400, 'UPI provider returned an invalid payment amount');
    }
    if (typeof responseAmount === 'number' && Math.abs(responseAmount - payment.amountInr) > 1e-9) {
      throw new CommerceError(400, 'Payment amount does not match the UPI provider verification');
    }
    const responseTr = firstNonEmptyString(payload.tr, payload.paymentReference);
    if (responseTr && responseTr !== payment.tr) {
      throw new CommerceError(
        400,
        'Payment reference does not match the UPI provider verification',
      );
    }
    const responseRef = firstNonEmptyString(
      payload.providerTxnId,
      payload.utr,
      payload.txnId,
      payload.transactionId,
    );
    if (responseRef && supplied && responseRef !== supplied) {
      throw new CommerceError(
        400,
        'Transaction reference does not match the UPI provider verification',
      );
    }
    const reference = responseRef || supplied;
    if (!reference) {
      throw new CommerceError(
        400,
        'UPI provider verification did not return a transaction reference',
      );
    }
    if (!UPI_REFERENCE_PATTERN.test(reference)) {
      throw new CommerceError(
        400,
        'providerTxnId must be 6-64 characters (letters, digits, dot, underscore or hyphen)',
      );
    }
    providerTxnId = reference;
  }
  if (!providerTxnId) {
    throw new CommerceError(400, 'A UPI transaction reference is required');
  }
  if (
    await paymentReferenceAlreadyUsed({
      db,
      userId,
      paymentId: payment.id,
      reference: providerTxnId,
    })
  ) {
    throw new CommerceError(409, 'This UPI transaction reference has already been used');
  }

  const paidPatch = {
    status: 'paid',
    providerTxnId,
    paidAt: now.toISOString(),
  };
  let updated;
  try {
    updated = db.updateIndiaRecordIf
      ? await db.updateIndiaRecordIf(
          userId,
          'india_payment',
          payment.id,
          { status: 'pending' },
          paidPatch,
        )
      : await db.updateIndiaRecord(userId, 'india_payment', payment.id, paidPatch);
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw new CommerceError(409, 'This UPI transaction reference has already been used');
    }
    throw error;
  }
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
  let planInvoice: IndiaPlanInvoice | undefined;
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
    try {
      const invoiceResult = await generateIndiaPlanInvoice({
        db,
        userId,
        planId: paidPayment.planId,
        amountInr: paidPayment.amountInr,
        referenceId: paidPayment.id,
        now,
      });
      planInvoice = invoiceResult.invoice;
    } catch {
      // plan invoice is idempotent/best-effort after payment is already marked paid
    }
  }
  const rewardCredits = await rewardPendingReferral(db, userId, payment.id, now, env);
  return {
    ok: true,
    payment: paidPayment,
    mode: config.mode,
    ...(rewardCredits > 0 ? { referralRewardCredits: rewardCredits } : {}),
    ...(planInvoice ? { planInvoice } : {}),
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
const DAY_MS = 24 * 60 * 60 * 1000;

export interface IndiaReferralConfig {
  rewardCredits: number;
  referrerRewardCredits: number;
  expiryDays: number;
  maxPerDay: number;
  campaignCap: number;
}

function positiveInt(value: string | undefined, fallback: number, allowZero = false): number {
  if (typeof value !== 'string' || !value.trim()) return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < (allowZero ? 0 : 1)) return fallback;
  return Math.floor(parsed);
}

export function resolveReferralConfig(env: NodeJS.ProcessEnv = process.env): IndiaReferralConfig {
  const rewardCredits = positiveInt(env.REFERRAL_REWARD_CREDITS, REFERRAL_REWARD_CREDITS);
  return {
    rewardCredits,
    referrerRewardCredits: positiveInt(env.REFERRAL_REFERRER_REWARD_CREDITS, rewardCredits, true),
    expiryDays: positiveInt(env.REFERRAL_EXPIRY_DAYS, 30),
    maxPerDay: positiveInt(env.REFERRAL_MAX_PER_DAY, 10),
    campaignCap: positiveInt(env.REFERRAL_CAMPAIGN_CAP, 100, true),
  };
}

export type IndiaReferralRole = 'code' | 'applied' | 'referrer';
export type IndiaReferralStatus = 'active' | 'pending' | 'rewarded' | 'reversed' | 'expired';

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
  expiresAt?: string | null;
  expiredAt?: string | null;
  referrerUserId?: string | null;
  refereeUserId?: string | null;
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
  rewardCredits: number = REFERRAL_REWARD_CREDITS,
): IndiaReferralSummary {
  const rewarded = applied.filter((item) => item.status === 'rewarded');
  return {
    code,
    shareUrl: referralShareUrl(code, env),
    rewardCredits,
    totalRewardCredits: rewarded.reduce((sum, item) => sum + (Number(item.rewardCredits) || 0), 0),
    pendingCount: applied.filter((item) => item.status === 'pending').length,
    rewardedCount: rewarded.length,
    referrals: applied,
  };
}

type IndiaReferralGlobalStore = IndiaStore & {
  findIndiaRecordsByFilter?: (
    kind: string,
    filter: Record<string, unknown>,
  ) => Promise<Array<IndiaStoreRecord & { user?: string }>>;
};

async function lookupGlobalReferrals(
  db: IndiaStore,
  filter: Record<string, unknown>,
): Promise<Array<IndiaStoreRecord & { user?: string }> | null> {
  const lookup = (db as IndiaReferralGlobalStore).findIndiaRecordsByFilter;
  if (typeof lookup !== 'function') return null;
  try {
    return await lookup(REFERRAL_KIND, filter);
  } catch {
    return null;
  }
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
  env: NodeJS.ProcessEnv = process.env,
): Promise<number> {
  const config = resolveReferralConfig(env);
  const { applied } = await loadReferralRecords(db, userId);
  const pendingList = applied
    .filter((item) => item.status === 'pending')
    .sort((a, b) =>
      String(a.appliedAt ?? a.createdAt ?? '').localeCompare(
        String(b.appliedAt ?? b.createdAt ?? ''),
      ),
    );
  const nowIso = now.toISOString();
  let pending: IndiaReferral | undefined;
  for (const candidate of pendingList) {
    if (candidate.expiresAt && candidate.expiresAt < nowIso) {
      await db.updateIndiaRecord(userId, REFERRAL_KIND, candidate.id, {
        status: 'expired',
        expiredAt: nowIso,
        updatedAt: nowIso,
      });
      continue;
    }
    pending = candidate;
    break;
  }
  if (!pending) {
    return 0;
  }
  if (config.campaignCap > 0) {
    const globalRewarded = await lookupGlobalReferrals(db, {
      role: 'applied',
      code: pending.code,
      status: 'rewarded',
    });
    const rewardedCount =
      globalRewarded !== null
        ? globalRewarded.length
        : applied.filter((item) => item.code === pending!.code && item.status === 'rewarded')
            .length;
    if (rewardedCount >= config.campaignCap) {
      await db.updateIndiaRecord(userId, REFERRAL_KIND, pending.id, {
        status: 'expired',
        expiredAt: nowIso,
        updatedAt: nowIso,
      });
      return 0;
    }
  }
  const updated = await db.updateIndiaRecord(userId, REFERRAL_KIND, pending.id, {
    status: 'rewarded',
    rewardCredits: config.rewardCredits,
    paymentId,
    rewardedAt: nowIso,
    updatedAt: nowIso,
  });
  if (!updated) {
    return 0;
  }
  const referrerUserId =
    typeof pending.referrerUserId === 'string' && pending.referrerUserId
      ? pending.referrerUserId
      : null;
  if (referrerUserId && referrerUserId !== userId && config.referrerRewardCredits > 0) {
    try {
      const referrerRecords = await db.listIndiaRecords(referrerUserId, REFERRAL_KIND, {
        limit: 200,
      });
      const existing = referrerRecords.find(
        (record) =>
          record.data?.role === 'referrer' &&
          record.data?.refereeUserId === userId &&
          record.data?.status === 'pending',
      );
      const patch = {
        status: 'rewarded',
        rewardCredits: config.referrerRewardCredits,
        paymentId,
        rewardedAt: nowIso,
        updatedAt: nowIso,
      };
      if (existing) {
        await db.updateIndiaRecord(referrerUserId, REFERRAL_KIND, existing.id, patch);
      } else {
        await db.createIndiaRecord(referrerUserId, REFERRAL_KIND, {
          role: 'referrer',
          code: pending.code,
          refereeUserId: userId,
          referrerUserId,
          appliedAt: pending.appliedAt ?? nowIso,
          ...patch,
        });
      }
    } catch {
      // referrer ledger is user-scoped; failure must not block applicant reward
    }
  }
  return config.rewardCredits;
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
  return summarizeReferral(codeRecord.code, applied, env, resolveReferralConfig(env).rewardCredits);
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
  const config = resolveReferralConfig(env);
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
  const dayAgo = now.getTime() - DAY_MS;
  const recentAttempts = applied.filter((item) => {
    const at = Date.parse(String(item.appliedAt ?? item.createdAt ?? ''));
    return Number.isFinite(at) && at >= dayAgo;
  }).length;
  if (recentAttempts >= config.maxPerDay) {
    throw new CommerceError(429, 'Too many referral attempts; try again later', {
      code: 'referral_velocity_limit',
      limit: config.maxPerDay,
    });
  }
  let referrerUserId: string | null = null;
  const globalCodes = await lookupGlobalReferrals(db, { role: 'code', code: raw });
  if (globalCodes !== null) {
    const match = globalCodes.find(
      (record) =>
        record.data?.role === 'code' &&
        String(record.data?.code ?? '').toUpperCase() === raw &&
        typeof record.user === 'string' &&
        record.user,
    );
    if (!match) {
      throw new CommerceError(404, 'Referral code not found');
    }
    if (match.user === userId) {
      throw new CommerceError(400, 'You cannot apply your own referral code');
    }
    referrerUserId = match.user ?? null;
  }
  if (referrerUserId && config.campaignCap > 0) {
    const globalRewarded = await lookupGlobalReferrals(db, {
      role: 'applied',
      code: raw,
      status: 'rewarded',
    });
    if (globalRewarded && globalRewarded.length >= config.campaignCap) {
      throw new CommerceError(409, 'Referral campaign cap reached', {
        code: 'referral_campaign_cap',
        cap: config.campaignCap,
      });
    }
  }
  const appliedAt = now.toISOString();
  const expiresAt = new Date(now.getTime() + config.expiryDays * DAY_MS).toISOString();
  const record = await db.createIndiaRecord(userId, REFERRAL_KIND, {
    role: 'applied',
    code: raw,
    status: 'pending',
    rewardCredits: config.rewardCredits,
    paymentId: null,
    appliedAt,
    rewardedAt: null,
    expiresAt,
    referrerUserId,
  });
  if (referrerUserId) {
    try {
      await db.createIndiaRecord(referrerUserId, REFERRAL_KIND, {
        role: 'referrer',
        code: codeRecord.code,
        status: 'pending',
        rewardCredits: config.referrerRewardCredits,
        paymentId: null,
        refereeUserId: userId,
        referrerUserId,
        appliedAt,
        rewardedAt: null,
        expiresAt,
      });
    } catch {
      // referrer ledger is user-scoped; failure must not block the applicant
    }
  }
  const referral = hydrateRecord<IndiaReferral>(record);
  return {
    ok: true,
    referral,
    summary: summarizeReferral(codeRecord.code, [...applied, referral], env, config.rewardCredits),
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

export const INDIA_PLAN_SEAT_KIND = 'india_plan_seat';
export const INDIA_PLAN_INVOICE_KIND = 'india_plan_invoice';

export interface IndiaPlanSeat {
  id: string;
  planId: string;
  planName: string;
  seatIndex: number;
  name: string;
  email: string;
  userId: string | null;
  status: 'active' | 'released';
  referenceId: string | null;
  assignedAt: string;
  releasedAt?: string | null;
}

export interface IndiaPlanSeatInput {
  name?: string;
  email?: string;
  userId?: string;
}

function roundInr(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function toPlanSeat(record: IndiaStoreRecord): IndiaPlanSeat {
  const data = record.data ?? {};
  return {
    id: record.id,
    planId: String(data.planId ?? ''),
    planName: String(data.planName ?? ''),
    seatIndex: Number(data.seatIndex) || 0,
    name: String(data.name ?? ''),
    email: String(data.email ?? ''),
    userId: typeof data.userId === 'string' && data.userId ? data.userId : null,
    status: data.status === 'released' ? 'released' : 'active',
    referenceId: typeof data.referenceId === 'string' && data.referenceId ? data.referenceId : null,
    assignedAt: String(data.assignedAt ?? record.createdAt ?? ''),
    releasedAt: typeof data.releasedAt === 'string' ? data.releasedAt : null,
  };
}

export async function listIndiaPlanSeats(params: {
  db: IndiaStore;
  userId: string;
  planId?: string;
  includeReleased?: boolean;
}): Promise<{ seats: IndiaPlanSeat[]; planId?: string; seatLimit?: number }> {
  const records = await params.db.listIndiaRecords(params.userId, INDIA_PLAN_SEAT_KIND, {
    limit: 200,
  });
  let seats = records.map(toPlanSeat);
  if (params.planId) {
    seats = seats.filter((seat) => seat.planId === params.planId);
  }
  if (!params.includeReleased) {
    seats = seats.filter((seat) => seat.status === 'active');
  }
  seats.sort((a, b) => a.planId.localeCompare(b.planId) || a.seatIndex - b.seatIndex);
  const planId = params.planId ?? seats[0]?.planId;
  const plan = planId ? INDIA_PAYMENT_PLANS.find((item) => item.id === planId) : undefined;
  return {
    seats,
    ...(planId ? { planId } : {}),
    ...(plan ? { seatLimit: plan.seats ?? 1 } : {}),
  };
}

/**
 * Allocates seats for a group/college/SME plan up to the plan's seat limit.
 * Idempotent when `referenceId` is supplied: repeats return the seats created
 * for that reference without allocating more.
 */
export async function allocateIndiaPlanSeats(params: {
  db: IndiaStore;
  userId: string;
  planId: unknown;
  seats: unknown;
  referenceId?: unknown;
  now?: Date;
}): Promise<{
  ok: true;
  idempotent: boolean;
  planId: string;
  planName: string;
  seatLimit: number;
  allocated: IndiaPlanSeat[];
  seats: IndiaPlanSeat[];
}> {
  const { db, userId } = params;
  const now = params.now ?? new Date();
  const planId = requireString(params.planId, 'planId', { maxLength: 80 });
  const plan = findPlan(planId);
  const seatLimit = plan.seats ?? 1;
  if (!Array.isArray(params.seats) || params.seats.length === 0) {
    throw new CommerceError(400, 'seats must be a non-empty array');
  }
  if (params.seats.length > seatLimit) {
    throw new CommerceError(409, `Plan ${plan.name} allows at most ${seatLimit} seat(s)`, {
      code: 'seat_limit_exceeded',
      seatLimit,
    });
  }
  const referenceId =
    typeof params.referenceId === 'string' && params.referenceId.trim()
      ? params.referenceId.trim().slice(0, 120)
      : null;
  const records = await db.listIndiaRecords(userId, INDIA_PLAN_SEAT_KIND, { limit: 200 });
  const planSeats = records.map(toPlanSeat).filter((seat) => seat.planId === planId);
  if (referenceId) {
    const existing = planSeats.filter(
      (seat) => seat.status === 'active' && seat.referenceId === referenceId,
    );
    if (existing.length > 0) {
      return {
        ok: true,
        idempotent: true,
        planId,
        planName: plan.name,
        seatLimit,
        allocated: existing,
        seats: planSeats.filter((seat) => seat.status === 'active'),
      };
    }
  }
  const active = planSeats.filter((seat) => seat.status === 'active');
  const normalized: IndiaPlanSeatInput[] = params.seats.map((raw, index) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new CommerceError(400, `seats[${index}] must be an object`);
    }
    const item = raw as Record<string, unknown>;
    const name = typeof item.name === 'string' ? item.name.trim().slice(0, 120) : '';
    const email =
      typeof item.email === 'string' ? item.email.trim().toLowerCase().slice(0, 160) : '';
    const seatUserId = typeof item.userId === 'string' ? item.userId.trim().slice(0, 100) : '';
    if (!name && !email && !seatUserId) {
      throw new CommerceError(400, `seats[${index}] needs a name, email or userId`);
    }
    return {
      ...(name ? { name } : {}),
      ...(email ? { email } : {}),
      ...(seatUserId ? { userId: seatUserId } : {}),
    };
  });
  const seen = new Set(
    active.flatMap((seat) => [seat.email, seat.userId].filter(Boolean).map((v) => String(v))),
  );
  for (const seat of normalized) {
    const key = seat.email || seat.userId || '';
    if (key && seen.has(key)) {
      throw new CommerceError(409, 'Duplicate seat already allocated or repeated in request', {
        code: 'duplicate_seat',
      });
    }
    if (key) seen.add(key);
  }
  if (active.length + normalized.length > seatLimit) {
    throw new CommerceError(409, `Plan ${plan.name} allows at most ${seatLimit} seat(s)`, {
      code: 'seat_limit_exceeded',
      seatLimit,
    });
  }
  const usedIndexes = new Set(active.map((seat) => seat.seatIndex));
  const nextIndex = (): number => {
    for (let i = 1; i <= seatLimit; i += 1) {
      if (!usedIndexes.has(i)) {
        usedIndexes.add(i);
        return i;
      }
    }
    return seatLimit + 1;
  };
  const assignedAt = now.toISOString();
  const allocated: IndiaPlanSeat[] = [];
  for (const seat of normalized) {
    const record = await db.createIndiaRecord(userId, INDIA_PLAN_SEAT_KIND, {
      planId,
      planName: plan.name,
      seatIndex: nextIndex(),
      name: seat.name ?? '',
      email: seat.email ?? '',
      userId: seat.userId ?? null,
      status: 'active',
      referenceId,
      assignedAt,
      releasedAt: null,
    });
    allocated.push(toPlanSeat(record));
  }
  return {
    ok: true,
    idempotent: false,
    planId,
    planName: plan.name,
    seatLimit,
    allocated,
    seats: [...active, ...allocated],
  };
}

export async function releaseIndiaPlanSeat(params: {
  db: IndiaStore;
  userId: string;
  seatId: unknown;
  now?: Date;
}): Promise<{ ok: true; idempotent: boolean; seat: IndiaPlanSeat }> {
  const { db, userId } = params;
  const now = params.now ?? new Date();
  const seatId = requireString(params.seatId, 'seatId', { maxLength: 100 });
  const record = await db.getIndiaRecord(userId, INDIA_PLAN_SEAT_KIND, seatId);
  if (!record) {
    throw new CommerceError(404, `Unknown seat: ${seatId}`);
  }
  const seat = toPlanSeat(record);
  if (seat.status === 'released') {
    return { ok: true, idempotent: true, seat };
  }
  const updated = await db.updateIndiaRecord(userId, INDIA_PLAN_SEAT_KIND, seatId, {
    status: 'released',
    releasedAt: now.toISOString(),
  });
  if (!updated) {
    throw new CommerceError(404, `Unknown seat: ${seatId}`);
  }
  return { ok: true, idempotent: false, seat: toPlanSeat(updated) };
}

export interface IndiaPlanProration {
  planId: string;
  planName: string;
  priceInr: number;
  seats: number;
  totalDays: number;
  remainingDays: number;
  unusedRatio: number;
  proratedCreditInr: number;
  proratedChargeInr: number;
}

/**
 * Pure mid-cycle proration helper: the unused fraction of the current period
 * is credited against the next plan (upgrade/downgrade/seat change).
 */
export function calculateIndiaPlanProration(input: {
  planId: string;
  periodStart: string | Date;
  periodEnd: string | Date;
  changeAt?: string | Date;
  seats?: number;
}): IndiaPlanProration {
  const planId = requireString(input.planId, 'planId', { maxLength: 80 });
  const plan = findPlan(planId);
  const start = new Date(input.periodStart);
  const end = new Date(input.periodEnd);
  const change = input.changeAt !== undefined ? new Date(input.changeAt) : new Date();
  if (
    Number.isNaN(start.getTime()) ||
    Number.isNaN(end.getTime()) ||
    Number.isNaN(change.getTime())
  ) {
    throw new CommerceError(400, 'periodStart, periodEnd and changeAt must be valid dates');
  }
  if (end.getTime() <= start.getTime()) {
    throw new CommerceError(400, 'periodEnd must be after periodStart');
  }
  const seatCount = Math.max(1, Math.floor(input.seats ?? 1));
  const totalDays = Math.max(1, Math.ceil((end.getTime() - start.getTime()) / DAY_MS));
  const remainingMs =
    Math.min(end.getTime(), Math.max(start.getTime(), change.getTime())) - start.getTime();
  const remainingDays = Math.max(
    0,
    Math.ceil((end.getTime() - Math.max(start.getTime(), change.getTime())) / DAY_MS),
  );
  const unusedRatio = remainingMs <= 0 ? 0 : Math.min(1, Math.max(0, remainingDays / totalDays));
  const prorated = roundInr(plan.priceInr * seatCount * unusedRatio);
  return {
    planId,
    planName: plan.name,
    priceInr: plan.priceInr,
    seats: seatCount,
    totalDays,
    remainingDays,
    unusedRatio: Math.round(unusedRatio * 10000) / 10000,
    proratedCreditInr: prorated,
    proratedChargeInr: prorated,
  };
}

export interface IndiaPlanInvoice {
  id?: string;
  invoiceNumber: string;
  date: string;
  planId: string;
  planName: string;
  userId: string;
  subscriptionId: string | null;
  referenceId: string | null;
  amountInr: number;
  currency: 'INR';
  gstRate: number;
  taxableValueInr: number;
  cgst: number;
  sgst: number;
  igst: number;
  totalGstInr: number;
  grandTotalInr: number;
  interState: boolean;
  placeOfSupply: string;
  sellerGstin: string;
  buyerGstin: string;
  status: 'issued' | 'cancelled';
  createdAt?: string;
}

function indiaMonthPeriod(now: Date): string {
  const ist = new Date(now.getTime() + 330 * 60 * 1000);
  return `${ist.getUTCFullYear()}${String(ist.getUTCMonth() + 1).padStart(2, '0')}`;
}

function indiaDateOnly(now: Date): string {
  return new Date(now.getTime() + 330 * 60 * 1000).toISOString().slice(0, 10);
}

function planStateKey(state?: string): string {
  return String(state ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/**
 * Generates a plan-level GST invoice (plan prices are GST-inclusive). Idempotent
 * per `referenceId`; used on verified plan payments and recurring renewals.
 */
export async function generateIndiaPlanInvoice(params: {
  db: IndiaStore;
  userId: string;
  planId: unknown;
  planName?: string | null;
  amountInr?: number | null;
  referenceId?: string | null;
  subscriptionId?: string | null;
  gstRate?: number;
  sellerState?: string;
  buyerState?: string;
  sellerGstin?: string;
  buyerGstin?: string;
  nextInvoiceNumber?: (params: { planId: string; now: Date; prefix: string }) => Promise<string>;
  now?: Date;
}): Promise<{ ok: true; created: boolean; invoice: IndiaPlanInvoice }> {
  const { db, userId } = params;
  const now = params.now ?? new Date();
  const planId = requireString(params.planId, 'planId', { maxLength: 80 });
  const knownPlan = INDIA_PAYMENT_PLANS.find((item) => item.id === planId);
  const customPlanName =
    typeof params.planName === 'string' && params.planName.trim()
      ? params.planName.trim().slice(0, 120)
      : null;
  if (!knownPlan && !customPlanName) {
    throw new CommerceError(404, `Unknown planId: ${planId}`);
  }
  const plan = knownPlan ?? {
    id: planId,
    name: customPlanName as string,
    priceInr: 0,
  };
  const referenceId =
    typeof params.referenceId === 'string' && params.referenceId.trim()
      ? params.referenceId.trim().slice(0, 120)
      : null;
  const existingRecords = await db.listIndiaRecords(userId, INDIA_PLAN_INVOICE_KIND, {
    limit: 200,
  });
  if (referenceId) {
    const existing = existingRecords.find(
      (record) => record.data?.referenceId === referenceId && record.data?.status !== 'cancelled',
    );
    if (existing) {
      return {
        ok: true,
        created: false,
        invoice: hydrateRecord<IndiaPlanInvoice>(existing),
      };
    }
  }
  const amountInr =
    typeof params.amountInr === 'number' &&
    Number.isFinite(params.amountInr) &&
    params.amountInr > 0
      ? roundInr(params.amountInr)
      : plan.priceInr;
  if (!(amountInr > 0)) {
    throw new CommerceError(400, 'amountInr must be greater than 0');
  }
  const gstRate =
    typeof params.gstRate === 'number' && Number.isFinite(params.gstRate) && params.gstRate >= 0
      ? params.gstRate
      : 18;
  const taxableValueInr = roundInr((amountInr * 100) / (100 + gstRate));
  const totalGstInr = roundInr(amountInr - taxableValueInr);
  const sellerState = params.sellerState?.trim() || '';
  const buyerState = params.buyerState?.trim() || '';
  const interState = Boolean(
    sellerState && buyerState && planStateKey(sellerState) !== planStateKey(buyerState),
  );
  const cgst = interState ? 0 : roundInr(totalGstInr / 2);
  const sgst = interState ? 0 : roundInr(totalGstInr - cgst);
  const igst = interState ? totalGstInr : 0;
  const period = indiaMonthPeriod(now);
  const prefix = `BZP-${period}-`;
  let invoiceNumber = '';
  if (params.nextInvoiceNumber) {
    invoiceNumber = await params.nextInvoiceNumber({ planId: plan.id, now, prefix });
  } else {
    let maxSeq = 0;
    for (const record of existingRecords) {
      const number = String(record.data?.invoiceNumber ?? '');
      if (!number.startsWith(prefix)) continue;
      const seq = Number.parseInt(number.slice(prefix.length), 10);
      if (Number.isFinite(seq)) maxSeq = Math.max(maxSeq, seq);
    }
    invoiceNumber = `${prefix}${String(maxSeq + 1).padStart(4, '0')}`;
  }
  const invoiceData = {
    invoiceNumber,
    date: indiaDateOnly(now),
    planId: plan.id,
    planName: plan.name,
    userId,
    subscriptionId: params.subscriptionId ?? null,
    referenceId,
    amountInr,
    currency: 'INR',
    gstRate,
    taxableValueInr,
    cgst,
    sgst,
    igst,
    totalGstInr,
    grandTotalInr: amountInr,
    interState,
    placeOfSupply: buyerState || sellerState || 'Maharashtra',
    sellerGstin: String(params.sellerGstin ?? '')
      .trim()
      .toUpperCase(),
    buyerGstin: String(params.buyerGstin ?? '')
      .trim()
      .toUpperCase(),
    status: 'issued',
    createdAt: now.toISOString(),
  };
  const record = await db.createIndiaRecord(userId, INDIA_PLAN_INVOICE_KIND, invoiceData);
  return { ok: true, created: true, invoice: hydrateRecord<IndiaPlanInvoice>(record) };
}

export async function listIndiaPlanInvoices(params: {
  db: IndiaStore;
  userId: string;
}): Promise<{ invoices: IndiaPlanInvoice[] }> {
  const records = await params.db.listIndiaRecords(params.userId, INDIA_PLAN_INVOICE_KIND, {
    limit: 200,
  });
  return { invoices: records.map((record) => hydrateRecord<IndiaPlanInvoice>(record)) };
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
