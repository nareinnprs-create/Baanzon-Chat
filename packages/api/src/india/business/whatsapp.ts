import {
  formatInr,
  getBusinessPhrases,
  resolveBusinessLanguage,
  type BusinessLanguage,
} from './language';
import { BusinessValidationError, type BusinessLlm } from './types';

export type CopilotIntent = 'reply' | 'product' | 'campaign' | 'review' | 'order_status';
export type CopilotTone = 'friendly' | 'formal' | 'promotional' | 'empathetic';

export interface WhatsAppCopilotInput {
  intent: CopilotIntent;
  message?: string;
  context?: unknown;
  language?: string;
  tone?: string;
  /** Explicit WhatsApp marketing consent for this customer; required before campaign sends. */
  optedIn?: boolean;
  campaignId?: string;
}

export interface CopilotSafety {
  safe: boolean;
  flags: string[];
  action: 'none' | 'replaced';
}

export interface CopilotOptInGuard {
  required: boolean;
  optedIn: boolean | null;
  allowed: boolean;
  campaignId: string | null;
}

export interface WhatsAppCopilotResult {
  intent: CopilotIntent;
  language: BusinessLanguage;
  tone: CopilotTone;
  text: string;
  generatedBy: 'llm' | 'template';
  safety: CopilotSafety;
  optIn: CopilotOptInGuard;
}

export interface WhatsAppCopilotOptions {
  llm?: BusinessLlm;
  signal?: AbortSignal;
  /** When true, campaign sends with omitted `optedIn` are denied (production/consent-store mode). */
  requireOptIn?: boolean;
}

const INTENTS: CopilotIntent[] = ['reply', 'product', 'campaign', 'review', 'order_status'];
const TONES: CopilotTone[] = ['friendly', 'formal', 'promotional', 'empathetic'];
const MAX_MESSAGE_LENGTH = 4000;

const UNSAFE_PATTERNS: Array<{ flag: string; pattern: RegExp }> = [
  { flag: 'credential_request', pattern: /\b(otp|upi\s*pin|cvv|password|passcode)\b/i },
  { flag: 'fraud', pattern: /\b(hack|phish(?:ing)?|scam|fraud|launder)\b/i },
  { flag: 'violence', pattern: /\b(bomb|terror|kill|weapon|drugs?)\b/i },
];

function cleanText(value: unknown, max = 1000): string {
  if (value === undefined || value === null) {
    return '';
  }
  return (
    String(value)
      // eslint-disable-next-line no-control-regex -- strip control characters from customer input
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, max)
  );
}

function normalizeContext(context: unknown): Record<string, unknown> {
  if (context == null) {
    return {};
  }
  if (typeof context === 'string') {
    return { details: cleanText(context, 2000) };
  }
  if (typeof context === 'object' && !Array.isArray(context)) {
    return context as Record<string, unknown>;
  }
  return { details: cleanText(context, 2000) };
}

function ctxString(ctx: Record<string, unknown>, keys: string[], max = 500): string {
  for (const key of keys) {
    const value = ctx[key];
    if (typeof value === 'string' || typeof value === 'number') {
      const cleaned = cleanText(value, max);
      if (cleaned) {
        return cleaned;
      }
    }
  }
  return '';
}

function normalizeTone(intent: CopilotIntent, tone?: string): CopilotTone {
  const key = cleanText(tone, 30).toLowerCase() as CopilotTone;
  if (TONES.includes(key)) {
    return key;
  }
  if (intent === 'campaign' || intent === 'product') {
    return 'promotional';
  }
  if (intent === 'review') {
    return 'empathetic';
  }
  return 'friendly';
}

function detectSafetyFlags(...values: string[]): string[] {
  const combined = values.filter(Boolean).join(' \n ');
  const flags: string[] = [];
  for (const { flag, pattern } of UNSAFE_PATTERNS) {
    if (pattern.test(combined) && !flags.includes(flag)) {
      flags.push(flag);
    }
  }
  return flags;
}

function templateText(
  input: WhatsAppCopilotInput,
  ctx: Record<string, unknown>,
  language: BusinessLanguage,
  tone: CopilotTone,
): string {
  const p = getBusinessPhrases(language);
  const message = cleanText(input.message, MAX_MESSAGE_LENGTH);
  const customerName = ctxString(ctx, ['customerName', 'name', 'customer'], 80);
  const businessName = ctxString(ctx, ['businessName', 'sellerName', 'shopName'], 80);
  const greeting =
    tone === 'formal' && (language === 'en' || language === 'hinglish')
      ? `Dear ${customerName || 'Customer'},`
      : `${p.greeting}${customerName ? ` ${customerName}` : ''}${tone === 'formal' ? ',' : '!'}`;

  let body = '';
  if (input.intent === 'reply') {
    const direct = ctxString(ctx, ['reply', 'answer', 'response'], 800);
    const details = ctxString(ctx, ['details', 'summary', 'subject'], 800);
    const topic = direct || details || message;
    body = topic ? `${p.replyPrefix} "${topic}" ${p.thanks}.` : `${p.replyPrefix} ${p.thanks}.`;
  } else if (input.intent === 'product') {
    const name = ctxString(ctx, ['productName', 'name', 'product'], 100) || 'our product';
    const description = ctxString(ctx, ['description', 'features', 'details'], 500) || message;
    const rawPrice = ctx.price ?? ctx.mrp;
    const priceNumber = Number(String(rawPrice ?? '').replace(/[^0-9.]/g, ''));
    const priceLine =
      rawPrice !== undefined && rawPrice !== null && String(rawPrice).trim() !== ''
        ? Number.isFinite(priceNumber) && priceNumber > 0
          ? `Price: ₹${formatInr(priceNumber)}.`
          : `Price: ${cleanText(rawPrice, 40)}.`
        : '';
    body = `${p.productIntro}: ${name}${description ? ` — ${description}` : ''}.${
      priceLine ? ` ${priceLine}` : ''
    } ${p.campaignCta}.`;
  } else if (input.intent === 'campaign') {
    const headline =
      ctxString(ctx, ['headline', 'title', 'offer', 'details'], 160) ||
      message ||
      'Special offer for our customers';
    const offer = ctxString(ctx, ['offer', 'discount'], 80);
    const cta = ctxString(ctx, ['cta', 'link', 'url'], 160);
    body = `${headline}${offer && offer !== headline ? ` — ${offer}` : ''}. ${p.campaignCta}${
      cta ? `: ${cta}` : ''
    }.`;
  } else if (input.intent === 'review') {
    const ratingValue = Number(ctx.rating ?? ctx.stars);
    const review = ctxString(ctx, ['review', 'feedback', 'comment'], 400);
    const positive = !Number.isFinite(ratingValue) || ratingValue >= 3;
    body = positive
      ? `${p.reviewThanks}${review ? ` "${review}"` : ''}`
      : `${p.sorry} ${p.reviewLow}${review ? ` ("${review}")` : ''}`;
  } else {
    const orderId = ctxString(ctx, ['orderId', 'order_id', 'orderNumber', 'id'], 60);
    const status = ctxString(ctx, ['status', 'orderStatus'], 80) || 'processing';
    const eta = ctxString(ctx, ['eta', 'expectedDelivery'], 60);
    const trackingUrl = ctxString(ctx, ['trackingUrl', 'tracking_url', 'url'], 200);
    body = `${p.orderIntro}${orderId ? ` #${orderId}` : ''}: ${p.orderStatus} ${status}.${
      eta ? ` ETA: ${eta}.` : ''
    }${trackingUrl ? ` ${trackingUrl}` : ''}`;
  }

  const suffix = businessName ? `\n${p.closing}, ${businessName}` : `\n${p.closing}`;
  return `${greeting}\n${body}${suffix}`.trim();
}

function buildPrompt(
  input: WhatsAppCopilotInput,
  ctx: Record<string, unknown>,
  language: BusinessLanguage,
  tone: CopilotTone,
): string {
  const languageLabel =
    language === 'hinglish' ? 'Hinglish (Hindi written in Latin script)' : language;
  const contextText = JSON.stringify(ctx).slice(0, 1500);
  return [
    'You are a WhatsApp Business copilot for an Indian small business.',
    `Write a ${tone} "${input.intent}" message in language: ${languageLabel}.`,
    'Keep it under 120 words, plain text only, no markdown, no OTP/PIN/password requests.',
    `Customer message: ${cleanText(input.message, 1500) || '(none)'}`,
    `Business context: ${contextText}`,
    'Return only the message text.',
  ].join('\n');
}

export async function generateWhatsAppCopilot(
  input: WhatsAppCopilotInput,
  options: WhatsAppCopilotOptions = {},
): Promise<WhatsAppCopilotResult> {
  const intent = input?.intent;
  if (!INTENTS.includes(intent)) {
    throw new BusinessValidationError(
      'intent must be one of reply, product, campaign, review, order_status',
    );
  }
  const language = resolveBusinessLanguage(input.language);
  const tone = normalizeTone(intent, input.tone);
  const ctx = normalizeContext(input.context);
  const businessName = ctxString(ctx, ['businessName', 'sellerName', 'shopName'], 80);
  const p = getBusinessPhrases(language);
  const optedIn = typeof input.optedIn === 'boolean' ? input.optedIn : null;
  const optIn: CopilotOptInGuard = {
    required: intent === 'campaign',
    optedIn,
    allowed: !(
      intent === 'campaign' &&
      (optedIn === false || (optedIn === null && options.requireOptIn === true))
    ),
    campaignId: cleanText(input.campaignId, 60) || null,
  };
  if (!optIn.allowed) {
    return {
      intent,
      language,
      tone,
      text: '',
      generatedBy: 'template',
      safety: { safe: false, flags: ['opt_in_required'], action: 'replaced' },
      optIn,
    };
  }

  let text = '';
  let generatedBy: 'llm' | 'template' = 'template';
  if (options.llm) {
    try {
      const reply = await options.llm.complete(
        buildPrompt(input, ctx, language, tone),
        options.signal,
      );
      const cleaned = cleanText(reply, 2000);
      if (cleaned) {
        text = cleaned;
        generatedBy = 'llm';
      }
    } catch {
      // Deterministic template is the fallback when the gateway is unavailable.
    }
  }
  if (!text) {
    text = templateText(input, ctx, language, tone);
    generatedBy = 'template';
  }

  const flags = detectSafetyFlags(
    cleanText(input.message, 2000),
    JSON.stringify(ctx).slice(0, 2000),
    text,
  );
  if (flags.length > 0) {
    const safeText = `${p.greeting}${businessName ? `, ${businessName}` : ''}\n${p.replyPrefix} ${p.closing}.`;
    return {
      intent,
      language,
      tone,
      text: safeText,
      generatedBy,
      safety: { safe: false, flags, action: 'replaced' },
      optIn,
    };
  }

  return {
    intent,
    language,
    tone,
    text,
    generatedBy,
    safety: { safe: true, flags: [], action: 'none' },
    optIn,
  };
}
