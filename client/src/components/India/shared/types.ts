export type UnknownRecord = Record<string, unknown>;

export interface Language {
  code: string;
  name: string;
  nativeName?: string;
  script?: string;
  tts?: boolean;
}

export interface DetectResult {
  language: string;
  script?: string;
  confidence?: number;
  hinglish?: boolean;
}

export interface TransformResult {
  text: string;
  language?: string;
  mode?: string;
  sourceLanguage?: string;
}

export interface MessagingChannel {
  channel: string;
  configured?: boolean;
  mode?: string;
  webhookPath?: string;
}

export interface Conversation {
  id?: string;
  _id?: string;
  channel?: string;
  name?: string;
  contactName?: string;
  contactId?: string;
  contact?: string;
  title?: string;
  lastMessage?: string;
  lastMessageAt?: string;
  updatedAt?: string;
  [key: string]: unknown;
}

export interface Message {
  id?: string;
  _id?: string;
  text?: string;
  body?: string;
  content?: string;
  direction?: string;
  sender?: string;
  from?: string;
  createdAt?: string;
  [key: string]: unknown;
}

export interface TodaySections {
  tasks?: unknown;
  habits?: unknown;
  study?: unknown;
  business?: unknown;
  research?: unknown;
  reminders?: unknown;
  notifications?: unknown;
  [key: string]: unknown;
}

export interface ProactiveNextAction {
  kind: string;
  title: string;
  detail?: string;
  link?: string;
}

export interface ProactiveBrief {
  dateKey: string;
  timezone: string;
  generatedAt: string;
  greeting: string;
  summary: string;
  todaySummary?: string;
  counts: Record<string, number>;
  nextActions: ProactiveNextAction[];
  text: string;
}

export interface TodayResponse {
  dateKey?: string;
  timezone?: string;
  greeting?: string;
  sections?: TodaySections;
  summary?: unknown;
  proactive?: ProactiveBrief;
}

export interface Habit {
  id: string;
  title: string;
  cadence?: string;
  targetPerWeek?: number;
  streak?: number;
  doneToday?: boolean;
  checkedInToday?: boolean;
  [key: string]: unknown;
}

export interface DocumentRecord {
  id: string;
  type?: string;
  title?: string;
  text?: string;
  fields?: unknown;
  tables?: unknown;
  piiRedacted?: boolean | unknown[];
  confidence?: number;
  createdAt?: string;
  [key: string]: unknown;
}

export type DocumentAction = 'study' | 'expense' | 'task' | 'invoice';

export interface TrustSettings {
  noTraining: boolean;
  piiRedaction: boolean;
  dataResidency: boolean;
  auditLog: boolean;
}

export interface RedactResult {
  text: string;
  redactions: unknown[];
}

export interface CitationVerifyResult {
  citations?: unknown[];
  disclaimers?: unknown[];
  flags?: unknown[];
  trustScore?: number;
  [key: string]: unknown;
}

export interface AuditEntry {
  id?: string;
  action?: string;
  createdAt?: string;
  [key: string]: unknown;
}

export interface PaymentPlan {
  id: string;
  name?: string;
  title?: string;
  priceInr?: number;
  amountInr?: number;
  description?: string;
  credits?: number;
  audience?: string;
  period?: string;
  features?: string[];
  [key: string]: unknown;
}

export interface IndiaReferral {
  id: string;
  role: 'code' | 'applied';
  code: string;
  status: 'active' | 'pending' | 'rewarded';
  rewardCredits: number;
  paymentId?: string | null;
  appliedAt?: string;
  rewardedAt?: string | null;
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

export interface ApplyReferralResult {
  ok: true;
  referral: IndiaReferral;
  summary: IndiaReferralSummary;
}

export interface Payment {
  id?: string;
  _id?: string;
  planId?: string;
  amountInr?: number;
  purpose?: string;
  status?: string;
  providerTxnId?: string;
  createdAt?: string;
  [key: string]: unknown;
}

export interface UpiCreateResult {
  ok: boolean;
  payment?: Payment;
  upiUri?: string;
  qrPayload?: string;
  mode?: string;
}

export interface Transaction {
  id?: string;
  amountInr?: number;
  status?: string;
  purpose?: string;
  createdAt?: string;
  [key: string]: unknown;
}

export interface Connector {
  provider?: string;
  id?: string;
  key?: string;
  name?: string;
  configured?: boolean;
  connected?: boolean;
  mode?: string;
  description?: string;
  [key: string]: unknown;
}

export interface TemplateItem {
  id: string;
  title?: string;
  name?: string;
  description?: string;
  category?: string;
  role?: string;
  body?: string;
  content?: string;
  fields?: unknown;
  [key: string]: unknown;
}

export interface Expert {
  id: string;
  name?: string;
  role?: string;
  title?: string;
  bio?: string;
  description?: string;
  rating?: number;
  rate?: number;
  rateInr?: number;
  priceInr?: number;
  hourlyRate?: number;
  sessions?: number;
  reviewCount?: number;
  verified?: boolean;
  [key: string]: unknown;
}

export interface ExpertBooking {
  id: string;
  expertId: string;
  expertName: string;
  topic: string;
  slot: string | null;
  status: 'requested' | 'confirmed' | 'completed' | 'cancelled' | string;
  paymentStatus: 'unpaid' | 'pending' | 'paid' | 'refunded' | string;
  leadStatus?: string;
  priceInr: number;
  currency?: string;
  paymentProvider?: string;
  payoutStatus?: string;
  notes?: string;
  createdAt?: string;
  updatedAt?: string;
  cancelReason?: string;
  [key: string]: unknown;
}
