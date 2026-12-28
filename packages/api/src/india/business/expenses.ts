import {
  BusinessValidationError,
  type OcrAdapter,
  type OcrExtractInput,
  type OcrExtractResult,
} from './types';
import {
  PAYMENT_METHODS,
  gstinStateCode,
  parseNumeric,
  round2,
  type InvoiceData,
  type PaymentMethod,
} from './billing';

export type ExpenseSource = 'manual' | 'bill_ocr';

export interface ParsedBill {
  vendor: string;
  date: string | null;
  amount: number | null;
  gstAmount: number;
  gstin: string | null;
  invoiceNumber: string | null;
  category: string;
  confidence: number;
  fieldsFound: string[];
}

export interface ExpenseInput {
  date?: string;
  vendor: string;
  category?: string;
  amount: number | string;
  gstAmount?: number | string;
  paymentMode?: string;
  note?: string;
  source?: string;
  invoiceNumber?: string;
  gstin?: string;
  confidence?: number | string;
  gstRate?: number | string;
  cgst?: number | string;
  sgst?: number | string;
  igst?: number | string;
  interState?: boolean;
  buyerState?: string;
}

export interface ExpenseData {
  date: string;
  vendor: string;
  category: string;
  amount: number;
  gstAmount: number;
  cgst?: number;
  sgst?: number;
  igst?: number;
  gstRate?: number;
  paymentMode: PaymentMethod;
  note: string;
  source: ExpenseSource;
  invoiceNumber: string;
  gstin: string;
  confidence: number;
}

export interface CashflowSummary {
  generatedAt: string;
  income: number;
  expenses: number;
  net: number;
  monthlyTrend: Array<{ month: string; income: number; expenses: number; net: number }>;
  categoryBreakdown: Array<{ category: string; amount: number; count: number }>;
  gst: { output: number; input: number; netPayable: number };
  invoiceCount: number;
  expenseCount: number;
}

const GSTIN_PATTERN = /\b([0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]Z[0-9A-Z])\b/i;
const NUMBER_PATTERN = /(?:₹|rs\.?|inr)?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)(?!\s*%)/gi;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

function numbersIn(line: string): number[] {
  const values: number[] = [];
  for (const match of line.matchAll(NUMBER_PATTERN)) {
    const parsed = parseNumeric(match[1]);
    if (parsed !== null) {
      values.push(parsed);
    }
  }
  return values;
}

function lastNumber(line: string): number | null {
  const values = numbersIn(line);
  return values.length > 0 ? values[values.length - 1] : null;
}

function toIsoDate(year: number, month: number, day: number): string | null {
  if (year < 100) {
    year += 2000;
  }
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date.toISOString().slice(0, 10);
}

function extractDate(lines: string[]): string | null {
  const ordered = [...lines].sort((a, b) => {
    const aHas = /date/i.test(a) ? 0 : 1;
    const bHas = /date/i.test(b) ? 0 : 1;
    return aHas - bHas;
  });
  for (const line of ordered) {
    const iso = /\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/.exec(line);
    if (iso) {
      const parsed = toIsoDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
      if (parsed) {
        return parsed;
      }
    }
    const dmy = /\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/.exec(line);
    if (dmy) {
      let day = Number(dmy[1]);
      let month = Number(dmy[2]);
      if (day > 12 && month <= 12) {
        // dd/mm/yyyy (Indian format)
      } else if (month > 12 && day <= 12) {
        const swap = day;
        day = month;
        month = swap;
      }
      const parsed = toIsoDate(Number(dmy[3]), month, day);
      if (parsed) {
        return parsed;
      }
    }
    const named = /\b(\d{1,2})[\s\-]([a-zA-Z]{3,9})[\s,\-]+(\d{2,4})\b/.exec(line);
    if (named) {
      const monthIndex = MONTHS.indexOf(named[2].slice(0, 3).toLowerCase());
      if (monthIndex >= 0) {
        const parsed = toIsoDate(Number(named[3]), monthIndex + 1, Number(named[1]));
        if (parsed) {
          return parsed;
        }
      }
    }
  }
  return null;
}

function extractInvoiceNumber(lines: string[]): string | null {
  for (const line of lines) {
    const match =
      /(?:invoice|inv|bill|cash\s*memo|receipt)\s*(?:no\.?|number|num|#)?\s*[:\-#]?\s*([A-Za-z0-9][A-Za-z0-9/\-]{1,30})/i.exec(
        line,
      );
    if (match) {
      const value = match[1].replace(/[.,;:]+$/, '');
      if (!/^(date|to|of|amount|total)$/i.test(value)) {
        return value;
      }
    }
  }
  return null;
}

function extractVendor(lines: string[]): string | null {
  for (const line of lines) {
    const labelled = /^(?:from|seller|vendor|supplier|billed\s+by|m\/s)\.?\s*[:\-]?\s*(.+)$/i.exec(
      line,
    );
    if (labelled) {
      const value = labelled[1].trim();
      if (value.length >= 2 && /[a-zA-Z]/.test(value)) {
        return value.slice(0, 120);
      }
    }
  }
  for (const line of lines) {
    if (line.length < 2 || line.length > 80) {
      continue;
    }
    if (
      /gstin|invoice|inv\s*no|bill\s*no|tax\s+invoice|cash\s*memo|receipt|original|recipient|phone|mobile|email|@|date|total|amount|₹|rs\.?|^\d+$/i.test(
        line,
      )
    ) {
      continue;
    }
    if (!/[a-zA-Z]{3,}/.test(line)) {
      continue;
    }
    const cleaned = line.replace(/[.,;:]+$/, '').trim();
    if (cleaned) {
      return cleaned.slice(0, 120);
    }
  }
  return null;
}

function extractAmount(lines: string[]): number | null {
  const isTaxLine = (line: string) =>
    /sub\s*total|subtotal|taxable|cgst|sgst|igst|gstin|tax\s*@|\btax\b/i.test(line);
  const totalLine = (line: string) =>
    /grand\s*total|total\s*amount|net\s*(?:payable|amount)|amount\s*payable|bill\s*total|total\s*bill/i.test(
      line,
    );
  for (const line of lines) {
    if (totalLine(line)) {
      const value = lastNumber(line);
      if (value !== null && value > 0) {
        return round2(value);
      }
    }
  }
  for (const line of lines) {
    if (isTaxLine(line)) {
      continue;
    }
    if (/^\s*total\b|\btotal\s*[:=]/i.test(line)) {
      const value = lastNumber(line);
      if (value !== null && value > 0) {
        return round2(value);
      }
    }
  }
  let max = 0;
  for (const line of lines) {
    if (
      /gstin|invoice\s*(?:no|number)|bill\s*no|phone|mobile|pin\s*code|cgst|sgst|igst|gst\s*@|tax\s*@/i.test(
        line,
      )
    ) {
      continue;
    }
    for (const value of numbersIn(line)) {
      if (value > max) {
        max = value;
      }
    }
  }
  return max > 0 ? round2(max) : null;
}

function extractGstAmount(lines: string[], amount: number | null): number {
  let igst = 0;
  let cgst = 0;
  let sgst = 0;
  let gst = 0;
  for (const line of lines) {
    if (/gstin/i.test(line)) {
      continue;
    }
    if (/\bigst\b/i.test(line)) {
      igst += lastNumber(line) ?? 0;
    } else if (/\bcgst\b/i.test(line)) {
      cgst += lastNumber(line) ?? 0;
    } else if (/\bsgst\b/i.test(line)) {
      sgst += lastNumber(line) ?? 0;
    } else if (/\bgst\b/i.test(line) && !/\bgst\s*(?:rate|no)\b/i.test(line)) {
      gst += lastNumber(line) ?? 0;
    }
  }
  let total = 0;
  if (igst > 0) {
    total = igst;
  } else if (cgst > 0 || sgst > 0) {
    total = cgst + sgst;
  } else if (gst > 0) {
    total = gst;
  }
  total = round2(total);
  if (amount !== null && total > amount) {
    return 0;
  }
  return total;
}

export function guessExpenseCategory(text: string, vendor = ''): string {
  const haystack = `${vendor} ${text}`.toLowerCase();
  if (
    /restaurant|cafe|hotel|food|swiggy|zomato|bakery|dhaba|meals|tiffin|kirana|grocery|supermarket/.test(
      haystack,
    )
  ) {
    return 'Food & Dining';
  }
  if (/petrol|diesel|fuel|indian\s*oil|hpcl|bpcl|iocl|shell|petro/.test(haystack)) {
    return 'Fuel & Transport';
  }
  if (/uber|ola|taxi|train|irctc|flight|airline|travel|toll|fastag/.test(haystack)) {
    return 'Travel';
  }
  if (
    /electricity|water\s*bill|broadband|internet|airtel|jio|bsnl|vi\s+postpaid|gas\s*bill|utility/.test(
      haystack,
    )
  ) {
    return 'Utilities';
  }
  if (/\brent\b|lease/.test(haystack)) {
    return 'Rent';
  }
  if (
    /stationery|office|paper|printer|amazon|flipkart|hardware|cement|steel|packaging/.test(haystack)
  ) {
    return 'Office & Supplies';
  }
  if (/consulting|legal|chartered|audit|gst\s+filing|professional/.test(haystack)) {
    return 'Professional Services';
  }
  return 'General';
}

export function parseBillText(text: string): ParsedBill {
  if (typeof text !== 'string' || !text.trim()) {
    throw new BusinessValidationError('Bill text is required');
  }
  const raw = text.slice(0, 50000);
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const gstinMatch = GSTIN_PATTERN.exec(raw);
  const gstin = gstinMatch ? gstinMatch[1].toUpperCase() : null;
  const date = extractDate(lines);
  const invoiceNumber = extractInvoiceNumber(lines);
  const vendorFound = extractVendor(lines);
  const vendor = vendorFound ?? 'Unknown vendor';
  const amount = extractAmount(lines);
  const gstAmount = extractGstAmount(lines, amount);
  const category = guessExpenseCategory(raw, vendor);
  const fieldsFound: string[] = [];
  let confidence = 0;
  if (vendorFound) {
    fieldsFound.push('vendor');
    confidence += 0.25;
  }
  if (date) {
    fieldsFound.push('date');
    confidence += 0.2;
  }
  if (amount !== null) {
    fieldsFound.push('amount');
    confidence += 0.3;
  }
  if (gstin) {
    fieldsFound.push('gstin');
    confidence += 0.15;
  }
  if (invoiceNumber) {
    fieldsFound.push('invoiceNumber');
    confidence += 0.1;
  }
  return {
    vendor,
    date,
    amount,
    gstAmount,
    gstin,
    invoiceNumber,
    category,
    confidence: round2(confidence),
    fieldsFound,
  };
}

function normalizeDate(value: unknown): string {
  if (value === undefined || value === null || value === '') {
    return new Date().toISOString().slice(0, 10);
  }
  if (typeof value !== 'string') {
    throw new BusinessValidationError('date must be a valid date');
  }
  const raw = value.trim();
  const parsed = new Date(/^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T00:00:00.000Z` : raw);
  if (Number.isNaN(parsed.getTime())) {
    throw new BusinessValidationError('date must be a valid date');
  }
  return parsed.toISOString().slice(0, 10);
}

export function buildExpense(input: ExpenseInput, options: { now?: Date } = {}): ExpenseData {
  const now = options.now ?? new Date();
  const vendor = String(input?.vendor ?? '').trim();
  if (!vendor) {
    throw new BusinessValidationError('vendor is required');
  }
  if (vendor.length > 150) {
    throw new BusinessValidationError('vendor is too long');
  }
  const amountRaw = parseNumeric(input.amount);
  if (amountRaw === null || amountRaw <= 0) {
    throw new BusinessValidationError('amount must be greater than 0');
  }
  const gstRaw = input.gstAmount === undefined ? 0 : parseNumeric(input.gstAmount);
  if (gstRaw === null || gstRaw < 0) {
    throw new BusinessValidationError('gstAmount must be 0 or more');
  }
  const amount = round2(amountRaw);
  const gstAmount = round2(gstRaw);
  if (gstAmount > amount) {
    throw new BusinessValidationError('gstAmount cannot exceed amount');
  }
  const gstin = String(input.gstin ?? '')
    .trim()
    .toUpperCase()
    .slice(0, 20);
  let cgst = 0;
  let sgst = 0;
  let igst = 0;
  const hasSplit = input.cgst !== undefined || input.sgst !== undefined || input.igst !== undefined;
  if (hasSplit) {
    const cRaw = input.cgst === undefined ? 0 : parseNumeric(input.cgst);
    const sRaw = input.sgst === undefined ? 0 : parseNumeric(input.sgst);
    const iRaw = input.igst === undefined ? 0 : parseNumeric(input.igst);
    if (cRaw === null || sRaw === null || iRaw === null || cRaw < 0 || sRaw < 0 || iRaw < 0) {
      throw new BusinessValidationError('cgst, sgst and igst must be 0 or more');
    }
    cgst = round2(cRaw);
    sgst = round2(sRaw);
    igst = round2(iRaw);
    if (Math.abs(round2(cgst + sgst + igst) - gstAmount) > 0.01) {
      throw new BusinessValidationError('cgst + sgst + igst must equal gstAmount');
    }
  } else if (gstAmount > 0) {
    const supplierCode = gstinStateCode(gstin);
    const buyerStateCode = gstinStateCode(input.buyerState) ?? null;
    const interState =
      input.interState ??
      Boolean(supplierCode && buyerStateCode && supplierCode !== buyerStateCode);
    if (interState) {
      igst = gstAmount;
    } else {
      cgst = round2(gstAmount / 2);
      sgst = round2(gstAmount - cgst);
    }
  }
  const taxable = round2(amount - gstAmount);
  const derivedRate =
    gstAmount > 0 && taxable > 0 ? round2((gstAmount * 100) / taxable) : 0;
  const gstRateRaw = input.gstRate === undefined ? derivedRate : parseNumeric(input.gstRate);
  if (gstRateRaw === null || gstRateRaw < 0 || gstRateRaw > 100) {
    throw new BusinessValidationError('gstRate must be between 0 and 100');
  }
  const paymentMode = (input.paymentMode ?? 'other') as PaymentMethod;
  if (!PAYMENT_METHODS.includes(paymentMode)) {
    throw new BusinessValidationError(
      'paymentMode must be cash, upi, card, bank_transfer, cheque or other',
    );
  }
  const source: ExpenseSource = input.source === 'bill_ocr' ? 'bill_ocr' : 'manual';
  const date =
    input.date === undefined || input.date === ''
      ? now.toISOString().slice(0, 10)
      : normalizeDate(input.date);
  const confidenceRaw = parseNumeric(input.confidence);
  const confidence =
    confidenceRaw === null
      ? source === 'bill_ocr'
        ? 0
        : 1
      : Math.min(1, Math.max(0, round2(confidenceRaw)));
  return {
    date,
    vendor,
    category:
      String(input.category ?? '')
        .trim()
        .slice(0, 60) || 'General',
    amount,
    gstAmount,
    cgst,
    sgst,
    igst,
    gstRate: round2(gstRateRaw),
    paymentMode,
    note: String(input.note ?? '')
      .trim()
      .slice(0, 500),
    source,
    invoiceNumber: String(input.invoiceNumber ?? '')
      .trim()
      .slice(0, 40),
    gstin,
    confidence,
  };
}

export function createOcrAdapter(
  options: {
    url?: string;
    apiKey?: string;
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
    env?: NodeJS.ProcessEnv;
    nodeEnv?: string;
  } = {},
): OcrAdapter {
  const url = String(options.url ?? '').trim();
  const apiKey = String(options.apiKey ?? '').trim();
  const configured = Boolean(url);
  const nodeEnv = options.nodeEnv ?? options.env?.NODE_ENV ?? process.env.NODE_ENV ?? 'development';
  const production = nodeEnv === 'production';
  // Fail closed in production: never fall back to mock extraction text.
  const mode: 'live' | 'mock' | 'unconfigured' = configured
    ? 'live'
    : production
      ? 'unconfigured'
      : 'mock';
  return {
    configured,
    mode,
    async extractText(input: OcrExtractInput): Promise<OcrExtractResult> {
      if (!configured) {
        return { text: '', configured: false, mode };
      }
      if (!input?.imageBase64) {
        return { text: '', configured: true, mode: 'live' };
      }
      const doFetch = options.fetchImpl ?? globalThis.fetch;
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (apiKey) {
        headers.Authorization = `Bearer ${apiKey}`;
      }
      const timeoutMs = options.timeoutMs ?? 15000;
      const response = await doFetch(url, {
        method: 'POST',
        headers,
        signal: AbortSignal.timeout(timeoutMs),
        body: JSON.stringify({
          imageBase64: input.imageBase64,
          fileName: input.fileName ?? 'bill',
        }),
      });
      if (!response.ok) {
        throw new Error(`OCR provider failed (${response.status})`);
      }
      let payload: Record<string, unknown> = {};
      try {
        payload = (await response.json()) as Record<string, unknown>;
      } catch {
        throw new Error('OCR provider returned invalid JSON');
      }
      const nested = (key: string): unknown => {
        const value = payload[key];
        return value && typeof value === 'object'
          ? (value as Record<string, unknown>).text
          : undefined;
      };
      const text = [payload.text, nested('result'), nested('data')].find(
        (candidate): candidate is string =>
          typeof candidate === 'string' && candidate.trim() !== '',
      );
      return { text: text ? text.trim() : '', configured: true, mode: 'live' };
    },
  };
}

export function summarizeCashflow(
  input: { invoices: InvoiceData[]; expenses: ExpenseData[] },
  options: { now?: Date; months?: number } = {},
): CashflowSummary {
  const now = options.now ?? new Date();
  const monthsRaw = options.months ?? 6;
  const months = Math.min(24, Math.max(1, Math.floor(Number.isFinite(monthsRaw) ? monthsRaw : 6)));
  const trendMap = new Map<
    string,
    { month: string; income: number; expenses: number; net: number }
  >();
  for (let i = months - 1; i >= 0; i -= 1) {
    const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const key = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
    trendMap.set(key, { month: key, income: 0, expenses: 0, net: 0 });
  }
  const addIncome = (date: string | undefined, amount: number) => {
    const key = String(date ?? '').slice(0, 7);
    const bucket = trendMap.get(key);
    if (bucket) {
      bucket.income = round2(bucket.income + amount);
      bucket.net = round2(bucket.income - bucket.expenses);
    }
  };
  const addExpense = (date: string | undefined, amount: number) => {
    const key = String(date ?? '').slice(0, 7);
    const bucket = trendMap.get(key);
    if (bucket) {
      bucket.expenses = round2(bucket.expenses + amount);
      bucket.net = round2(bucket.income - bucket.expenses);
    }
  };

  const salesInvoices = (input.invoices ?? []).filter(
    (invoice) => (invoice.docType ?? 'invoice') === 'invoice',
  );
  let income = 0;
  let gstOutput = 0;
  for (const invoice of salesInvoices) {
    gstOutput = round2(gstOutput + (invoice.totalGst ?? 0));
    const grandTotal = round2(invoice.grandTotal ?? 0);
    const payments = Array.isArray(invoice.payments) ? invoice.payments : [];
    if (payments.length > 0) {
      for (const payment of payments) {
        const amount = round2(Number(payment.amount) || 0);
        if (amount <= 0) {
          continue;
        }
        income = round2(income + amount);
        addIncome(payment.date || invoice.date, amount);
      }
      continue;
    }
    const amountPaid = round2(invoice.amountPaid ?? 0);
    const paid = amountPaid > 0 ? amountPaid : invoice.status === 'paid' ? grandTotal : 0;
    if (paid > 0) {
      income = round2(income + paid);
      addIncome(invoice.date, paid);
    }
  }

  const expenses = input.expenses ?? [];
  let expenseTotal = 0;
  let gstInput = 0;
  const categoryMap = new Map<string, { category: string; amount: number; count: number }>();
  for (const expense of expenses) {
    const amount = round2(Number(expense.amount) || 0);
    expenseTotal = round2(expenseTotal + amount);
    gstInput = round2(gstInput + (Number(expense.gstAmount) || 0));
    addExpense(expense.date, amount);
    const category = String(expense.category ?? '').trim() || 'General';
    const entry = categoryMap.get(category) ?? { category, amount: 0, count: 0 };
    entry.amount = round2(entry.amount + amount);
    entry.count += 1;
    categoryMap.set(category, entry);
  }

  return {
    generatedAt: now.toISOString(),
    income,
    expenses: expenseTotal,
    net: round2(income - expenseTotal),
    monthlyTrend: Array.from(trendMap.values()),
    categoryBreakdown: Array.from(categoryMap.values()).sort((a, b) => b.amount - a.amount),
    gst: {
      output: gstOutput,
      input: gstInput,
      netPayable: round2(gstOutput - gstInput),
    },
    invoiceCount: salesInvoices.length,
    expenseCount: expenses.length,
  };
}
