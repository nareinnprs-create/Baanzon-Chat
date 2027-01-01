import { CommerceError, requireString, type IndiaStore, type IndiaStoreRecord } from './errors';
import { buildUpiUri } from './payments';

export const INDIA_EXPERT_BOOKING_STATUSES = [
  'requested',
  'confirmed',
  'completed',
  'cancelled',
] as const;
export type IndiaExpertBookingStatus = (typeof INDIA_EXPERT_BOOKING_STATUSES)[number];

export const INDIA_EXPERT_PAYMENT_STATUSES = ['unpaid', 'pending', 'paid', 'refunded'] as const;
export type IndiaExpertPaymentStatus = (typeof INDIA_EXPERT_PAYMENT_STATUSES)[number];

export const INDIA_EXPERT_LEAD_STATUSES = ['new', 'contacted', 'converted', 'lost'] as const;
export type IndiaExpertLeadStatus = (typeof INDIA_EXPERT_LEAD_STATUSES)[number];

export const INDIA_EXPERT_PAYOUT_STATUSES = [
  'not_configured',
  'pending',
  'approved',
  'paid',
  'failed',
  'cancelled',
] as const;
export type IndiaExpertPayoutStatus = (typeof INDIA_EXPERT_PAYOUT_STATUSES)[number];

export const INDIA_EXPERT_PLATFORM_FEE_PCT = 15;
export const INDIA_EXPERT_TDS_PCT = 1;
export const INDIA_EXPERT_GST_ON_FEE_PCT = 18;
export const INDIA_MARKETPLACE_AUDIT_KIND = 'india_marketplace_audit';

export type MarketplacePaymentProvider =
  | 'manual'
  | 'razorpay'
  | 'phonepe'
  | 'paytm'
  | 'not_configured';

export interface MarketplaceConfig {
  paymentProvider: MarketplacePaymentProvider;
  pspConfigured: boolean;
  pspCheckoutUrl: string | null;
  platformFeePct: number;
  tdsPct: number;
  gstOnFeePct: number;
  escrowEnabled: boolean;
}

function envNumber(value: string | undefined, fallback: number, min: number, max: number): number {
  if (typeof value !== 'string' || !value.trim()) return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) return fallback;
  return parsed;
}

function envFlag(value: string | undefined, fallback: boolean): boolean {
  if (typeof value !== 'string' || !value.trim()) return fallback;
  const normalized = value.trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(normalized)) return true;
  if (['0', 'false', 'no', 'off'].includes(normalized)) return false;
  return fallback;
}

/**
 * Resolves marketplace monetization config from env. Defaults to the manual
 * (operator-settled) flow; a PSP provider is only usable when its checkout
 * URL and key are both configured (otherwise initiation fails closed).
 */
export function resolveMarketplaceConfig(env: NodeJS.ProcessEnv = process.env): MarketplaceConfig {
  const rawProvider = (env.MARKETPLACE_PAYMENT_PROVIDER ?? '').trim().toLowerCase();
  const provider: MarketplacePaymentProvider =
    rawProvider === 'razorpay' || rawProvider === 'phonepe' || rawProvider === 'paytm'
      ? rawProvider
      : rawProvider === 'manual' || rawProvider === 'not_configured'
        ? rawProvider
        : 'manual';
  const pspKey = (env.MARKETPLACE_PSP_KEY ?? '').trim();
  const pspCheckoutUrl = (env.MARKETPLACE_PSP_CHECKOUT_URL ?? '').trim() || null;
  const pspConfigured =
    provider === 'manual' || provider === 'not_configured'
      ? false
      : Boolean(pspKey && pspCheckoutUrl);
  return {
    paymentProvider: provider,
    pspConfigured,
    pspCheckoutUrl,
    platformFeePct: envNumber(
      env.MARKETPLACE_PLATFORM_FEE_PCT,
      INDIA_EXPERT_PLATFORM_FEE_PCT,
      0,
      50,
    ),
    tdsPct: envNumber(env.MARKETPLACE_TDS_PCT, INDIA_EXPERT_TDS_PCT, 0, 10),
    gstOnFeePct: envNumber(env.MARKETPLACE_GST_ON_FEE_PCT, INDIA_EXPERT_GST_ON_FEE_PCT, 0, 28),
    escrowEnabled: envFlag(env.MARKETPLACE_ESCROW_ENABLED, false),
  };
}

/** Allowed manual payout transitions; same-status updates are idempotent. */
export const INDIA_EXPERT_PAYOUT_TRANSITIONS: Record<
  IndiaExpertPayoutStatus,
  readonly IndiaExpertPayoutStatus[]
> = {
  not_configured: ['pending', 'cancelled'],
  pending: ['approved', 'failed', 'cancelled'],
  approved: ['paid', 'failed'],
  paid: [],
  failed: ['pending'],
  cancelled: [],
};

export function canTransitionExpertPayout(
  from: IndiaExpertPayoutStatus,
  to: IndiaExpertPayoutStatus,
): boolean {
  return from === to || INDIA_EXPERT_PAYOUT_TRANSITIONS[from].includes(to);
}

/** Allowed booking status transitions; same-status updates are idempotent. */
export const INDIA_EXPERT_BOOKING_TRANSITIONS: Record<
  IndiaExpertBookingStatus,
  readonly IndiaExpertBookingStatus[]
> = {
  requested: ['confirmed', 'cancelled'],
  confirmed: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
};

export interface IndiaExpertBooking {
  id: string;
  expertId: string;
  expertName: string;
  topic: string;
  slot: string | null;
  status: IndiaExpertBookingStatus;
  paymentStatus: IndiaExpertPaymentStatus;
  leadStatus: IndiaExpertLeadStatus;
  priceInr: number;
  currency: 'INR';
  interState?: boolean;
  paymentProvider: string;
  paymentRef?: string;
  paidAt?: string;
  platformFeePct: number;
  platformFeeInr: number;
  platformFeeGstPct?: number;
  platformFeeGstInr?: number;
  tdsPct?: number;
  tdsInr?: number;
  payoutAmountInr: number;
  payoutStatus: IndiaExpertPayoutStatus;
  payoutRequestedAt?: string;
  payoutApprovedAt?: string;
  payoutPaidAt?: string;
  payoutFailedAt?: string;
  payoutFailureReason?: string;
  payoutRef?: string;
  invoiceNumber?: string;
  invoiceDate?: string;
  paymentLink?: string;
  escrowStatus?: 'not_enabled' | 'held' | 'released' | 'refunded';
  refundedAt?: string;
  refundReason?: string;
  refundRef?: string;
  notes?: string;
  createdAt?: string;
  updatedAt?: string;
  completedAt?: string;
  cancelledAt?: string;
  cancelReason?: string;
}

function parseEnum<T extends string>(value: unknown, allowed: readonly T[], label: string): T {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new CommerceError(400, `${label} is required`);
  }
  const normalized = value.trim().toLowerCase();
  if (!(allowed as readonly string[]).includes(normalized)) {
    throw new CommerceError(400, `${label} must be one of: ${allowed.join(', ')}`);
  }
  return normalized as T;
}

export function parseIndiaExpertBookingStatus(value: unknown): IndiaExpertBookingStatus {
  return parseEnum(value, INDIA_EXPERT_BOOKING_STATUSES, 'status');
}

export function parseIndiaExpertPaymentStatus(value: unknown): IndiaExpertPaymentStatus {
  return parseEnum(value, INDIA_EXPERT_PAYMENT_STATUSES, 'paymentStatus');
}

export function parseIndiaExpertLeadStatus(value: unknown): IndiaExpertLeadStatus {
  return parseEnum(value, INDIA_EXPERT_LEAD_STATUSES, 'leadStatus');
}

export function parseIndiaExpertPayoutStatus(value: unknown): IndiaExpertPayoutStatus {
  return parseEnum(value, INDIA_EXPERT_PAYOUT_STATUSES, 'payoutStatus');
}

function roundInr(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function payoutSplit(
  priceInr: number,
  feePct = INDIA_EXPERT_PLATFORM_FEE_PCT,
  rates: { tdsPct?: number; gstOnFeePct?: number } = {},
) {
  const safePrice = Number.isFinite(priceInr) && priceInr > 0 ? priceInr : 0;
  const tdsPct = rates.tdsPct ?? INDIA_EXPERT_TDS_PCT;
  const gstOnFeePct = rates.gstOnFeePct ?? INDIA_EXPERT_GST_ON_FEE_PCT;
  const platformFeeInr = roundInr((safePrice * feePct) / 100);
  const platformFeeGstInr = roundInr((platformFeeInr * gstOnFeePct) / 100);
  const tdsInr = roundInr((safePrice * tdsPct) / 100);
  return {
    platformFeePct: feePct,
    platformFeeInr,
    platformFeeGstPct: gstOnFeePct,
    platformFeeGstInr,
    tdsPct,
    tdsInr,
    payoutAmountInr: Math.max(0, roundInr(safePrice - platformFeeInr - platformFeeGstInr - tdsInr)),
  };
}

function marketplaceInvoiceNumber(bookingId: string, timestamp: string): string {
  const ist = new Date(new Date(timestamp).getTime() + 330 * 60 * 1000);
  const period = `${ist.getUTCFullYear()}${String(ist.getUTCMonth() + 1).padStart(2, '0')}`;
  const suffix =
    bookingId
      .replace(/[^A-Za-z0-9]/g, '')
      .slice(-8)
      .toUpperCase() || 'BOOKING';
  return `MKT-${period}-${suffix}`;
}

export interface MarketplaceInvoice {
  invoiceNumber: string;
  date: string;
  grossInr: number;
  gstRate: number;
  taxableValueInr: number;
  gstInr: number;
  cgst: number;
  sgst: number;
  igst: number;
  grandTotalInr: number;
}

function buildMarketplaceInvoice(booking: IndiaExpertBooking): MarketplaceInvoice {
  const gross = roundInr(booking.priceInr);
  const gstRate = 18;
  const taxable = roundInr((gross * 100) / (100 + gstRate));
  const gst = roundInr(gross - taxable);
  const cgst = booking.interState ? 0 : roundInr(gst / 2);
  const sgst = booking.interState ? 0 : roundInr(gst - cgst);
  const igst = booking.interState ? gst : 0;
  return {
    invoiceNumber:
      booking.invoiceNumber ??
      marketplaceInvoiceNumber(
        booking.id,
        booking.paidAt ?? booking.createdAt ?? new Date().toISOString(),
      ),
    date:
      booking.invoiceDate ?? booking.paidAt?.slice(0, 10) ?? booking.createdAt?.slice(0, 10) ?? '',
    grossInr: gross,
    gstRate,
    taxableValueInr: taxable,
    gstInr: gst,
    cgst,
    sgst,
    igst,
    grandTotalInr: gross,
  };
}

export function canTransitionExpertBooking(
  from: IndiaExpertBookingStatus,
  to: IndiaExpertBookingStatus,
): boolean {
  return from === to || INDIA_EXPERT_BOOKING_TRANSITIONS[from].includes(to);
}

function enumOrDefault<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  const normalized = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return (allowed as readonly string[]).includes(normalized) ? (normalized as T) : fallback;
}

function bookingFromRecord(record: IndiaStoreRecord): IndiaExpertBooking {
  const data = record.data ?? {};
  const notes = typeof data.notes === 'string' && data.notes.trim() !== '' ? data.notes : undefined;
  const completedAt = typeof data.completedAt === 'string' ? data.completedAt : undefined;
  const cancelledAt = typeof data.cancelledAt === 'string' ? data.cancelledAt : undefined;
  const cancelReason = typeof data.cancelReason === 'string' ? data.cancelReason : undefined;
  const createdAt = typeof data.createdAt === 'string' ? data.createdAt : record.createdAt;
  const updatedAt =
    typeof data.updatedAt === 'string' ? data.updatedAt : (record.updatedAt ?? record.createdAt);
  const paymentStatus = enumOrDefault(data.paymentStatus, INDIA_EXPERT_PAYMENT_STATUSES, 'unpaid');
  const priceInr = Number(data.priceInr ?? 0);
  const platformFeePct =
    typeof data.platformFeePct === 'number' && Number.isFinite(data.platformFeePct)
      ? data.platformFeePct
      : INDIA_EXPERT_PLATFORM_FEE_PCT;
  const split = payoutSplit(priceInr, platformFeePct, {
    tdsPct:
      typeof data.tdsPct === 'number' && Number.isFinite(data.tdsPct) ? data.tdsPct : undefined,
    gstOnFeePct:
      typeof data.platformFeeGstPct === 'number' && Number.isFinite(data.platformFeeGstPct)
        ? data.platformFeeGstPct
        : undefined,
  });
  const payoutStatusRaw = enumOrDefault(
    data.payoutStatus,
    INDIA_EXPERT_PAYOUT_STATUSES,
    paymentStatus === 'paid' ? 'pending' : 'not_configured',
  );
  const paymentProvider =
    typeof data.paymentProvider === 'string' && data.paymentProvider !== ''
      ? data.paymentProvider
      : 'not_configured';
  const paidAt = typeof data.paidAt === 'string' ? data.paidAt : undefined;
  const paymentRef = typeof data.paymentRef === 'string' ? data.paymentRef : undefined;
  const payoutRequestedAt =
    typeof data.payoutRequestedAt === 'string' ? data.payoutRequestedAt : undefined;
  const payoutApprovedAt =
    typeof data.payoutApprovedAt === 'string' ? data.payoutApprovedAt : undefined;
  const payoutPaidAt = typeof data.payoutPaidAt === 'string' ? data.payoutPaidAt : undefined;
  const payoutFailedAt = typeof data.payoutFailedAt === 'string' ? data.payoutFailedAt : undefined;
  const payoutFailureReason =
    typeof data.payoutFailureReason === 'string' ? data.payoutFailureReason : undefined;
  const payoutRef = typeof data.payoutRef === 'string' ? data.payoutRef : undefined;
  const invoiceNumber = typeof data.invoiceNumber === 'string' ? data.invoiceNumber : undefined;
  const invoiceDate = typeof data.invoiceDate === 'string' ? data.invoiceDate : undefined;
  const paymentLink = typeof data.paymentLink === 'string' ? data.paymentLink : undefined;
  const escrowStatus =
    data.escrowStatus === 'held' ||
    data.escrowStatus === 'released' ||
    data.escrowStatus === 'refunded' ||
    data.escrowStatus === 'not_enabled'
      ? data.escrowStatus
      : undefined;
  const refundedAt = typeof data.refundedAt === 'string' ? data.refundedAt : undefined;
  const refundReason = typeof data.refundReason === 'string' ? data.refundReason : undefined;
  const refundRef = typeof data.refundRef === 'string' ? data.refundRef : undefined;
  return {
    id: record.id,
    expertId: typeof data.expertId === 'string' ? data.expertId : '',
    expertName: typeof data.expertName === 'string' ? data.expertName : '',
    topic: typeof data.topic === 'string' ? data.topic : '',
    slot: typeof data.slot === 'string' && data.slot !== '' ? data.slot : null,
    status: enumOrDefault(data.status, INDIA_EXPERT_BOOKING_STATUSES, 'requested'),
    paymentStatus,
    leadStatus: enumOrDefault(data.leadStatus, INDIA_EXPERT_LEAD_STATUSES, 'new'),
    priceInr,
    currency: 'INR',
    ...(data.interState === true ? { interState: true } : {}),
    paymentProvider,
    ...(paymentRef !== undefined ? { paymentRef } : {}),
    ...(paidAt !== undefined ? { paidAt } : {}),
    platformFeePct: split.platformFeePct,
    platformFeeInr:
      typeof data.platformFeeInr === 'number' ? data.platformFeeInr : split.platformFeeInr,
    platformFeeGstPct: split.platformFeeGstPct,
    platformFeeGstInr:
      typeof data.platformFeeGstInr === 'number' ? data.platformFeeGstInr : split.platformFeeGstInr,
    tdsPct: split.tdsPct,
    tdsInr: typeof data.tdsInr === 'number' ? data.tdsInr : split.tdsInr,
    payoutAmountInr:
      typeof data.payoutAmountInr === 'number' ? data.payoutAmountInr : split.payoutAmountInr,
    payoutStatus: payoutStatusRaw,
    ...(payoutRequestedAt !== undefined ? { payoutRequestedAt } : {}),
    ...(payoutApprovedAt !== undefined ? { payoutApprovedAt } : {}),
    ...(payoutPaidAt !== undefined ? { payoutPaidAt } : {}),
    ...(payoutFailedAt !== undefined ? { payoutFailedAt } : {}),
    ...(payoutFailureReason !== undefined ? { payoutFailureReason } : {}),
    ...(payoutRef !== undefined ? { payoutRef } : {}),
    ...(invoiceNumber !== undefined ? { invoiceNumber } : {}),
    ...(invoiceDate !== undefined ? { invoiceDate } : {}),
    ...(paymentLink !== undefined ? { paymentLink } : {}),
    ...(escrowStatus !== undefined ? { escrowStatus } : {}),
    ...(refundedAt !== undefined ? { refundedAt } : {}),
    ...(refundReason !== undefined ? { refundReason } : {}),
    ...(refundRef !== undefined ? { refundRef } : {}),
    ...(notes !== undefined ? { notes } : {}),
    ...(createdAt !== undefined ? { createdAt } : {}),
    ...(updatedAt !== undefined ? { updatedAt } : {}),
    ...(completedAt !== undefined ? { completedAt } : {}),
    ...(cancelledAt !== undefined ? { cancelledAt } : {}),
    ...(cancelReason !== undefined ? { cancelReason } : {}),
  };
}

async function loadBookingRecord(
  db: IndiaStore,
  userId: string,
  bookingId: unknown,
): Promise<{ record: IndiaStoreRecord; booking: IndiaExpertBooking }> {
  const id = requireString(bookingId, 'bookingId', { maxLength: 100 });
  const record = await db.getIndiaRecord(userId, 'india_expert_booking', id);
  if (!record) {
    throw new CommerceError(404, `Unknown booking: ${id}`);
  }
  return { record, booking: bookingFromRecord(record) };
}

export interface IndiaExpertReview {
  id: string;
  author: string;
  rating: number;
  review: string;
  createdAt: string;
  verifiedBooking?: boolean;
}

export interface IndiaExpertSeed {
  id: string;
  name: string;
  role: string;
  title: string;
  description: string;
  credentials: string[];
  languages: string[];
  priceInr: number;
  tags: string[];
  verificationBadge: string;
  reviews: IndiaExpertReview[];
}

export interface IndiaExpert extends Omit<IndiaExpertSeed, 'reviews'> {
  verified: true;
  rating: number;
  reviewCount: number;
  reviews: IndiaExpertReview[];
}

function review(
  id: string,
  author: string,
  rating: number,
  text: string,
  createdAt: string,
): IndiaExpertReview {
  return { id, author, rating, review: text, createdAt, verifiedBooking: true };
}

export const INDIA_EXPERTS: IndiaExpertSeed[] = [
  {
    id: 'ca-gst-advisor',
    name: 'CA Priya Sharma',
    role: 'ca-gst',
    title: 'Chartered Accountant — GST, ITR & Compliance',
    description:
      'Practising CA helping students, freelancers and small businesses with GST registration, returns, notices and tax planning.',
    credentials: [
      'Chartered Accountant (ICAI)',
      '6+ years in GST and direct tax',
      'Registered GST practitioner',
    ],
    languages: ['English', 'Hindi', 'Marathi'],
    priceInr: 499,
    tags: ['ca', 'gst', 'tax', 'itr', 'compliance', 'sme'],
    verificationBadge: 'Verified Indian Expert',
    reviews: [
      review(
        'ca-1',
        'Rahul K.',
        5,
        'Explained GST filing and input credit clearly with a checklist.',
        '2026-10-12',
      ),
      review(
        'ca-2',
        'Sneha P.',
        5,
        'Helpful with my freelance ITR and advance tax questions.',
        '2026-11-03',
      ),
      review('ca-3', 'Imran S.', 4, 'Practical advice for a small shop GST notice.', '2026-11-21'),
    ],
  },
  {
    id: 'doctor-educator',
    name: 'Dr. Arjun Menon',
    role: 'doctor-educator',
    title: 'MBBS Educator — Clinical Cases & NEET PG',
    description:
      'Senior resident who teaches clinical case presentation, bedside examination and NEET PG revision with Indian guidelines.',
    credentials: ['MBBS, MD (Internal Medicine)', 'NEET PG mentor', 'Clinical educator'],
    languages: ['English', 'Hindi', 'Malayalam'],
    priceInr: 599,
    tags: ['medical', 'mbbs', 'neet-pg', 'clinical', 'case-presentation'],
    verificationBadge: 'Verified Indian Expert',
    reviews: [
      review(
        'doc-1',
        'Ananya R.',
        5,
        'Case presentation structure and viva questions were spot on.',
        '2026-10-20',
      ),
      review(
        'doc-2',
        'Vikram T.',
        5,
        'Great NEET PG revision plan with high-yield topics.',
        '2026-11-15',
      ),
    ],
  },
  {
    id: 'upsc-mentor',
    name: 'Rohan Verma',
    role: 'upsc-mentor',
    title: 'UPSC CSE Mentor — Mains Answer Writing & Optional',
    description:
      'Two-time mains qualifier mentoring aspirants on answer writing, essay structure, current affairs and state PCS strategy.',
    credentials: [
      'UPSC CSE Mains qualified (2 attempts)',
      '5+ years mentoring aspirants',
      'Essay and ethics faculty',
    ],
    languages: ['English', 'Hindi'],
    priceInr: 399,
    tags: ['upsc', 'pcs', 'mains', 'essay', 'answer-writing'],
    verificationBadge: 'Verified Indian Expert',
    reviews: [
      review(
        'upsc-1',
        'Kavita M.',
        5,
        'My answer structure improved after one evaluation session.',
        '2026-09-28',
      ),
      review(
        'upsc-2',
        'Deepak B.',
        4,
        'Useful state PCS-specific examples and current affairs links.',
        '2026-11-09',
      ),
      review(
        'upsc-3',
        'Shreya N.',
        5,
        'Essay outline feedback was detailed and actionable.',
        '2026-11-30',
      ),
    ],
  },
  {
    id: 'dsa-coach',
    name: 'Ananya Iyer',
    role: 'dsa-coach',
    title: 'DSA & Placement Coach — SDE Interviews',
    description:
      'Software engineer coaching DSA patterns, system design basics and mock interviews for Indian campus and product company placements.',
    credentials: ['B.Tech CSE, NIT', 'SDE at product company', '300+ mock interviews'],
    languages: ['English', 'Hindi', 'Telugu'],
    priceInr: 299,
    tags: ['dsa', 'placement', 'sde', 'interview', 'coding'],
    verificationBadge: 'Verified Indian Expert',
    reviews: [
      review(
        'dsa-1',
        'Nikhil G.',
        5,
        'Mock interview feedback on recursion and DP was very clear.',
        '2026-10-05',
      ),
      review(
        'dsa-2',
        'Pooja V.',
        5,
        'Helped me structure my resume projects for SDE roles.',
        '2026-11-18',
      ),
      review('dsa-3', 'Aditya S.', 4, 'Good roadmap for 8-week placement prep.', '2026-12-01'),
    ],
  },
  {
    id: 'thesis-advisor',
    name: 'Dr. Meera Krishnan',
    role: 'thesis-advisor',
    title: 'Thesis Advisor — PhD, M.Tech & Research Papers',
    description:
      'Assistant professor guiding literature review, research methodology, thesis chapters, ethics applications and journal submissions.',
    credentials: ['PhD (Computer Science)', '15+ SCI/Scopus publications', 'PhD supervisor'],
    languages: ['English', 'Hindi', 'Tamil'],
    priceInr: 699,
    tags: ['thesis', 'research', 'phd', 'literature-review', 'publication'],
    verificationBadge: 'Verified Indian Expert',
    reviews: [
      review(
        'thesis-1',
        'Suresh R.',
        5,
        'Literature matrix and chapter flow guidance saved me weeks.',
        '2026-09-19',
      ),
      review(
        'thesis-2',
        'Fatima Z.',
        5,
        'Very helpful feedback on my ethics committee application.',
        '2026-11-11',
      ),
    ],
  },
  {
    id: 'career-counsellor',
    name: 'Neha Gupta',
    role: 'career-counsellor',
    title: 'Career Counsellor — Stream Selection & Placements',
    description:
      'Counsellor helping school students, graduates and working professionals choose Indian courses, exams and career paths.',
    credentials: ['M.A. Psychology', 'Certified career counsellor', '8+ years experience'],
    languages: ['English', 'Hindi'],
    priceInr: 349,
    tags: ['career', 'placement', 'counselling', 'stream-selection'],
    verificationBadge: 'Verified Indian Expert',
    reviews: [
      review(
        'cc-1',
        'Ritu A.',
        5,
        'Clear guidance on engineering vs commerce options after 12th.',
        '2026-10-22',
      ),
      review(
        'cc-2',
        'Manoj D.',
        4,
        'Good resume and job-switch plan for a 3-year experience role.',
        '2026-11-25',
      ),
    ],
  },
  {
    id: 'legal-tax-advisor',
    name: 'Adv. Vikram Singh',
    role: 'legal-tax',
    title: 'Advocate — Contracts, Startup Legal & Tax Notices',
    description:
      'Advocate advising founders, freelancers and SMEs on contracts, MSME compliance, consumer matters and tax notice responses.',
    credentials: ['LL.B., Delhi University', 'Bar Council enrolled', 'Startup and tax practice'],
    languages: ['English', 'Hindi', 'Punjabi'],
    priceInr: 549,
    tags: ['legal', 'contract', 'tax', 'startup', 'sme'],
    verificationBadge: 'Verified Indian Expert',
    reviews: [
      review(
        'legal-1',
        'Amit C.',
        5,
        'Reviewed my freelance contract and flagged payment clauses.',
        '2026-10-30',
      ),
      review(
        'legal-2',
        'Priyanka S.',
        4,
        'Helpful guidance on responding to a GST notice.',
        '2026-11-27',
      ),
    ],
  },
  {
    id: 'sme-business-mentor',
    name: 'Suresh Patel',
    role: 'sme-mentor',
    title: 'SME Business Mentor — DPR, Loans & Operations',
    description:
      'Business mentor helping small manufacturers and traders prepare bank-ready DPRs, Udyam/MSME schemes and cashflow plans.',
    credentials: ['MBA (Finance)', '12+ years in SME lending', 'MSME scheme consultant'],
    languages: ['English', 'Hindi', 'Gujarati'],
    priceInr: 449,
    tags: ['sme', 'dpr', 'loan', 'msme', 'business-plan'],
    verificationBadge: 'Verified Indian Expert',
    reviews: [
      review(
        'sme-1',
        'Kiran P.',
        5,
        'DPR structure helped us get a bank meeting quickly.',
        '2026-10-16',
      ),
      review(
        'sme-2',
        'Ramesh J.',
        4,
        'Practical cashflow and margin advice for our shop.',
        '2026-12-02',
      ),
    ],
  },
];

interface PersistedRating {
  id: string;
  expertId: string;
  rating: number;
  review: string;
  createdAt?: string;
}

function roundRating(value: number): number {
  return Math.round(value * 100) / 100;
}

function buildExpert(seed: IndiaExpertSeed, persisted: PersistedRating[]): IndiaExpert {
  const own = persisted.filter((item) => item.expertId === seed.id);
  const reviews: IndiaExpertReview[] = [
    ...seed.reviews,
    ...own.map((item) => ({
      id: item.id,
      author: 'You',
      rating: item.rating,
      review: item.review,
      createdAt: item.createdAt ?? new Date(0).toISOString(),
    })),
  ];
  const total = reviews.reduce((sum, item) => sum + item.rating, 0);
  return {
    id: seed.id,
    name: seed.name,
    role: seed.role,
    title: seed.title,
    description: seed.description,
    credentials: seed.credentials,
    languages: seed.languages,
    priceInr: seed.priceInr,
    tags: seed.tags,
    verificationBadge: seed.verificationBadge,
    verified: true,
    rating: reviews.length ? roundRating(total / reviews.length) : 0,
    reviewCount: reviews.length,
    reviews,
  };
}

function findSeedExpert(expertId: string): IndiaExpertSeed {
  const id = requireString(expertId, 'expertId', { maxLength: 100 });
  const seed = INDIA_EXPERTS.find((item) => item.id === id);
  if (!seed) {
    throw new CommerceError(404, `Unknown expert: ${id}`);
  }
  return seed;
}

async function loadPersistedRatings(
  db: IndiaStore | undefined,
  userId: string | undefined,
): Promise<PersistedRating[]> {
  if (!db || !userId) {
    return [];
  }
  const records = await db.listIndiaRecords(userId, 'india_expert_rating', { limit: 200 });
  return records.map((record) => ({
    id: record.id,
    expertId: String(record.data?.expertId ?? ''),
    rating: Number(record.data?.rating ?? 0),
    review: typeof record.data?.review === 'string' ? record.data.review : '',
    createdAt: record.createdAt,
  }));
}

export async function listIndiaExperts(
  params: {
    db?: IndiaStore;
    userId?: string;
    role?: string;
    q?: string;
  } = {},
): Promise<{ experts: IndiaExpert[] }> {
  const persisted = await loadPersistedRatings(params.db, params.userId);
  const role = params.role?.trim().toLowerCase() ?? '';
  const q = params.q?.trim().toLowerCase() ?? '';
  const experts = INDIA_EXPERTS.filter((seed) => {
    if (
      role &&
      seed.role.toLowerCase() !== role &&
      !seed.role.toLowerCase().includes(role) &&
      !seed.title.toLowerCase().includes(role)
    ) {
      return false;
    }
    if (q) {
      const haystack = [
        seed.id,
        seed.name,
        seed.role,
        seed.title,
        seed.description,
        seed.credentials.join(' '),
        seed.languages.join(' '),
        seed.tags.join(' '),
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) {
        return false;
      }
    }
    return true;
  }).map((seed) => buildExpert(seed, persisted));
  return { experts };
}

export async function getIndiaExpert(params: {
  db?: IndiaStore;
  userId?: string;
  expertId: string;
}): Promise<{ expert: IndiaExpert }> {
  const seed = findSeedExpert(params.expertId);
  const persisted = await loadPersistedRatings(params.db, params.userId);
  return { expert: buildExpert(seed, persisted) };
}

function parseRating(value: unknown): number {
  const rating = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof rating !== 'number' || !Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw new CommerceError(400, 'rating must be an integer between 1 and 5');
  }
  return rating;
}

export async function rateIndiaExpert(params: {
  db: IndiaStore;
  userId: string;
  expertId: string;
  body: Record<string, unknown>;
  now?: Date;
}): Promise<{
  ok: true;
  rating: { id: string; expertId: string; rating: number; review: string; createdAt?: string };
  expert: IndiaExpert;
}> {
  const { db, userId, body = {} } = params;
  const now = params.now ?? new Date();
  const seed = findSeedExpert(params.expertId);
  const rating = parseRating(body.rating);
  let reviewText = '';
  if (body.review !== undefined && body.review !== null) {
    if (typeof body.review !== 'string') {
      throw new CommerceError(400, 'review must be a string');
    }
    reviewText = body.review.trim();
    if (reviewText.length > 2000) {
      throw new CommerceError(400, 'review must be at most 2000 characters');
    }
  }

  const existingRecords = await db.listIndiaRecords(userId, 'india_expert_rating', {
    limit: 200,
    filter: { expertId: seed.id },
  });
  const existing = existingRecords[0];
  const data = { expertId: seed.id, rating, review: reviewText, updatedAt: now.toISOString() };
  const record = existing
    ? await db.updateIndiaRecord(userId, 'india_expert_rating', existing.id, data)
    : await db.createIndiaRecord(userId, 'india_expert_rating', data);
  if (!record) {
    throw new CommerceError(404, 'Rating not found');
  }
  const persisted = await loadPersistedRatings(db, userId);
  return {
    ok: true,
    rating: {
      id: record.id,
      expertId: seed.id,
      rating,
      review: reviewText,
      createdAt: record.createdAt,
    },
    expert: buildExpert(seed, persisted),
  };
}

export async function bookIndiaExpert(params: {
  db: IndiaStore;
  userId: string;
  expertId: string;
  body: Record<string, unknown>;
  now?: Date;
  env?: NodeJS.ProcessEnv;
}): Promise<{
  ok: true;
  booking: IndiaExpertBooking;
}> {
  const { db, userId, body = {} } = params;
  const now = params.now ?? new Date();
  const config = resolveMarketplaceConfig(params.env ?? process.env);
  const seed = findSeedExpert(params.expertId);
  const topic = requireString(body.topic, 'topic', { maxLength: 300 });
  let slot: string | null = null;
  if (body.slot !== undefined && body.slot !== null && body.slot !== '') {
    slot = requireString(body.slot, 'slot', { maxLength: 100 });
  }
  let notes: string | undefined;
  if (body.notes !== undefined && body.notes !== null && body.notes !== '') {
    notes = requireString(body.notes, 'notes', { maxLength: 1000 });
  }
  const split = payoutSplit(seed.priceInr, config.platformFeePct, {
    tdsPct: config.tdsPct,
    gstOnFeePct: config.gstOnFeePct,
  });
  const record = await db.createIndiaRecord(userId, 'india_expert_booking', {
    expertId: seed.id,
    expertName: seed.name,
    topic,
    slot,
    status: 'requested',
    paymentStatus: 'unpaid',
    paymentProvider:
      config.paymentProvider === 'not_configured' ? 'not_configured' : config.paymentProvider,
    leadStatus: 'new',
    priceInr: seed.priceInr,
    currency: 'INR',
    ...split,
    payoutStatus: 'not_configured',
    escrowStatus: config.escrowEnabled ? 'not_enabled' : 'not_enabled',
    ...(notes !== undefined ? { notes } : {}),
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  });
  return {
    ok: true,
    booking: bookingFromRecord(record),
  };
}

export async function listIndiaExpertBookings(params: {
  db: IndiaStore;
  userId: string;
  expertId?: string;
  status?: string;
}): Promise<{ bookings: IndiaExpertBooking[] }> {
  const { db, userId } = params;
  const expertId =
    params.expertId !== undefined && params.expertId !== ''
      ? requireString(params.expertId, 'expertId', { maxLength: 100 })
      : undefined;
  const records = await db.listIndiaRecords(userId, 'india_expert_booking', {
    limit: 200,
    ...(expertId ? { filter: { expertId } } : {}),
  });
  let bookings = records.map(bookingFromRecord);
  if (params.status !== undefined && params.status !== '') {
    const status = parseIndiaExpertBookingStatus(params.status);
    bookings = bookings.filter((booking) => booking.status === status);
  }
  return { bookings };
}

function payoutFieldsForPaymentChange(
  booking: IndiaExpertBooking,
  paymentStatus: IndiaExpertPaymentStatus,
  timestamp: string,
): Partial<IndiaExpertBooking> {
  if (paymentStatus === booking.paymentStatus) {
    return {};
  }
  if (paymentStatus === 'paid') {
    return {
      paidAt: booking.paidAt ?? timestamp,
      payoutStatus: booking.payoutStatus === 'paid' ? 'paid' : 'pending',
    };
  }
  if (paymentStatus === 'refunded') {
    return { payoutStatus: booking.payoutStatus === 'paid' ? 'paid' : 'cancelled' };
  }
  return {
    payoutStatus: booking.payoutStatus === 'pending' ? 'not_configured' : booking.payoutStatus,
  };
}

export async function updateIndiaExpertBookingStatus(params: {
  db: IndiaStore;
  userId: string;
  bookingId: string;
  body: Record<string, unknown>;
  now?: Date;
}): Promise<{ ok: true; booking: IndiaExpertBooking }> {
  const { db, userId, body = {} } = params;
  const now = params.now ?? new Date();
  const { record, booking } = await loadBookingRecord(db, userId, params.bookingId);
  if (
    body.status === undefined &&
    body.paymentStatus === undefined &&
    body.leadStatus === undefined
  ) {
    throw new CommerceError(400, 'Provide at least one of status, paymentStatus, leadStatus');
  }
  const target =
    body.status !== undefined ? parseIndiaExpertBookingStatus(body.status) : booking.status;
  if (!canTransitionExpertBooking(booking.status, target)) {
    throw new CommerceError(
      409,
      `Cannot change booking status from ${booking.status} to ${target}`,
    );
  }
  const paymentStatus =
    body.paymentStatus !== undefined
      ? parseIndiaExpertPaymentStatus(body.paymentStatus)
      : booking.paymentStatus;
  const leadStatus =
    body.leadStatus !== undefined
      ? parseIndiaExpertLeadStatus(body.leadStatus)
      : booking.leadStatus;
  const timestamp = now.toISOString();
  const updated = await db.updateIndiaRecord(userId, 'india_expert_booking', booking.id, {
    ...record.data,
    status: target,
    paymentStatus,
    leadStatus,
    ...payoutFieldsForPaymentChange(booking, paymentStatus, timestamp),
    updatedAt: timestamp,
    ...(target === 'completed' && !booking.completedAt ? { completedAt: timestamp } : {}),
    ...(target === 'cancelled' && !booking.cancelledAt ? { cancelledAt: timestamp } : {}),
  });
  if (!updated) {
    throw new CommerceError(404, `Unknown booking: ${booking.id}`);
  }
  return { ok: true, booking: bookingFromRecord(updated) };
}

/**
 * Booking-owner self-service transitions. Owners may only cancel a booking or
 * mark a confirmed session completed; payment/lead/payout fields stay
 * operator-only so a buyer cannot mark their own payment paid.
 */
export async function transitionIndiaExpertBookingAsOwner(params: {
  db: IndiaStore;
  userId: string;
  bookingId: string;
  body: Record<string, unknown>;
  now?: Date;
}): Promise<{ ok: true; booking: IndiaExpertBooking }> {
  const { db, userId, body = {} } = params;
  const target = parseIndiaExpertBookingStatus(body.status);
  if (target !== 'cancelled' && target !== 'completed') {
    throw new CommerceError(403, 'Booking owners can only cancel or complete a booking', {
      code: 'owner_transition_forbidden',
    });
  }
  if (target === 'cancelled') {
    const reason =
      typeof body.reason === 'string' && body.reason.trim()
        ? requireString(body.reason, 'reason', { maxLength: 300 })
        : undefined;
    return cancelIndiaExpertBooking({
      db,
      userId,
      bookingId: params.bookingId,
      body: reason ? { reason } : {},
      now: params.now,
    });
  }
  const now = params.now ?? new Date();
  const { record, booking } = await loadBookingRecord(db, userId, params.bookingId);
  if (booking.status === 'completed') {
    return { ok: true, booking };
  }
  if (booking.status !== 'confirmed') {
    throw new CommerceError(409, 'Only a confirmed booking can be marked completed by its owner');
  }
  const timestamp = now.toISOString();
  const updated = await db.updateIndiaRecord(userId, 'india_expert_booking', booking.id, {
    ...record.data,
    status: 'completed',
    completedAt: booking.completedAt ?? timestamp,
    updatedAt: timestamp,
  });
  if (!updated) {
    throw new CommerceError(404, `Unknown booking: ${booking.id}`);
  }
  return { ok: true, booking: bookingFromRecord(updated) };
}

export async function cancelIndiaExpertBooking(params: {
  db: IndiaStore;
  userId: string;
  bookingId: string;
  body?: Record<string, unknown>;
  now?: Date;
}): Promise<{ ok: true; booking: IndiaExpertBooking }> {
  const { db, userId, body = {} } = params;
  const now = params.now ?? new Date();
  let reason: string | undefined;
  if (body.reason !== undefined && body.reason !== null && body.reason !== '') {
    reason = requireString(body.reason, 'reason', { maxLength: 300 });
  }
  const { record, booking } = await loadBookingRecord(db, userId, params.bookingId);
  if (booking.status === 'cancelled') {
    return { ok: true, booking };
  }
  if (!canTransitionExpertBooking(booking.status, 'cancelled')) {
    throw new CommerceError(409, `Cannot cancel a ${booking.status} booking`);
  }
  const paymentStatus =
    body.paymentStatus !== undefined
      ? parseIndiaExpertPaymentStatus(body.paymentStatus)
      : booking.paymentStatus;
  const timestamp = now.toISOString();
  const updated = await db.updateIndiaRecord(userId, 'india_expert_booking', booking.id, {
    ...record.data,
    status: 'cancelled',
    paymentStatus,
    ...payoutFieldsForPaymentChange(booking, paymentStatus, timestamp),
    cancelledAt: timestamp,
    ...(reason !== undefined ? { cancelReason: reason } : {}),
    updatedAt: timestamp,
  });
  if (!updated) {
    throw new CommerceError(404, `Unknown booking: ${booking.id}`);
  }
  return { ok: true, booking: bookingFromRecord(updated) };
}

export async function rescheduleIndiaExpertBooking(params: {
  db: IndiaStore;
  userId: string;
  bookingId: string;
  body: Record<string, unknown>;
  now?: Date;
}): Promise<{ ok: true; booking: IndiaExpertBooking }> {
  const { db, userId, body = {} } = params;
  const now = params.now ?? new Date();
  const slot = requireString(body.slot, 'slot', { maxLength: 100 });
  const { record, booking } = await loadBookingRecord(db, userId, params.bookingId);
  if (booking.status !== 'requested' && booking.status !== 'confirmed') {
    throw new CommerceError(409, `Cannot reschedule a ${booking.status} booking`);
  }
  const updated = await db.updateIndiaRecord(userId, 'india_expert_booking', booking.id, {
    ...record.data,
    slot,
    updatedAt: now.toISOString(),
  });
  if (!updated) {
    throw new CommerceError(404, `Unknown booking: ${booking.id}`);
  }
  return { ok: true, booking: bookingFromRecord(updated) };
}

export interface IndiaExpertPaymentInitiation {
  ok: true;
  idempotent: boolean;
  status: 'pending';
  provider: MarketplacePaymentProvider;
  configured: true;
  paymentStatus: 'pending';
  booking: IndiaExpertBooking;
  paymentLink?: string;
  checkout?: {
    url: string;
    reference: string;
    amountInr: number;
    currency: 'INR';
    provider: string;
  };
  auditId?: string;
  message: string;
}

/**
 * Starts a configurable marketplace payment flow: `manual` (offline/UPI
 * collection, operator settles via /settle), or a PSP checkout handoff when
 * MARKETPLACE_PAYMENT_PROVIDER + PSP key/checkout URL are configured. Fails
 * closed (503) when the selected PSP is not configured.
 */
export async function initiateIndiaExpertPayment(params: {
  db: IndiaStore;
  userId: string;
  bookingId: string;
  now?: Date;
  env?: NodeJS.ProcessEnv;
}): Promise<IndiaExpertPaymentInitiation> {
  const { db, userId } = params;
  const now = params.now ?? new Date();
  const env = params.env ?? process.env;
  const config = resolveMarketplaceConfig(env);
  const { record, booking } = await loadBookingRecord(db, userId, params.bookingId);
  if (booking.status === 'cancelled' || booking.status === 'completed') {
    throw new CommerceError(409, `Cannot start payment for a ${booking.status} booking`);
  }
  if (booking.paymentStatus === 'paid') {
    throw new CommerceError(409, 'Booking is already paid');
  }
  const provider = config.paymentProvider;
  if (provider === 'not_configured') {
    throw new CommerceError(
      503,
      'Marketplace payments are disabled (MARKETPLACE_PAYMENT_PROVIDER=not_configured)',
      { code: 'marketplace_payment_not_configured' },
    );
  }
  if (provider !== 'manual' && !config.pspConfigured) {
    throw new CommerceError(
      503,
      `Marketplace payment provider ${provider} is not configured. Set MARKETPLACE_PSP_KEY and MARKETPLACE_PSP_CHECKOUT_URL.`,
      { code: 'psp_not_configured', provider },
    );
  }
  if (booking.paymentStatus === 'pending' && booking.paymentProvider === provider) {
    return {
      ok: true,
      idempotent: true,
      status: 'pending',
      provider,
      configured: true,
      paymentStatus: 'pending',
      booking,
      ...(booking.paymentLink ? { paymentLink: booking.paymentLink } : {}),
      message: 'Booking payment is already pending with this provider.',
    };
  }
  let paymentLink: string | undefined;
  let checkout: IndiaExpertPaymentInitiation['checkout'];
  if (provider === 'manual') {
    const vpa = (env.UPI_VPA ?? '').trim();
    if (vpa) {
      try {
        const reference = `MKT${
          booking.id
            .replace(/[^A-Za-z0-9]/g, '')
            .slice(-10)
            .toUpperCase() || 'BOOKING'
        }`;
        paymentLink = buildUpiUri({
          pa: vpa,
          pn: (env.UPI_PAYEE_NAME ?? '').trim() || 'Baanzon Chat',
          am: booking.priceInr,
          tr: reference.slice(0, 35),
          tn: `Expert booking ${booking.expertName}`.slice(0, 50),
        });
      } catch {
        paymentLink = undefined;
      }
    }
  } else if (config.pspCheckoutUrl) {
    checkout = {
      url: config.pspCheckoutUrl,
      reference: `MKT-${booking.id}`,
      amountInr: booking.priceInr,
      currency: 'INR',
      provider,
    };
  }
  const timestamp = now.toISOString();
  const escrowStatus = config.escrowEnabled ? 'held' : (booking.escrowStatus ?? 'not_enabled');
  const patch = {
    ...record.data,
    paymentStatus: 'pending',
    paymentProvider: provider,
    ...(paymentLink ? { paymentLink } : {}),
    escrowStatus,
    payoutStatus: booking.payoutStatus === 'paid' ? 'paid' : booking.payoutStatus,
    updatedAt: timestamp,
  };
  const updated = await db.updateIndiaRecord(userId, 'india_expert_booking', booking.id, patch);
  if (!updated) {
    throw new CommerceError(404, `Unknown booking: ${booking.id}`);
  }
  const initiated = bookingFromRecord(updated);
  const auditId = await recordMarketplaceAudit(db, userId, {
    action: 'payment.initiated',
    bookingId: initiated.id,
    expertId: initiated.expertId,
    provider,
    amountInr: initiated.priceInr,
    escrowEnabled: config.escrowEnabled,
    actorId: userId,
    createdAt: timestamp,
  });
  return {
    ok: true,
    idempotent: false,
    status: 'pending',
    provider,
    configured: true,
    paymentStatus: 'pending',
    booking: initiated,
    ...(paymentLink ? { paymentLink } : {}),
    ...(checkout ? { checkout } : {}),
    ...(auditId ? { auditId } : {}),
    message:
      provider === 'manual'
        ? 'Booking marked pending for manual/UPI collection; operator records settlement once received.'
        : `Continue payment with ${provider} using the checkout handoff; operator settles after confirmation.`,
  };
}

export interface IndiaExpertPayoutLedgerEntry {
  bookingId: string;
  expertId: string;
  expertName: string;
  topic: string;
  status: IndiaExpertBookingStatus;
  paymentStatus: IndiaExpertPaymentStatus;
  payoutStatus: IndiaExpertPayoutStatus;
  currency: 'INR';
  grossInr: number;
  platformFeePct: number;
  platformFeeInr: number;
  platformFeeGstPct: number;
  platformFeeGstInr: number;
  tdsPct: number;
  tdsInr: number;
  payoutInr: number;
  invoiceNumber: string;
  invoice: MarketplaceInvoice;
  escrowStatus?: string;
  paidAt?: string;
  payoutRequestedAt?: string;
  payoutApprovedAt?: string;
  payoutPaidAt?: string;
  payoutFailedAt?: string;
  payoutFailureReason?: string;
  payoutRef?: string;
  refundedAt?: string;
  refundReason?: string;
  updatedAt?: string;
}

export interface IndiaExpertPayoutLedger {
  provider: MarketplacePaymentProvider;
  configured: boolean;
  config: {
    platformFeePct: number;
    tdsPct: number;
    gstOnFeePct: number;
    escrowEnabled: boolean;
  };
  entries: IndiaExpertPayoutLedgerEntry[];
  summary: {
    pendingCount: number;
    pendingInr: number;
    approvedCount: number;
    approvedInr: number;
    paidCount: number;
    paidInr: number;
    failedCount: number;
    failedInr: number;
    cancelledCount: number;
    notConfiguredCount: number;
    totalGrossInr: number;
    totalPlatformFeeInr: number;
    totalPlatformFeeGstInr: number;
    totalTdsInr: number;
    totalPayoutInr: number;
  };
  disclaimer: string;
}

export async function getIndiaExpertPayoutLedger(params: {
  db: IndiaStore;
  userId: string;
  env?: NodeJS.ProcessEnv;
}): Promise<IndiaExpertPayoutLedger> {
  const config = resolveMarketplaceConfig(params.env ?? process.env);
  const records = await params.db.listIndiaRecords(params.userId, 'india_expert_booking', {
    limit: 200,
  });
  const bookings = records.map(bookingFromRecord);
  const entries: IndiaExpertPayoutLedgerEntry[] = bookings
    .filter(
      (booking) => booking.payoutStatus !== 'not_configured' || booking.paymentStatus === 'paid',
    )
    .map((booking) => {
      const invoice = buildMarketplaceInvoice(booking);
      return {
        bookingId: booking.id,
        expertId: booking.expertId,
        expertName: booking.expertName,
        topic: booking.topic,
        status: booking.status,
        paymentStatus: booking.paymentStatus,
        payoutStatus: booking.payoutStatus,
        currency: 'INR' as const,
        grossInr: booking.priceInr,
        platformFeePct: booking.platformFeePct,
        platformFeeInr: booking.platformFeeInr,
        platformFeeGstPct: booking.platformFeeGstPct ?? INDIA_EXPERT_GST_ON_FEE_PCT,
        platformFeeGstInr: booking.platformFeeGstInr ?? 0,
        tdsPct: booking.tdsPct ?? INDIA_EXPERT_TDS_PCT,
        tdsInr: booking.tdsInr ?? 0,
        payoutInr: booking.payoutAmountInr,
        invoiceNumber: invoice.invoiceNumber,
        invoice,
        ...(booking.escrowStatus ? { escrowStatus: booking.escrowStatus } : {}),
        ...(booking.paidAt ? { paidAt: booking.paidAt } : {}),
        ...(booking.payoutRequestedAt ? { payoutRequestedAt: booking.payoutRequestedAt } : {}),
        ...(booking.payoutApprovedAt ? { payoutApprovedAt: booking.payoutApprovedAt } : {}),
        ...(booking.payoutPaidAt ? { payoutPaidAt: booking.payoutPaidAt } : {}),
        ...(booking.payoutFailedAt ? { payoutFailedAt: booking.payoutFailedAt } : {}),
        ...(booking.payoutFailureReason
          ? { payoutFailureReason: booking.payoutFailureReason }
          : {}),
        ...(booking.payoutRef ? { payoutRef: booking.payoutRef } : {}),
        ...(booking.refundedAt ? { refundedAt: booking.refundedAt } : {}),
        ...(booking.refundReason ? { refundReason: booking.refundReason } : {}),
        ...(booking.updatedAt ? { updatedAt: booking.updatedAt } : {}),
      };
    });
  const pending = entries.filter((entry) => entry.payoutStatus === 'pending');
  const approved = entries.filter((entry) => entry.payoutStatus === 'approved');
  const paid = entries.filter((entry) => entry.payoutStatus === 'paid');
  const failed = entries.filter((entry) => entry.payoutStatus === 'failed');
  const provider = config.paymentProvider;
  return {
    provider,
    configured: provider === 'manual' || config.pspConfigured,
    config: {
      platformFeePct: config.platformFeePct,
      tdsPct: config.tdsPct,
      gstOnFeePct: config.gstOnFeePct,
      escrowEnabled: config.escrowEnabled,
    },
    entries,
    summary: {
      pendingCount: pending.length,
      pendingInr: roundInr(pending.reduce((sum, entry) => sum + entry.payoutInr, 0)),
      approvedCount: approved.length,
      approvedInr: roundInr(approved.reduce((sum, entry) => sum + entry.payoutInr, 0)),
      paidCount: paid.length,
      paidInr: roundInr(paid.reduce((sum, entry) => sum + entry.payoutInr, 0)),
      failedCount: failed.length,
      failedInr: roundInr(failed.reduce((sum, entry) => sum + entry.payoutInr, 0)),
      cancelledCount: entries.filter((entry) => entry.payoutStatus === 'cancelled').length,
      notConfiguredCount: bookings.filter((booking) => booking.payoutStatus === 'not_configured')
        .length,
      totalGrossInr: roundInr(entries.reduce((sum, entry) => sum + entry.grossInr, 0)),
      totalPlatformFeeInr: roundInr(entries.reduce((sum, entry) => sum + entry.platformFeeInr, 0)),
      totalPlatformFeeGstInr: roundInr(
        entries.reduce((sum, entry) => sum + entry.platformFeeGstInr, 0),
      ),
      totalTdsInr: roundInr(entries.reduce((sum, entry) => sum + entry.tdsInr, 0)),
      totalPayoutInr: roundInr(entries.reduce((sum, entry) => sum + entry.payoutInr, 0)),
    },
    disclaimer:
      'Payout ledger is derived from booking payment state. Payouts are settled manually by operators (pending -> approved -> paid/failed); platform fee, GST on fee and TDS are computed per configured rates.',
  };
}

export interface IndiaExpertPayoutRequestResult {
  ok: true;
  idempotent?: boolean;
  status: 'pending' | 'paid';
  provider: 'manual';
  configured: true;
  payoutStatus: IndiaExpertPayoutStatus;
  booking: IndiaExpertBooking;
  auditId?: string;
  message: string;
}

export async function requestIndiaExpertPayout(params: {
  db: IndiaStore;
  userId: string;
  bookingId: string;
  now?: Date;
  env?: NodeJS.ProcessEnv;
}): Promise<IndiaExpertPayoutRequestResult> {
  const { db, userId } = params;
  const now = params.now ?? new Date();
  const config = resolveMarketplaceConfig(params.env ?? process.env);
  const { record, booking } = await loadBookingRecord(db, userId, params.bookingId);
  if (booking.payoutStatus === 'paid') {
    return {
      ok: true,
      idempotent: true,
      status: 'paid',
      provider: 'manual',
      configured: true,
      payoutStatus: 'paid',
      booking,
      message: 'Payout for this booking is already recorded as paid.',
    };
  }
  if (booking.paymentStatus !== 'paid') {
    throw new CommerceError(409, 'Payout can only be requested for a paid booking');
  }
  if (booking.payoutStatus === 'cancelled') {
    throw new CommerceError(409, 'Payout for this booking was cancelled');
  }
  if (config.escrowEnabled && booking.status !== 'completed' && booking.status !== 'requested') {
    throw new CommerceError(409, 'Escrow payout is released only after the session is completed', {
      code: 'escrow_release_pending',
    });
  }
  if (
    booking.payoutStatus === 'approved' ||
    (booking.payoutStatus === 'pending' && booking.payoutRequestedAt)
  ) {
    return {
      ok: true,
      idempotent: true,
      status: 'pending',
      provider: 'manual',
      configured: true,
      payoutStatus: booking.payoutStatus,
      booking,
      message: `Payout request is already ${booking.payoutStatus}.`,
    };
  }
  const timestamp = now.toISOString();
  const updated = await db.updateIndiaRecord(userId, 'india_expert_booking', booking.id, {
    ...record.data,
    payoutStatus: 'pending',
    payoutRequestedAt: booking.payoutRequestedAt ?? timestamp,
    updatedAt: timestamp,
  });
  if (!updated) {
    throw new CommerceError(404, `Unknown booking: ${booking.id}`);
  }
  const requested = bookingFromRecord(updated);
  const auditId = await recordMarketplaceAudit(db, userId, {
    action: 'payout.requested',
    bookingId: requested.id,
    expertId: requested.expertId,
    fromPayoutStatus: booking.payoutStatus,
    toPayoutStatus: 'pending',
    amountInr: requested.payoutAmountInr,
    actorId: userId,
    createdAt: timestamp,
  });
  return {
    ok: true,
    idempotent: false,
    status: 'pending',
    provider: 'manual',
    configured: true,
    payoutStatus: 'pending',
    booking: requested,
    ...(auditId ? { auditId } : {}),
    message:
      'Payout request recorded as pending for manual settlement (failed payouts can be retried to pending).',
  };
}

interface MarketplaceUsageStore extends IndiaStore {
  createUsageRecord?: (input: Record<string, unknown>) => Promise<unknown>;
}

async function recordMarketplaceAudit(
  db: IndiaStore,
  userId: string,
  entry: Record<string, unknown>,
): Promise<string | null> {
  try {
    const record = await db.createIndiaRecord(userId, INDIA_MARKETPLACE_AUDIT_KIND, entry);
    return record.id;
  } catch {
    return null;
  }
}

async function recordMarketplaceUsage(
  db: IndiaStore,
  userId: string,
  action: string,
  amountInr: number,
  metadata: Record<string, unknown>,
): Promise<void> {
  const createUsageRecord = (db as MarketplaceUsageStore).createUsageRecord;
  if (typeof createUsageRecord !== 'function') {
    return;
  }
  try {
    await createUsageRecord({
      scope: 'user',
      userId,
      key: `india.${action}`,
      value: amountInr,
      unit: 'inr',
      metadata,
    });
  } catch {
    // usage emission is best-effort; the audit record above is the durable trail
  }
}

export interface IndiaExpertManualSettlementResult {
  ok: true;
  idempotent: boolean;
  provider: 'manual';
  paymentStatus: 'paid';
  payoutStatus: IndiaExpertPayoutStatus;
  booking: IndiaExpertBooking;
  invoice?: MarketplaceInvoice;
  auditId?: string;
  message: string;
}

/**
 * Manual/operator settlement: marks a booking payment as paid (manual provider)
 * and moves payout to pending. Scoped to the owning user and idempotent when
 * the booking is already paid with the same/omitted reference.
 */
export async function settleIndiaExpertBookingPayment(params: {
  db: IndiaStore;
  userId: string;
  bookingId: string;
  body?: Record<string, unknown>;
  now?: Date;
  env?: NodeJS.ProcessEnv;
}): Promise<IndiaExpertManualSettlementResult> {
  const { db, userId, body = {} } = params;
  const now = params.now ?? new Date();
  const config = resolveMarketplaceConfig(params.env ?? process.env);
  const { record, booking } = await loadBookingRecord(db, userId, params.bookingId);
  let paymentRef: string | undefined;
  if (body.paymentRef !== undefined && body.paymentRef !== null && body.paymentRef !== '') {
    paymentRef = requireString(body.paymentRef, 'paymentRef', { maxLength: 120 });
  }
  let note: string | undefined;
  if (body.note !== undefined && body.note !== null && body.note !== '') {
    note = requireString(body.note, 'note', { maxLength: 500 });
  }
  if (booking.status === 'cancelled') {
    throw new CommerceError(409, `Cannot settle payment for a ${booking.status} booking`);
  }
  if (booking.paymentStatus === 'refunded') {
    throw new CommerceError(409, 'Refunded booking payment cannot be marked paid');
  }
  if (booking.paymentStatus === 'paid') {
    if (
      paymentRef !== undefined &&
      booking.paymentRef !== undefined &&
      paymentRef !== booking.paymentRef
    ) {
      throw new CommerceError(409, 'Booking is already paid with a different payment reference');
    }
    return {
      ok: true,
      idempotent: true,
      provider: 'manual',
      paymentStatus: 'paid',
      payoutStatus: booking.payoutStatus,
      booking,
      message: 'Booking payment is already recorded as paid.',
    };
  }

  const timestamp = now.toISOString();
  const resolvedPaymentRef = paymentRef ?? booking.paymentRef;
  const invoiceNumber = booking.invoiceNumber ?? marketplaceInvoiceNumber(booking.id, timestamp);
  const invoiceDate = booking.invoiceDate ?? timestamp.slice(0, 10);
  const patch = {
    ...record.data,
    paymentStatus: 'paid',
    paymentProvider: 'manual',
    ...(resolvedPaymentRef !== undefined ? { paymentRef: resolvedPaymentRef } : {}),
    paidAt: booking.paidAt ?? timestamp,
    invoiceNumber,
    invoiceDate,
    escrowStatus: config.escrowEnabled ? 'held' : (booking.escrowStatus ?? 'not_enabled'),
    payoutStatus: booking.payoutStatus === 'paid' ? 'paid' : 'pending',
    updatedAt: timestamp,
  };
  const updated =
    db.updateIndiaRecordIf && record.data.paymentStatus !== undefined
      ? await db.updateIndiaRecordIf(
          userId,
          'india_expert_booking',
          booking.id,
          { paymentStatus: booking.paymentStatus },
          patch,
        )
      : await db.updateIndiaRecord(userId, 'india_expert_booking', booking.id, patch);
  if (!updated) {
    const latest = await db.getIndiaRecord(userId, 'india_expert_booking', booking.id);
    if (!latest) {
      throw new CommerceError(404, `Unknown booking: ${booking.id}`);
    }
    const latestBooking = bookingFromRecord(latest);
    if (latestBooking.paymentStatus === 'paid') {
      return {
        ok: true,
        idempotent: true,
        provider: 'manual',
        paymentStatus: 'paid',
        payoutStatus: latestBooking.payoutStatus,
        booking: latestBooking,
        message: 'Booking payment is already recorded as paid.',
      };
    }
    throw new CommerceError(409, 'Booking payment state changed; retry settlement');
  }
  const settled = bookingFromRecord(updated);
  const auditId = await recordMarketplaceAudit(db, userId, {
    action: 'payment.settled',
    bookingId: settled.id,
    expertId: settled.expertId,
    fromPaymentStatus: booking.paymentStatus,
    toPaymentStatus: 'paid',
    provider: 'manual',
    paymentRef: resolvedPaymentRef ?? null,
    amountInr: settled.priceInr,
    invoiceNumber,
    note: note ?? null,
    actorId: userId,
    createdAt: timestamp,
  });
  if (!auditId) {
    // Roll back the state change when the durable audit trail cannot be written.
    await db.updateIndiaRecord(userId, 'india_expert_booking', booking.id, {
      ...record.data,
      updatedAt: timestamp,
    });
    throw new CommerceError(500, 'Audit trail unavailable; payment settlement rolled back', {
      code: 'audit_unavailable',
    });
  }
  await recordMarketplaceUsage(db, userId, 'marketplace.payment.settled', settled.priceInr, {
    bookingId: settled.id,
    paymentRef: resolvedPaymentRef ?? null,
  });
  return {
    ok: true,
    idempotent: false,
    provider: 'manual',
    paymentStatus: 'paid',
    payoutStatus: settled.payoutStatus,
    booking: settled,
    invoice: buildMarketplaceInvoice(settled),
    auditId,
    message: 'Booking payment recorded as manually settled; payout is pending.',
  };
}

export interface IndiaExpertPayoutTransitionResult {
  ok: true;
  idempotent: boolean;
  payoutStatus: IndiaExpertPayoutStatus;
  booking: IndiaExpertBooking;
  auditId?: string;
  message: string;
}

/**
 * Operator payout transition: pending -> approved -> paid/failed (failed can
 * be retried back to pending). Requires a paid booking, is user-scoped, uses
 * compare-and-set when available and writes an audit/usage record.
 */
export async function updateIndiaExpertPayoutStatus(params: {
  db: IndiaStore;
  userId: string;
  bookingId: string;
  body: Record<string, unknown>;
  now?: Date;
}): Promise<IndiaExpertPayoutTransitionResult> {
  const { db, userId, body = {} } = params;
  const now = params.now ?? new Date();
  const { record, booking } = await loadBookingRecord(db, userId, params.bookingId);
  const target = parseIndiaExpertPayoutStatus(body.payoutStatus ?? body.status);
  let payoutRef: string | undefined;
  if (body.payoutRef !== undefined && body.payoutRef !== null && body.payoutRef !== '') {
    payoutRef = requireString(body.payoutRef, 'payoutRef', { maxLength: 120 });
  }
  let note: string | undefined;
  if (body.note !== undefined && body.note !== null && body.note !== '') {
    note = requireString(body.note, 'note', { maxLength: 500 });
  }
  if (booking.paymentStatus !== 'paid') {
    throw new CommerceError(409, 'Payout transitions require a paid booking');
  }
  if (!canTransitionExpertPayout(booking.payoutStatus, target)) {
    throw new CommerceError(
      409,
      `Cannot change payout status from ${booking.payoutStatus} to ${target}`,
    );
  }
  if (booking.payoutStatus === target) {
    if (
      target === 'paid' &&
      payoutRef !== undefined &&
      booking.payoutRef !== undefined &&
      payoutRef !== booking.payoutRef
    ) {
      throw new CommerceError(409, 'Payout is already paid with a different reference');
    }
    return {
      ok: true,
      idempotent: true,
      payoutStatus: target,
      booking,
      message: `Payout is already ${target}.`,
    };
  }
  if (target === 'paid' && payoutRef === undefined && booking.payoutRef === undefined) {
    throw new CommerceError(400, 'payoutRef is required to mark payout paid');
  }

  const timestamp = now.toISOString();
  const resolvedPayoutRef = payoutRef ?? booking.payoutRef;
  const patch = {
    ...record.data,
    payoutStatus: target,
    updatedAt: timestamp,
    ...(resolvedPayoutRef !== undefined ? { payoutRef: resolvedPayoutRef } : {}),
    ...(target === 'approved' ? { payoutApprovedAt: timestamp } : {}),
    ...(target === 'paid' ? { payoutPaidAt: timestamp } : {}),
    ...(target === 'paid' && booking.escrowStatus === 'held' ? { escrowStatus: 'released' } : {}),
    ...(target === 'failed'
      ? { payoutFailedAt: timestamp, payoutFailureReason: note ?? 'marked_failed' }
      : {}),
    ...(target === 'pending'
      ? {
          payoutRequestedAt: booking.payoutRequestedAt ?? timestamp,
          payoutFailedAt: null,
          payoutFailureReason: null,
        }
      : {}),
  };
  const updated =
    db.updateIndiaRecordIf && record.data.payoutStatus !== undefined
      ? await db.updateIndiaRecordIf(
          userId,
          'india_expert_booking',
          booking.id,
          { payoutStatus: booking.payoutStatus },
          patch,
        )
      : await db.updateIndiaRecord(userId, 'india_expert_booking', booking.id, patch);
  if (!updated) {
    const latest = await db.getIndiaRecord(userId, 'india_expert_booking', booking.id);
    if (!latest) {
      throw new CommerceError(404, `Unknown booking: ${booking.id}`);
    }
    const latestBooking = bookingFromRecord(latest);
    if (latestBooking.payoutStatus === target) {
      return {
        ok: true,
        idempotent: true,
        payoutStatus: target,
        booking: latestBooking,
        message: `Payout is already ${target}.`,
      };
    }
    throw new CommerceError(409, 'Booking payout state changed; retry transition');
  }
  const transitioned = bookingFromRecord(updated);
  const auditId = await recordMarketplaceAudit(db, userId, {
    action: `payout.${target}`,
    bookingId: transitioned.id,
    expertId: transitioned.expertId,
    fromPayoutStatus: booking.payoutStatus,
    toPayoutStatus: target,
    payoutRef: resolvedPayoutRef ?? null,
    amountInr: transitioned.payoutAmountInr,
    tdsInr: transitioned.tdsInr ?? null,
    note: note ?? null,
    actorId: userId,
    createdAt: timestamp,
  });
  if (!auditId) {
    await db.updateIndiaRecord(userId, 'india_expert_booking', booking.id, {
      ...record.data,
      updatedAt: timestamp,
    });
    throw new CommerceError(500, 'Audit trail unavailable; payout transition rolled back', {
      code: 'audit_unavailable',
    });
  }
  await recordMarketplaceUsage(
    db,
    userId,
    `marketplace.payout.${target}`,
    transitioned.payoutAmountInr,
    { bookingId: transitioned.id, payoutRef: resolvedPayoutRef ?? null },
  );
  return {
    ok: true,
    idempotent: false,
    payoutStatus: target,
    booking: transitioned,
    auditId,
    message: `Payout marked ${target}.`,
  };
}

/**
 * Retries a failed payout by moving it back to `pending` (failed -> pending is
 * the only retryable transition). Paid/pending/approved/cancelled payouts are
 * rejected so an operator cannot double-pay.
 */
export async function retryIndiaExpertPayout(params: {
  db: IndiaStore;
  userId: string;
  bookingId: string;
  body?: Record<string, unknown>;
  now?: Date;
}): Promise<IndiaExpertPayoutTransitionResult> {
  const { db, userId, body = {} } = params;
  const { booking } = await loadBookingRecord(db, userId, params.bookingId);
  if (booking.payoutStatus === 'pending' || booking.payoutStatus === 'approved') {
    return {
      ok: true,
      idempotent: true,
      payoutStatus: booking.payoutStatus,
      booking,
      message: `Payout is already ${booking.payoutStatus}.`,
    };
  }
  if (booking.payoutStatus !== 'failed') {
    throw new CommerceError(
      409,
      `Only a failed payout can be retried (current: ${booking.payoutStatus})`,
    );
  }
  return updateIndiaExpertPayoutStatus({
    db,
    userId,
    bookingId: params.bookingId,
    body: { ...body, payoutStatus: 'pending' },
    now: params.now,
  });
}

export interface IndiaExpertRefundResult {
  ok: true;
  idempotent: boolean;
  paymentStatus: 'refunded';
  payoutStatus: IndiaExpertPayoutStatus;
  booking: IndiaExpertBooking;
  refundAmountInr: number;
  auditId?: string;
  message: string;
}

/**
 * Refunds a booking payment (operator action). Idempotent on repeat calls;
 * cancels a pending payout unless it was already paid, marks escrow refunded
 * and writes an audit record (rolled back if audit cannot be persisted).
 */
export async function refundIndiaExpertBooking(params: {
  db: IndiaStore;
  userId: string;
  bookingId: string;
  body?: Record<string, unknown>;
  now?: Date;
}): Promise<IndiaExpertRefundResult> {
  const { db, userId, body = {} } = params;
  const now = params.now ?? new Date();
  const { record, booking } = await loadBookingRecord(db, userId, params.bookingId);
  let reason: string | undefined;
  if (body.reason !== undefined && body.reason !== null && body.reason !== '') {
    reason = requireString(body.reason, 'reason', { maxLength: 300 });
  }
  let refundRef: string | undefined;
  if (body.refundRef !== undefined && body.refundRef !== null && body.refundRef !== '') {
    refundRef = requireString(body.refundRef, 'refundRef', { maxLength: 120 });
  }
  if (booking.paymentStatus === 'refunded') {
    return {
      ok: true,
      idempotent: true,
      paymentStatus: 'refunded',
      payoutStatus: booking.payoutStatus,
      booking,
      refundAmountInr: booking.priceInr,
      message: 'Booking payment is already refunded.',
    };
  }
  if (booking.paymentStatus !== 'paid' && booking.paymentStatus !== 'pending') {
    throw new CommerceError(409, 'Only paid or pending bookings can be refunded');
  }
  if (booking.payoutStatus === 'paid') {
    throw new CommerceError(409, 'Cannot refund a booking whose payout is already paid');
  }
  const timestamp = now.toISOString();
  const patch = {
    ...record.data,
    paymentStatus: 'refunded',
    payoutStatus: 'cancelled',
    escrowStatus:
      booking.escrowStatus === 'held' ? 'refunded' : (booking.escrowStatus ?? 'not_enabled'),
    refundedAt: timestamp,
    ...(reason !== undefined ? { refundReason: reason } : {}),
    ...(refundRef !== undefined ? { refundRef } : {}),
    updatedAt: timestamp,
  };
  const updated =
    db.updateIndiaRecordIf && record.data.paymentStatus !== undefined
      ? await db.updateIndiaRecordIf(
          userId,
          'india_expert_booking',
          booking.id,
          { paymentStatus: booking.paymentStatus },
          patch,
        )
      : await db.updateIndiaRecord(userId, 'india_expert_booking', booking.id, patch);
  if (!updated) {
    const latest = await db.getIndiaRecord(userId, 'india_expert_booking', booking.id);
    if (!latest) {
      throw new CommerceError(404, `Unknown booking: ${booking.id}`);
    }
    const latestBooking = bookingFromRecord(latest);
    if (latestBooking.paymentStatus === 'refunded') {
      return {
        ok: true,
        idempotent: true,
        paymentStatus: 'refunded',
        payoutStatus: latestBooking.payoutStatus,
        booking: latestBooking,
        refundAmountInr: latestBooking.priceInr,
        message: 'Booking payment is already refunded.',
      };
    }
    throw new CommerceError(409, 'Booking payment state changed; retry refund');
  }
  const refunded = bookingFromRecord(updated);
  const auditId = await recordMarketplaceAudit(db, userId, {
    action: 'payment.refunded',
    bookingId: refunded.id,
    expertId: refunded.expertId,
    fromPaymentStatus: booking.paymentStatus,
    toPaymentStatus: 'refunded',
    fromPayoutStatus: booking.payoutStatus,
    toPayoutStatus: 'cancelled',
    amountInr: refunded.priceInr,
    refundRef: refundRef ?? null,
    reason: reason ?? null,
    actorId: userId,
    createdAt: timestamp,
  });
  if (!auditId) {
    await db.updateIndiaRecord(userId, 'india_expert_booking', booking.id, {
      ...record.data,
      updatedAt: timestamp,
    });
    throw new CommerceError(500, 'Audit trail unavailable; refund rolled back', {
      code: 'audit_unavailable',
    });
  }
  await recordMarketplaceUsage(db, userId, 'marketplace.payment.refunded', refunded.priceInr, {
    bookingId: refunded.id,
    refundRef: refundRef ?? null,
  });
  return {
    ok: true,
    idempotent: false,
    paymentStatus: 'refunded',
    payoutStatus: refunded.payoutStatus,
    booking: refunded,
    refundAmountInr: refunded.priceInr,
    auditId,
    message: 'Booking payment refunded; payout cancelled.',
  };
}
