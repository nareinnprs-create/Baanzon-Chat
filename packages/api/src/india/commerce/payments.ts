import { randomUUID } from 'crypto';
import { CommerceError, hydrateRecord, requireString, type IndiaStore } from './errors';

export type PaymentAudience = 'student' | 'family' | 'sme';
export type PaymentPeriod = 'daily' | 'weekly' | 'monthly' | 'pack';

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
  status: 'pending' | 'paid';
  provider: string;
  mode: string;
  tr: string;
  upiUri: string;
  qrPayload: string;
  providerTxnId: string | null;
  createdAt?: string;
  updatedAt?: string;
  paidAt: string | null;
}

export function listIndiaPaymentPlans(): { plans: IndiaPaymentPlan[] } {
  return { plans: INDIA_PAYMENT_PLANS };
}

function findPlan(planId: string): IndiaPaymentPlan {
  const plan = INDIA_PAYMENT_PLANS.find((item) => item.id === planId);
  if (!plan) {
    throw new CommerceError(404, `Unknown planId: ${planId}`);
  }
  return plan;
}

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
}): Promise<{ ok: true; payment: IndiaPayment; mode?: string }> {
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
      providerTxnId = supplied;
    }
  }

  const updated = await db.updateIndiaRecord(userId, 'india_payment', payment.id, {
    status: 'paid',
    providerTxnId,
    paidAt: now.toISOString(),
  });
  if (!updated) {
    throw new CommerceError(404, 'Payment not found');
  }
  return { ok: true, payment: hydrateRecord<IndiaPayment>(updated), mode: config.mode };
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

export async function getIndiaPaymentCredits(params: { db: IndiaStore; userId: string }): Promise<{
  balance: number;
  currency: 'INR';
  totalSpentInr: number;
  credits: IndiaCreditEntry[];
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
  return {
    balance: credits.reduce((sum, entry) => sum + entry.credits, 0),
    currency: 'INR',
    totalSpentInr: paid.reduce((sum, txn) => sum + txn.amountInr, 0),
    credits,
  };
}
