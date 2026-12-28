import { apiBaseUrl, request } from 'librechat-data-provider';
import type {
  ApplyReferralResult,
  AuditEntry,
  CitationVerifyResult,
  Connector,
  Conversation,
  DetectResult,
  DocumentAction,
  DocumentRecord,
  Expert,
  ExpertBooking,
  Habit,
  IndiaReferralSummary,
  Language,
  Message,
  MessagingChannel,
  PaymentPlan,
  Payment,
  RedactResult,
  TemplateItem,
  TodayResponse,
  Transaction,
  TransformResult,
  TrustSettings,
  UpiCreateResult,
} from './types';

const base = () => `${apiBaseUrl()}/api/india`;

const httpGet = <T>(path: string) => request.get(path) as Promise<T>;
const httpPost = <T>(path: string, body?: unknown) => request.post(path, body) as Promise<T>;
const httpPut = <T>(path: string, body?: unknown) => request.put(path, body) as Promise<T>;
const httpPatch = <T>(path: string, body?: unknown) => request.patch(path, body) as Promise<T>;
const httpDelete = <T>(path: string) => request.delete(path) as Promise<T>;

export function withQuery(
  path: string,
  params: Record<string, string | number | undefined>,
): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value != null && value !== '') {
      query.set(key, String(value));
    }
  }
  const suffix = query.toString();
  return suffix.length > 0 ? `${path}?${suffix}` : path;
}

export function errorMessage(error: unknown, fallback: string): string {
  if (error != null && typeof error === 'object') {
    const response = (error as { response?: { data?: { error?: unknown } } }).response;
    const serverError = response?.data?.error;
    if (typeof serverError === 'string' && serverError !== '') {
      return serverError;
    }
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  if (typeof error === 'string' && error !== '') {
    return error;
  }
  return fallback;
}

const seg = (value: string) => encodeURIComponent(value);

export interface TrustSettingsResponse extends Partial<TrustSettings> {
  settings?: TrustSettings;
}

export const indiaApi = {
  // Core: language
  getLanguages: () => httpGet<{ languages: Language[] }>(`${base()}/language/languages`),
  detectLanguage: (text: string) => httpPost<DetectResult>(`${base()}/language/detect`, { text }),
  transformLanguage: (payload: {
    text: string;
    targetLanguage: string;
    mode?: 'standard' | 'hinglish' | 'transliterate';
  }) => httpPost<TransformResult>(`${base()}/language/transform`, payload),

  // Core: messaging
  getMessagingStatus: () => httpGet<{ channels: MessagingChannel[] }>(`${base()}/messaging/status`),
  sendMessage: (payload: { channel: string; to: string; text: string }) =>
    httpPost<{
      ok: boolean;
      messageId?: string | null;
      mode?: string;
      error?: string;
    }>(`${base()}/messaging/send`, payload),
  getConversations: () =>
    httpGet<{ conversations: Conversation[] }>(`${base()}/messaging/conversations`),
  getConversationMessages: (id: string) =>
    httpGet<{ messages: Message[] }>(`${base()}/messaging/conversations/${seg(id)}/messages`),

  // Core: today + habits
  getToday: (timezone: string) =>
    httpGet<TodayResponse>(withQuery(`${base()}/today`, { timezone })),
  getHabits: (timezone?: string) =>
    httpGet<{ habits: Habit[] }>(withQuery(`${base()}/habits`, { timezone })),
  createHabit: (payload: {
    title: string;
    cadence: string;
    targetPerWeek?: number;
    timezone?: string;
  }) => httpPost<{ habit: Habit }>(`${base()}/habits`, payload),
  checkinHabit: (id: string, timezone?: string) =>
    httpPost<{ habit: Habit }>(
      `${base()}/habits/${seg(id)}/checkin`,
      timezone != null && timezone !== '' ? { timezone } : {},
    ),

  // Core: documents
  getDocuments: () => httpGet<{ documents: DocumentRecord[] }>(`${base()}/documents`),
  deleteDocument: (id: string) => httpDelete<{ ok?: boolean }>(`${base()}/documents/${seg(id)}`),
  ocrDocument: (payload: {
    text?: string;
    imageBase64?: string;
    imageUrl?: string;
    fileName?: string;
    language?: string;
  }) => httpPost<{ document: DocumentRecord }>(`${base()}/documents/ocr`, payload),
  documentAction: (id: string, action: DocumentAction) =>
    httpPost<{ ok: boolean; result: unknown }>(`${base()}/documents/${seg(id)}/actions`, {
      action,
    }),

  // Core: trust
  getTrustSettings: () => httpGet<TrustSettingsResponse>(`${base()}/trust/settings`),
  updateTrustSettings: (settings: TrustSettings) =>
    httpPut<TrustSettingsResponse>(`${base()}/trust/settings`, settings),
  redactPii: (text: string) => httpPost<RedactResult>(`${base()}/trust/redact`, { text }),
  getAudit: (limit = 20) =>
    httpGet<{ entries: AuditEntry[] }>(withQuery(`${base()}/trust/audit`, { limit })),
  verifyCitations: (payload: { text: string; sources?: string[] }) =>
    httpPost<CitationVerifyResult>(`${base()}/trust/citations/verify`, payload),

  // Commerce: payments
  getPlans: () => httpGet<{ plans: PaymentPlan[] }>(`${base()}/payments/plans`),
  createUpiPayment: (payload: { planId?: string; amountInr: number; purpose?: string }) =>
    httpPost<UpiCreateResult>(`${base()}/payments/upi/create`, payload),
  verifyUpiPayment: (payload: { paymentId: string; providerTxnId?: string }) =>
    httpPost<{ ok: boolean; payment?: Payment }>(`${base()}/payments/upi/verify`, payload),
  getTransactions: () =>
    httpGet<{ transactions: Transaction[] }>(`${base()}/payments/transactions`),
  getCredits: () => httpGet<unknown>(`${base()}/payments/credits`),
  getReferrals: () => httpGet<IndiaReferralSummary>(`${base()}/payments/referrals`),
  applyReferral: (code: string) =>
    httpPost<ApplyReferralResult>(`${base()}/payments/referrals/apply`, { code }),

  // Commerce: India connectors
  getConnectors: () =>
    httpGet<{ providers?: Connector[]; connectors?: Connector[] }>(`${base()}/india-connectors`),
  getConnectorStatus: (provider: string) =>
    httpGet<Connector>(`${base()}/india-connectors/${seg(provider)}/status`),
  connectConnector: (provider: string) =>
    httpPost<unknown>(`${base()}/india-connectors/${seg(provider)}/connect`, {}),
  disconnectConnector: (provider: string) =>
    httpPost<unknown>(`${base()}/india-connectors/${seg(provider)}/disconnect`, {}),
  executeConnector: (provider: string, payload: unknown = {}) =>
    httpPost<unknown>(`${base()}/india-connectors/${seg(provider)}/execute`, payload),

  // Commerce: templates
  getTemplates: (params: { category?: string; role?: string; q?: string } = {}) =>
    httpGet<{ templates: TemplateItem[] }>(withQuery(`${base()}/templates`, params)),
  getTemplate: (id: string) =>
    httpGet<{ template: TemplateItem }>(`${base()}/templates/${seg(id)}`),
  applyTemplate: (id: string, fields: Record<string, string> = {}) =>
    httpPost<{ ok?: boolean; result?: unknown; [key: string]: unknown }>(
      `${base()}/templates/${seg(id)}/apply`,
      { fields },
    ),

  // Commerce: marketplace experts
  getExperts: (params: { role?: string; q?: string } = {}) =>
    httpGet<{ experts: Expert[] }>(withQuery(`${base()}/marketplace/experts`, params)),
  getExpert: (id: string) =>
    httpGet<{ expert: Expert }>(`${base()}/marketplace/experts/${seg(id)}`),
  rateExpert: (id: string, payload: { rating: number; review?: string }) =>
    httpPost<unknown>(`${base()}/marketplace/experts/${seg(id)}/rate`, payload),
  bookExpert: (id: string, payload: { topic: string; slot?: string }) =>
    httpPost<unknown>(`${base()}/marketplace/experts/${seg(id)}/book`, payload),

  // Commerce: marketplace bookings
  getBookings: (params: { expertId?: string; status?: string } = {}) =>
    httpGet<{ bookings: ExpertBooking[] }>(withQuery(`${base()}/marketplace/bookings`, params)),
  updateBookingStatus: (
    id: string,
    payload: { status?: string; paymentStatus?: string; leadStatus?: string },
  ) => httpPatch<unknown>(`${base()}/marketplace/bookings/${seg(id)}/status`, payload),
  rescheduleBooking: (id: string, slot: string) =>
    httpPost<unknown>(`${base()}/marketplace/bookings/${seg(id)}/reschedule`, { slot }),
  cancelBooking: (id: string, reason?: string) =>
    httpPost<unknown>(
      `${base()}/marketplace/bookings/${seg(id)}/cancel`,
      reason != null && reason !== '' ? { reason } : {},
    ),
  initiateBookingPayment: (id: string) =>
    httpPost<unknown>(`${base()}/marketplace/bookings/${seg(id)}/payment`, {}),
  requestBookingPayout: (id: string) =>
    httpPost<unknown>(`${base()}/marketplace/bookings/${seg(id)}/payout`, {}),
  settleBookingPayment: (id: string, payload: { paymentRef?: string; note?: string } = {}) =>
    httpPost<unknown>(`${base()}/marketplace/bookings/${seg(id)}/settle`, payload),
  refundBookingPayment: (id: string, payload: { reason?: string; refundRef?: string } = {}) =>
    httpPost<unknown>(`${base()}/marketplace/bookings/${seg(id)}/refund`, payload),
  updateBookingPayoutStatus: (
    id: string,
    payload: { payoutStatus: string; payoutRef?: string; note?: string },
  ) => httpPatch<unknown>(`${base()}/marketplace/bookings/${seg(id)}/payout/status`, payload),
  getPayoutLedger: () => httpGet<unknown>(`${base()}/marketplace/payouts`),
};
