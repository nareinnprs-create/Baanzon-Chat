import { BusinessValidationError } from './types';
import { formatInr } from './language';

export type DocType = 'invoice' | 'quotation' | 'po' | 'credit_note' | 'debit_note';
export type InvoiceStatus = 'draft' | 'sent' | 'paid' | 'partial' | 'overdue';
export type PaymentMethod = 'cash' | 'upi' | 'card' | 'bank_transfer' | 'cheque' | 'other';

export const DOC_TYPES: DocType[] = ['invoice', 'quotation', 'po', 'credit_note', 'debit_note'];
export const INVOICE_STATUSES: InvoiceStatus[] = ['draft', 'sent', 'paid', 'partial', 'overdue'];
export const PAYMENT_METHODS: PaymentMethod[] = [
  'cash',
  'upi',
  'card',
  'bank_transfer',
  'cheque',
  'other',
];

export interface LineItemInput {
  description: string;
  hsn?: string;
  qty: number | string;
  rate: number | string;
  gstRate?: number | string;
}

export interface ComputedLineItem {
  description: string;
  hsn: string;
  qty: number;
  rate: number;
  gstRate: number;
  taxable: number;
  gst: number;
  cgst: number;
  sgst: number;
  igst: number;
  total: number;
}

export interface GstTotals {
  interState: boolean;
  lineItems: ComputedLineItem[];
  subtotal: number;
  cgst: number;
  sgst: number;
  igst: number;
  totalGst: number;
  grandTotal: number;
}

export interface PaymentRecord {
  id: string;
  amount: number;
  method: PaymentMethod;
  reference: string;
  date: string;
  recordedAt: string;
}

export interface InvoiceData {
  docType: DocType;
  invoiceNumber: string;
  date: string;
  dueDate: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  customerGstin: string;
  customerState: string;
  sellerName: string;
  sellerState: string;
  sellerGstin: string;
  interState: boolean;
  lineItems: ComputedLineItem[];
  subtotal: number;
  cgst: number;
  sgst: number;
  igst: number;
  totalGst: number;
  grandTotal: number;
  status: InvoiceStatus;
  notes: string;
  amountPaid: number;
  balanceDue: number;
  payments: PaymentRecord[];
  originalInvoiceNumber?: string;
  originalInvoiceDate?: string;
  reason?: string;
}

export interface UpiDetails {
  configured: boolean;
  mode: 'live' | 'mock';
  vpa: string;
  upiUri: string;
  qrPayload: string;
}

export interface WhatsAppShare {
  text: string;
  url: string;
}

export interface DecoratedInvoice extends InvoiceData {
  status: InvoiceStatus;
  upi: UpiDetails;
  whatsappShare: WhatsAppShare;
}

export interface BuildInvoiceInput {
  docType?: DocType;
  invoiceNumber?: string;
  date?: string;
  customerId?: string;
  customerName?: string;
  customerPhone?: string;
  customerGstin?: string;
  customerState?: string;
  sellerName?: string;
  sellerState?: string;
  sellerGstin?: string;
  lineItems: LineItemInput[];
  dueDate?: string;
  notes?: string;
  status?: InvoiceStatus;
  interState?: boolean;
  originalInvoiceNumber?: string;
  originalInvoiceDate?: string;
  reason?: string;
}

export interface BuildInvoiceOptions {
  existingNumbers?: string[];
  now?: Date;
}

export interface PaymentInput {
  amount: number | string;
  method?: string;
  reference?: string;
  date?: string;
}

export interface ApplyPaymentOptions {
  now?: Date;
  id?: string;
}

export interface GstRateSummary {
  rate: number;
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  totalGst: number;
  total: number;
}

export interface BusinessReport {
  generatedAt: string;
  sales: { total: number; taxable: number; gst: number; count: number };
  paid: { total: number; count: number };
  outstanding: { total: number; count: number; overdue: number; overdueCount: number };
  gstByRate: GstRateSummary[];
  statusBreakdown: Record<string, number>;
}

const GSTIN_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]Z[0-9A-Z]$/;
const GSTIN_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const DAY_MS = 24 * 60 * 60 * 1000;
const INDIA_OFFSET_MS = 330 * 60 * 1000; // IST (UTC+05:30), no DST

/** GST state/UT codes accepted as the first two digits of a GSTIN. */
export const GSTIN_STATE_CODES: Record<string, string> = {
  '01': 'Jammu & Kashmir',
  '02': 'Himachal Pradesh',
  '03': 'Punjab',
  '04': 'Chandigarh',
  '05': 'Uttarakhand',
  '06': 'Haryana',
  '07': 'Delhi',
  '08': 'Rajasthan',
  '09': 'Uttar Pradesh',
  '10': 'Bihar',
  '11': 'Sikkim',
  '12': 'Arunachal Pradesh',
  '13': 'Nagaland',
  '14': 'Manipur',
  '15': 'Mizoram',
  '16': 'Tripura',
  '17': 'Meghalaya',
  '18': 'Assam',
  '19': 'West Bengal',
  '20': 'Jharkhand',
  '21': 'Odisha',
  '22': 'Chhattisgarh',
  '23': 'Madhya Pradesh',
  '24': 'Gujarat',
  '25': 'Daman & Diu',
  '26': 'Dadra & Nagar Haveli',
  '27': 'Maharashtra',
  '28': 'Andhra Pradesh (old)',
  '29': 'Karnataka',
  '30': 'Goa',
  '31': 'Lakshadweep',
  '32': 'Kerala',
  '33': 'Tamil Nadu',
  '34': 'Puducherry',
  '35': 'Andaman & Nicobar Islands',
  '36': 'Telangana',
  '37': 'Andhra Pradesh',
  '38': 'Ladakh',
  '96': 'Foreign Country',
  '97': 'Other Territory',
};

const STATE_ALIASES: Record<string, string> = {
  jk: 'jammukashmir',
  hp: 'himachalpradesh',
  pb: 'punjab',
  hr: 'haryana',
  dl: 'delhi',
  rj: 'rajasthan',
  up: 'uttarpradesh',
  br: 'bihar',
  sk: 'sikkim',
  wb: 'westbengal',
  jh: 'jharkhand',
  od: 'odisha',
  orissa: 'odisha',
  ct: 'chhattisgarh',
  mp: 'madhyapradesh',
  gj: 'gujarat',
  mh: 'maharashtra',
  ka: 'karnataka',
  ga: 'goa',
  kl: 'kerala',
  tn: 'tamilnadu',
  py: 'puducherry',
  tg: 'telangana',
  ts: 'telangana',
  ap: 'andhrapradesh',
  la: 'ladakh',
  uk: 'uttarakhand',
  ua: 'uttarakhand',
  ch: 'chandigarh',
  dd: 'damananddiu',
  dn: 'dadraandnagarhaveli',
  an: 'andamanandnicobarislands',
  ld: 'lakshadweep',
};

export function gstinStateCode(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const code = value.trim().slice(0, 2);
  return GSTIN_STATE_CODES[code] ? code : null;
}

export function gstinStateName(value: unknown): string | null {
  const code = gstinStateCode(value);
  return code ? GSTIN_STATE_CODES[code] : null;
}

/** GSTIN mod-36 check digit over the first 14 characters. */
export function computeGstinChecksum(first14: string): string {
  const normalized = String(first14 ?? '')
    .trim()
    .toUpperCase();
  if (normalized.length !== 14) return '';
  let sum = 0;
  for (let i = 0; i < 14; i += 1) {
    const value = GSTIN_CHARS.indexOf(normalized[i]);
    if (value < 0) return '';
    const factor = i % 2 === 0 ? 1 : 2;
    const product = value * factor;
    sum += Math.floor(product / 36) + (product % 36);
  }
  return GSTIN_CHARS[(36 - (sum % 36)) % 36];
}

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function parseNumeric(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'string') {
    const cleaned = value.replace(/[₹,\s]/g, '').replace(/^rs\.?/i, '');
    if (!cleaned) {
      return null;
    }
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export function isValidGstin(value: unknown): boolean {
  if (typeof value !== 'string') {
    return false;
  }
  const gstin = value.trim().toUpperCase();
  if (!GSTIN_PATTERN.test(gstin)) {
    return false;
  }
  if (!GSTIN_STATE_CODES[gstin.slice(0, 2)]) {
    return false;
  }
  return computeGstinChecksum(gstin.slice(0, 14)) === gstin[14];
}

function requireText(value: unknown, label: string, max = 120): string {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text) {
    throw new BusinessValidationError(`${label} is required`);
  }
  if (text.length > max) {
    throw new BusinessValidationError(`${label} is too long`);
  }
  return text;
}

function optionalText(value: unknown, max = 200): string {
  if (value === undefined || value === null) {
    return '';
  }
  return String(value).trim().slice(0, max);
}

function normalizeDate(value: unknown, label: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new BusinessValidationError(`${label} must be a valid date`);
  }
  const raw = value.trim();
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(raw);
  const parsed = new Date(dateOnly ? `${raw}T00:00:00.000Z` : raw);
  if (Number.isNaN(parsed.getTime())) {
    throw new BusinessValidationError(`${label} must be a valid date`);
  }
  return parsed.toISOString().slice(0, 10);
}

/** Calendar date in IST, used for invoice/due dates and numbering periods. */
export function indiaDateIso(now: Date): string {
  return new Date(now.getTime() + INDIA_OFFSET_MS).toISOString().slice(0, 10);
}

function todayIso(now: Date): string {
  return indiaDateIso(now);
}

function addDaysIso(now: Date, days: number): string {
  return new Date(now.getTime() + INDIA_OFFSET_MS + days * DAY_MS).toISOString().slice(0, 10);
}

function normalizeState(state?: string): string {
  const key = String(state ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  return STATE_ALIASES[key] ?? key;
}

export function isInterState(sellerState?: string, buyerState?: string): boolean {
  const seller = normalizeState(sellerState);
  const buyer = normalizeState(buyerState);
  return Boolean(seller && buyer && seller !== buyer);
}

function normalizeGstin(value: unknown, label: string): string {
  const gstin = optionalText(value, 20).toUpperCase();
  if (gstin && !isValidGstin(gstin)) {
    throw new BusinessValidationError(`${label} is not a valid GSTIN (state code/checksum)`);
  }
  return gstin;
}

export function calculateGst(input: {
  lineItems: LineItemInput[];
  sellerState?: string;
  buyerState?: string;
  interState?: boolean;
}): GstTotals {
  const items = Array.isArray(input.lineItems) ? input.lineItems : [];
  if (items.length === 0) {
    throw new BusinessValidationError('At least one line item is required');
  }
  if (items.length > 100) {
    throw new BusinessValidationError('Too many line items');
  }
  const interState = input.interState ?? isInterState(input.sellerState, input.buyerState);
  const lineItems: ComputedLineItem[] = items.map((item, index) => {
    const description = requireText(item?.description, `Line item ${index + 1} description`, 200);
    const qty = parseNumeric(item?.qty);
    if (qty === null || qty <= 0) {
      throw new BusinessValidationError(`Line item ${index + 1} quantity must be greater than 0`);
    }
    const rate = parseNumeric(item?.rate);
    if (rate === null || rate < 0) {
      throw new BusinessValidationError(`Line item ${index + 1} rate must be 0 or more`);
    }
    const rawGstRate = item?.gstRate === undefined ? 0 : parseNumeric(item.gstRate);
    if (rawGstRate === null || rawGstRate < 0 || rawGstRate > 100) {
      throw new BusinessValidationError(`Line item ${index + 1} gstRate must be between 0 and 100`);
    }
    const gstRate = round2(rawGstRate);
    const taxable = round2(qty * rate);
    const gst = round2((taxable * gstRate) / 100);
    const cgst = interState ? 0 : round2(gst / 2);
    const sgst = interState ? 0 : round2(gst - cgst);
    const igst = interState ? gst : 0;
    return {
      description,
      hsn: optionalText(item?.hsn, 20),
      qty: round2(qty),
      rate: round2(rate),
      gstRate,
      taxable,
      gst,
      cgst,
      sgst,
      igst,
      total: round2(taxable + gst),
    };
  });
  const subtotal = round2(lineItems.reduce((sum, item) => sum + item.taxable, 0));
  const cgst = round2(lineItems.reduce((sum, item) => sum + item.cgst, 0));
  const sgst = round2(lineItems.reduce((sum, item) => sum + item.sgst, 0));
  const igst = round2(lineItems.reduce((sum, item) => sum + item.igst, 0));
  const totalGst = round2(cgst + sgst + igst);
  return {
    interState,
    lineItems,
    subtotal,
    cgst,
    sgst,
    igst,
    totalGst,
    grandTotal: round2(subtotal + totalGst),
  };
}

const DOC_PREFIX: Record<DocType, string> = {
  invoice: 'INV',
  quotation: 'QUO',
  po: 'PO',
  credit_note: 'CN',
  debit_note: 'DN',
};

export function generateInvoiceNumber(
  docType: DocType,
  existingNumbers: string[] = [],
  now: Date = new Date(),
): string {
  const prefix = DOC_PREFIX[docType] ?? DOC_PREFIX.invoice;
  // Indian financial documents use the IST calendar month, not UTC.
  const ist = new Date(now.getTime() + INDIA_OFFSET_MS);
  const period = `${ist.getUTCFullYear()}${String(ist.getUTCMonth() + 1).padStart(2, '0')}`;
  const pattern = new RegExp(`^${prefix}-${period}-(\\d+)$`, 'i');
  let max = 0;
  for (const candidate of existingNumbers) {
    const match = pattern.exec(String(candidate ?? '').trim());
    if (match) {
      max = Math.max(max, Number(match[1]));
    }
  }
  return `${prefix}-${period}-${String(max + 1).padStart(4, '0')}`;
}

export function buildInvoice(
  input: BuildInvoiceInput,
  options: BuildInvoiceOptions = {},
): InvoiceData {
  const now = options.now ?? new Date();
  const docType = (input.docType ?? 'invoice') as DocType;
  if (!DOC_TYPES.includes(docType)) {
    throw new BusinessValidationError('docType must be invoice, quotation or po');
  }
  const status = (input.status ?? 'draft') as InvoiceStatus;
  if (!INVOICE_STATUSES.includes(status)) {
    throw new BusinessValidationError('Invalid invoice status');
  }
  const isNote = docType === 'credit_note' || docType === 'debit_note';
  const originalInvoiceNumber = optionalText(input.originalInvoiceNumber, 40);
  if (isNote && !originalInvoiceNumber) {
    throw new BusinessValidationError('originalInvoiceNumber is required for credit/debit notes');
  }
  const originalInvoiceDate = input.originalInvoiceDate
    ? normalizeDate(input.originalInvoiceDate, 'originalInvoiceDate')
    : '';
  const customerName = requireText(input.customerName, 'customerName', 120);
  const gst = calculateGst({
    lineItems: input.lineItems,
    sellerState: input.sellerState,
    buyerState: input.customerState,
    interState: input.interState,
  });
  const date = input.date ? normalizeDate(input.date, 'date') : todayIso(now);
  const dueDate = input.dueDate ? normalizeDate(input.dueDate, 'dueDate') : addDaysIso(now, 15);
  let invoiceNumber = optionalText(input.invoiceNumber, 40);
  if (!invoiceNumber) {
    invoiceNumber = generateInvoiceNumber(docType, options.existingNumbers ?? [], now);
  }
  const isPaid = status === 'paid';
  return {
    docType,
    invoiceNumber,
    date,
    dueDate,
    customerId: optionalText(input.customerId, 80),
    customerName,
    customerPhone: optionalText(input.customerPhone, 20),
    customerGstin: normalizeGstin(input.customerGstin, 'customerGstin'),
    customerState: optionalText(input.customerState, 60),
    sellerName: optionalText(input.sellerName, 120),
    sellerState: optionalText(input.sellerState, 60),
    sellerGstin: normalizeGstin(input.sellerGstin, 'sellerGstin'),
    interState: gst.interState,
    lineItems: gst.lineItems,
    subtotal: gst.subtotal,
    cgst: gst.cgst,
    sgst: gst.sgst,
    igst: gst.igst,
    totalGst: gst.totalGst,
    grandTotal: gst.grandTotal,
    status,
    notes: optionalText(input.notes, 1000),
    amountPaid: isPaid ? gst.grandTotal : 0,
    balanceDue: isPaid ? 0 : gst.grandTotal,
    payments: [],
    ...(originalInvoiceNumber ? { originalInvoiceNumber } : {}),
    ...(originalInvoiceDate ? { originalInvoiceDate } : {}),
    ...(optionalText(input.reason, 300) ? { reason: optionalText(input.reason, 300) } : {}),
  };
}

export function computeInvoiceStatus(
  invoice: Pick<InvoiceData, 'status' | 'dueDate' | 'grandTotal' | 'amountPaid' | 'balanceDue'>,
  now: Date = new Date(),
): InvoiceStatus {
  const balance = round2(
    invoice.balanceDue ?? (invoice.grandTotal ?? 0) - (invoice.amountPaid ?? 0),
  );
  if (invoice.status === 'draft') {
    return 'draft';
  }
  if (invoice.status === 'paid' || balance <= 0.005) {
    return 'paid';
  }
  const today = todayIso(now);
  if (invoice.dueDate && invoice.dueDate < today) {
    return 'overdue';
  }
  if ((invoice.amountPaid ?? 0) > 0) {
    return 'partial';
  }
  return invoice.status ?? 'sent';
}

export function buildUpiUri(input: {
  vpa?: string;
  payeeName?: string;
  amount: number;
  note?: string;
}): UpiDetails {
  const amount = parseNumeric(input.amount);
  if (amount === null || amount < 0) {
    throw new BusinessValidationError('UPI amount must be 0 or more');
  }
  const trimmedVpa = optionalText(input.vpa, 120);
  const configured = Boolean(trimmedVpa);
  const vpa = configured ? trimmedVpa : 'demo@upi';
  const params = new URLSearchParams();
  params.set('pa', vpa);
  params.set('pn', optionalText(input.payeeName, 80) || 'Business');
  if (amount > 0) {
    params.set('am', amount.toFixed(2));
  }
  params.set('cu', 'INR');
  if (input.note) {
    params.set('tn', optionalText(input.note, 50));
  }
  const upiUri = `upi://pay?${params.toString()}`;
  return {
    configured,
    mode: configured ? 'live' : 'mock',
    vpa,
    upiUri,
    qrPayload: upiUri,
  };
}

export function buildWhatsAppShare(
  invoice: InvoiceData,
  options: { upiUri?: string } = {},
): WhatsAppShare {
  const label =
    invoice.docType === 'quotation'
      ? 'Quotation'
      : invoice.docType === 'po'
        ? 'Purchase Order'
        : 'Invoice';
  const lines: string[] = [];
  if (invoice.sellerName) {
    lines.push(`*${invoice.sellerName}*`);
  }
  lines.push(`${label} ${invoice.invoiceNumber}`);
  lines.push(`Customer: ${invoice.customerName}`);
  for (const item of invoice.lineItems ?? []) {
    lines.push(`- ${item.description} x ${item.qty} = ₹${formatInr(item.total)}`);
  }
  lines.push(`Total: ₹${formatInr(invoice.grandTotal)}`);
  if (invoice.balanceDue > 0) {
    lines.push(`Balance due: ₹${formatInr(invoice.balanceDue)}`);
  }
  if (invoice.dueDate) {
    lines.push(`Due date: ${invoice.dueDate}`);
  }
  if (options.upiUri) {
    lines.push(`Pay via UPI: ${options.upiUri}`);
  }
  if (invoice.notes) {
    lines.push(`Notes: ${invoice.notes}`);
  }
  const text = lines.join('\n');
  const digits = String(invoice.customerPhone ?? '').replace(/\D/g, '');
  const phone = digits.length >= 10 ? `91${digits.slice(-10)}` : '';
  const url = `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
  return { text, url };
}

export function decorateInvoice(
  invoice: InvoiceData,
  options: { upiVpa?: string; now?: Date } = {},
): DecoratedInvoice {
  const now = options.now ?? new Date();
  const status = computeInvoiceStatus(invoice, now);
  const amount = invoice.balanceDue > 0 ? invoice.balanceDue : invoice.grandTotal;
  const upi = buildUpiUri({
    vpa: options.upiVpa,
    payeeName: invoice.sellerName || invoice.customerName,
    amount: amount > 0 ? amount : 0,
    note: invoice.invoiceNumber,
  });
  const whatsappShare = buildWhatsAppShare(invoice, { upiUri: upi.upiUri });
  return { ...invoice, status, upi, whatsappShare };
}

export function applyPayment(
  invoice: InvoiceData,
  input: PaymentInput,
  options: ApplyPaymentOptions = {},
): {
  invoice: InvoiceData;
  payment: PaymentRecord;
  outstanding: number;
  reconciliation: {
    invoiceNumber: string;
    grandTotal: number;
    amountPaid: number;
    outstanding: number;
    status: 'settled' | 'partial';
  };
} {
  const now = options.now ?? new Date();
  const amountRaw = parseNumeric(input?.amount);
  if (amountRaw === null || amountRaw <= 0) {
    throw new BusinessValidationError('Payment amount must be greater than 0');
  }
  const amount = round2(amountRaw);
  const method = (input.method ?? 'upi') as PaymentMethod;
  if (!PAYMENT_METHODS.includes(method)) {
    throw new BusinessValidationError(
      'method must be cash, upi, card, bank_transfer, cheque or other',
    );
  }
  const currentPaid = round2(invoice.amountPaid ?? 0);
  const outstandingBefore = round2((invoice.grandTotal ?? 0) - currentPaid);
  if (outstandingBefore <= 0.005) {
    throw new BusinessValidationError('Invoice is already paid');
  }
  if (amount > outstandingBefore + 0.005) {
    throw new BusinessValidationError(
      `Payment amount exceeds outstanding balance of ${outstandingBefore.toFixed(2)}`,
    );
  }
  const date = input.date ? normalizeDate(input.date, 'date') : todayIso(now);
  const payment: PaymentRecord = {
    id: options.id ?? `pay-${now.getTime()}`,
    amount,
    method,
    reference: optionalText(input.reference, 80),
    date,
    recordedAt: now.toISOString(),
  };
  const amountPaid = round2(currentPaid + amount);
  const balanceDue = Math.max(0, round2((invoice.grandTotal ?? 0) - amountPaid));
  const status: InvoiceStatus = balanceDue <= 0.005 ? 'paid' : 'partial';
  const updated: InvoiceData = {
    ...invoice,
    amountPaid,
    balanceDue: balanceDue <= 0.005 ? 0 : balanceDue,
    status,
    payments: [...(invoice.payments ?? []), payment],
  };
  return {
    invoice: updated,
    payment,
    outstanding: updated.balanceDue,
    reconciliation: {
      invoiceNumber: invoice.invoiceNumber,
      grandTotal: invoice.grandTotal,
      amountPaid,
      outstanding: updated.balanceDue,
      status: updated.balanceDue === 0 ? 'settled' : 'partial',
    },
  };
}

export function buildBusinessReport(
  invoices: InvoiceData[],
  options: { now?: Date } = {},
): BusinessReport {
  const now = options.now ?? new Date();
  const salesInvoices = invoices.filter((invoice) => (invoice.docType ?? 'invoice') === 'invoice');
  const gstMap = new Map<number, GstRateSummary>();
  const statusBreakdown: Record<string, number> = {};
  let salesTotal = 0;
  let salesTaxable = 0;
  let salesGst = 0;
  let paidTotal = 0;
  let paidCount = 0;
  let outstandingTotal = 0;
  let outstandingCount = 0;
  let overdueTotal = 0;
  let overdueCount = 0;

  for (const invoice of salesInvoices) {
    const grandTotal = round2(invoice.grandTotal ?? 0);
    const amountPaid = round2(invoice.amountPaid ?? 0);
    const balance = round2(invoice.balanceDue ?? Math.max(0, grandTotal - amountPaid));
    const status = computeInvoiceStatus(invoice, now);
    statusBreakdown[status] = (statusBreakdown[status] ?? 0) + 1;
    salesTotal = round2(salesTotal + grandTotal);
    salesTaxable = round2(salesTaxable + (invoice.subtotal ?? 0));
    salesGst = round2(salesGst + (invoice.totalGst ?? 0));
    if (amountPaid > 0) {
      paidTotal = round2(paidTotal + amountPaid);
      paidCount += 1;
    }
    if (balance > 0.005) {
      outstandingTotal = round2(outstandingTotal + balance);
      outstandingCount += 1;
      if (status === 'overdue') {
        overdueTotal = round2(overdueTotal + balance);
        overdueCount += 1;
      }
    }
    for (const item of invoice.lineItems ?? []) {
      const rate = round2(item.gstRate ?? 0);
      const entry =
        gstMap.get(rate) ??
        ({
          rate,
          taxable: 0,
          cgst: 0,
          sgst: 0,
          igst: 0,
          totalGst: 0,
          total: 0,
        } as GstRateSummary);
      entry.taxable = round2(entry.taxable + (item.taxable ?? 0));
      entry.cgst = round2(entry.cgst + (item.cgst ?? 0));
      entry.sgst = round2(entry.sgst + (item.sgst ?? 0));
      entry.igst = round2(entry.igst + (item.igst ?? 0));
      entry.totalGst = round2(entry.totalGst + (item.gst ?? 0));
      entry.total = round2(entry.total + (item.total ?? 0));
      gstMap.set(rate, entry);
    }
  }

  return {
    generatedAt: now.toISOString(),
    sales: {
      total: salesTotal,
      taxable: salesTaxable,
      gst: salesGst,
      count: salesInvoices.length,
    },
    paid: { total: paidTotal, count: paidCount },
    outstanding: {
      total: outstandingTotal,
      count: outstandingCount,
      overdue: overdueTotal,
      overdueCount,
    },
    gstByRate: Array.from(gstMap.values()).sort((a, b) => a.rate - b.rate),
    statusBreakdown,
  };
}

function csvCell(value: unknown): string {
  const text = value === undefined || value === null ? '' : String(value);
  return `"${text.replace(/"/g, '""')}"`;
}

export function exportInvoiceCsv(invoice: InvoiceData): string {
  const headers = [
    'Invoice Number',
    'Doc Type',
    'Date',
    'Due Date',
    'Customer',
    'Customer GSTIN',
    'Status',
    'Description',
    'HSN',
    'Qty',
    'Rate',
    'GST Rate',
    'Taxable',
    'CGST',
    'SGST',
    'IGST',
    'Line Total',
    'Invoice Subtotal',
    'Invoice GST',
    'Invoice Total',
    'Amount Paid',
    'Balance Due',
  ];
  const lines: string[] = [headers.map(csvCell).join(',')];
  const items =
    invoice.lineItems && invoice.lineItems.length > 0
      ? invoice.lineItems
      : [
          {
            description: '',
            hsn: '',
            qty: 0,
            rate: 0,
            gstRate: 0,
            taxable: 0,
            cgst: 0,
            sgst: 0,
            igst: 0,
            total: 0,
          },
        ];
  for (const item of items) {
    lines.push(
      [
        invoice.invoiceNumber,
        invoice.docType,
        invoice.date,
        invoice.dueDate,
        invoice.customerName,
        invoice.customerGstin,
        invoice.status,
        item.description,
        item.hsn,
        item.qty,
        item.rate,
        item.gstRate,
        item.taxable,
        item.cgst,
        item.sgst,
        item.igst,
        item.total,
        invoice.subtotal,
        invoice.totalGst,
        invoice.grandTotal,
        invoice.amountPaid,
        invoice.balanceDue,
      ]
        .map(csvCell)
        .join(','),
    );
  }
  return lines.join('\n');
}

const WORDS_ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];
const WORDS_TENS = [
  '',
  '',
  'Twenty',
  'Thirty',
  'Forty',
  'Fifty',
  'Sixty',
  'Seventy',
  'Eighty',
  'Ninety',
];

function twoDigitWords(value: number): string {
  if (value < 20) {
    return WORDS_ONES[value] ?? '';
  }
  const tens = Math.floor(value / 10);
  const ones = value % 10;
  return `${WORDS_TENS[tens]}${ones ? ` ${WORDS_ONES[ones]}` : ''}`;
}

function threeDigitWords(value: number): string {
  const hundreds = Math.floor(value / 100);
  const rest = value % 100;
  const parts: string[] = [];
  if (hundreds > 0) {
    parts.push(`${WORDS_ONES[hundreds]} Hundred`);
  }
  if (rest > 0) {
    parts.push(twoDigitWords(rest));
  }
  return parts.join(' ');
}

function indianNumberWords(value: number): string {
  if (value <= 0) {
    return '';
  }
  if (value >= 10000000) {
    const crore = Math.floor(value / 10000000);
    const rest = value % 10000000;
    return `${indianNumberWords(crore)} Crore${rest ? ` ${indianNumberWords(rest)}` : ''}`;
  }
  if (value >= 100000) {
    const lakh = Math.floor(value / 100000);
    const rest = value % 100000;
    return `${threeDigitWords(lakh)} Lakh${rest ? ` ${indianNumberWords(rest)}` : ''}`;
  }
  if (value >= 1000) {
    const thousand = Math.floor(value / 1000);
    const rest = value % 1000;
    return `${threeDigitWords(thousand)} Thousand${rest ? ` ${threeDigitWords(rest)}` : ''}`;
  }
  return threeDigitWords(value);
}

export function amountInWordsInr(amount: number): string {
  const safe = round2(Math.abs(Number.isFinite(amount) ? amount : 0));
  const rupees = Math.floor(safe);
  const paise = Math.round((safe - rupees) * 100);
  const rupeeWords = indianNumberWords(rupees) || 'Zero';
  return `${rupeeWords} Rupees${paise > 0 ? ` and ${twoDigitWords(paise)} Paise` : ''} Only`;
}

function htmlEscape(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function exportInvoiceHtml(invoice: InvoiceData): string {
  const label =
    invoice.docType === 'quotation'
      ? 'Quotation'
      : invoice.docType === 'po'
        ? 'Purchase Order'
        : invoice.docType === 'credit_note'
          ? 'Credit Note'
          : invoice.docType === 'debit_note'
            ? 'Debit Note'
            : 'Tax Invoice';
  const rows = (invoice.lineItems ?? [])
    .map(
      (item, index) => `<tr>
        <td>${index + 1}</td>
        <td>${htmlEscape(item.description)}</td>
        <td>${htmlEscape(item.hsn || '-')}</td>
        <td class="num">${item.qty}</td>
        <td class="num">${round2(item.rate).toFixed(2)}</td>
        <td class="num">${item.gstRate}%</td>
        <td class="num">${round2(item.taxable).toFixed(2)}</td>
        <td class="num">${round2(item.cgst).toFixed(2)}</td>
        <td class="num">${round2(item.sgst).toFixed(2)}</td>
        <td class="num">${round2(item.igst).toFixed(2)}</td>
        <td class="num">${round2(item.total).toFixed(2)}</td>
      </tr>`,
    )
    .join('\n');
  const money = (value: number): string => round2(value ?? 0).toFixed(2);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${htmlEscape(label)} ${htmlEscape(invoice.invoiceNumber)}</title>
<style>
body{font-family:Arial,Helvetica,sans-serif;color:#111;margin:24px;font-size:13px}
h1{font-size:20px;margin:0 0 4px}
.meta{display:flex;justify-content:space-between;gap:24px;margin:16px 0}
.box{border:1px solid #ccc;padding:10px 12px;flex:1}
.box h2{font-size:12px;text-transform:uppercase;margin:0 0 6px;color:#555}
table{width:100%;border-collapse:collapse;margin-top:12px}
th,td{border:1px solid #ccc;padding:6px 8px;text-align:left;vertical-align:top}
th{background:#f3f3f3}
.num{text-align:right;white-space:nowrap}
.totals{margin-top:12px;margin-left:auto;width:320px}
.totals td{border:none;padding:4px 8px}
.totals tr.grand td{border-top:2px solid #111;font-weight:bold}
.words{margin-top:12px;font-weight:bold}
@media print{body{margin:12mm}}
</style>
</head>
<body>
<h1>${htmlEscape(invoice.sellerName || 'Business')}</h1>
<div>${htmlEscape(label)}: <strong>${htmlEscape(invoice.invoiceNumber)}</strong></div>
<div>Status: ${htmlEscape(invoice.status)}</div>
<div class="meta">
  <div class="box">
    <h2>Seller</h2>
    <div>${htmlEscape(invoice.sellerName || '-')}</div>
    <div>GSTIN: ${htmlEscape(invoice.sellerGstin || 'Unregistered')}</div>
    <div>State: ${htmlEscape(invoice.sellerState || '-')}</div>
  </div>
  <div class="box">
    <h2>Buyer</h2>
    <div>${htmlEscape(invoice.customerName)}</div>
    <div>GSTIN: ${htmlEscape(invoice.customerGstin || 'Unregistered')}</div>
    <div>State: ${htmlEscape(invoice.customerState || '-')}</div>
    ${invoice.customerPhone ? `<div>Phone: ${htmlEscape(invoice.customerPhone)}</div>` : ''}
    <div>Date: ${htmlEscape(invoice.date)} | Due: ${htmlEscape(invoice.dueDate)}</div>
  </div>
</div>
<table>
  <thead>
    <tr>
      <th>#</th><th>Description</th><th>HSN/SAC</th><th class="num">Qty</th>
      <th class="num">Rate</th><th class="num">GST</th><th class="num">Taxable</th>
      <th class="num">CGST</th><th class="num">SGST</th><th class="num">IGST</th>
      <th class="num">Total</th>
    </tr>
  </thead>
  <tbody>
${rows}
  </tbody>
</table>
<table class="totals">
  <tr><td>Taxable Value</td><td class="num">${money(invoice.subtotal)}</td></tr>
  <tr><td>CGST</td><td class="num">${money(invoice.cgst)}</td></tr>
  <tr><td>SGST</td><td class="num">${money(invoice.sgst)}</td></tr>
  <tr><td>IGST</td><td class="num">${money(invoice.igst)}</td></tr>
  <tr class="grand"><td>Grand Total</td><td class="num">INR ${money(invoice.grandTotal)}</td></tr>
  <tr><td>Amount Paid</td><td class="num">${money(invoice.amountPaid)}</td></tr>
  <tr><td>Balance Due</td><td class="num">${money(invoice.balanceDue)}</td></tr>
</table>
<div class="words">Amount in words: ${htmlEscape(amountInWordsInr(invoice.grandTotal))}</div>
${invoice.notes ? `<div style="margin-top:12px">Notes: ${htmlEscape(invoice.notes)}</div>` : ''}
</body>
</html>`;
}

export function exportGstrCsv(invoices: InvoiceData[]): string {
  const headers = [
    'Invoice Number',
    'Invoice Date',
    'Customer Name',
    'Customer GSTIN',
    'Place of Supply',
    'Invoice Type',
    'Taxable Value',
    'CGST',
    'SGST',
    'IGST',
    'Invoice Total',
  ];
  const rows = (invoices ?? [])
    .filter((invoice) => (invoice.docType ?? 'invoice') === 'invoice')
    .slice()
    .sort(
      (a, b) =>
        String(a.date ?? '').localeCompare(String(b.date ?? '')) ||
        String(a.invoiceNumber ?? '').localeCompare(String(b.invoiceNumber ?? '')),
    );
  const lines = [headers.map(csvCell).join(',')];
  for (const invoice of rows) {
    const gstin = String(invoice.customerGstin ?? '')
      .trim()
      .toUpperCase();
    lines.push(
      [
        invoice.invoiceNumber,
        invoice.date,
        invoice.customerName,
        gstin,
        invoice.customerState || invoice.sellerState || '',
        gstin ? 'B2B' : 'B2C',
        round2(invoice.subtotal ?? 0).toFixed(2),
        round2(invoice.cgst ?? 0).toFixed(2),
        round2(invoice.sgst ?? 0).toFixed(2),
        round2(invoice.igst ?? 0).toFixed(2),
        round2(invoice.grandTotal ?? 0).toFixed(2),
      ]
        .map(csvCell)
        .join(','),
    );
  }
  return lines.join('\n');
}

export interface AccountingExpenseLike {
  date?: string;
  vendor?: string;
  category?: string;
  amount?: number;
  gstAmount?: number;
  cgst?: number;
  sgst?: number;
  igst?: number;
  gstRate?: number;
  paymentMode?: string;
  note?: string;
  invoiceNumber?: string;
  gstin?: string;
}

function expenseGstSplit(expense: AccountingExpenseLike): {
  cgst: number;
  sgst: number;
  igst: number;
  gst: number;
} {
  const gst = round2(Number(expense.gstAmount) || 0);
  const hasSplit =
    expense.cgst !== undefined || expense.sgst !== undefined || expense.igst !== undefined;
  if (!hasSplit) {
    const cgst = round2(gst / 2);
    return { cgst, sgst: round2(gst - cgst), igst: 0, gst };
  }
  const cgst = round2(Number(expense.cgst) || 0);
  const sgst = round2(Number(expense.sgst) || 0);
  const igst = round2(Number(expense.igst) || 0);
  return { cgst, sgst, igst, gst };
}

export function exportAccountingCsv(input: {
  invoices: InvoiceData[];
  expenses: AccountingExpenseLike[];
}): string {
  const headers = [
    'Voucher Date',
    'Voucher Type',
    'Voucher Number',
    'Party Ledger',
    'GSTIN',
    'Taxable Value',
    'CGST',
    'SGST',
    'IGST',
    'GST Amount',
    'Total',
    'Amount Paid',
    'Balance Due',
    'Payment Mode',
    'Category',
    'Narration',
  ];
  type Row = { date: string; type: string; number: string; cells: unknown[] };
  const rows: Row[] = [];
  for (const invoice of input.invoices ?? []) {
    if ((invoice.docType ?? 'invoice') !== 'invoice') {
      continue;
    }
    const amountPaid = round2(invoice.amountPaid ?? 0);
    const balanceDue = round2(invoice.balanceDue ?? Math.max(0, invoice.grandTotal - amountPaid));
    const methods = Array.from(
      new Set((invoice.payments ?? []).map((payment) => payment.method).filter(Boolean)),
    ).join('/');
    rows.push({
      date: String(invoice.date ?? ''),
      type: 'Sales',
      number: String(invoice.invoiceNumber ?? ''),
      cells: [
        invoice.date,
        'Sales',
        invoice.invoiceNumber,
        invoice.customerName,
        String(invoice.customerGstin ?? '').toUpperCase(),
        round2(invoice.subtotal ?? 0).toFixed(2),
        round2(invoice.cgst ?? 0).toFixed(2),
        round2(invoice.sgst ?? 0).toFixed(2),
        round2(invoice.igst ?? 0).toFixed(2),
        round2(invoice.totalGst ?? 0).toFixed(2),
        round2(invoice.grandTotal ?? 0).toFixed(2),
        amountPaid.toFixed(2),
        balanceDue.toFixed(2),
        methods,
        '',
        invoice.notes ?? '',
      ],
    });
  }
  for (const expense of input.expenses ?? []) {
    const total = round2(Number(expense.amount) || 0);
    const split = expenseGstSplit(expense);
    const gst = split.gst;
    rows.push({
      date: String(expense.date ?? ''),
      type: 'Purchase',
      number: String(expense.invoiceNumber || expense.vendor || ''),
      cells: [
        expense.date,
        'Purchase',
        expense.invoiceNumber || '',
        expense.vendor || '',
        String(expense.gstin ?? '').toUpperCase(),
        round2(total - gst).toFixed(2),
        split.cgst.toFixed(2),
        split.sgst.toFixed(2),
        split.igst.toFixed(2),
        gst.toFixed(2),
        total.toFixed(2),
        total.toFixed(2),
        '0.00',
        expense.paymentMode || '',
        expense.category || '',
        expense.note || '',
      ],
    });
  }
  rows.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      a.type.localeCompare(b.type) ||
      a.number.localeCompare(b.number),
  );
  const lines = [headers.map(csvCell).join(',')];
  for (const row of rows) {
    lines.push(row.cells.map(csvCell).join(','));
  }
  return lines.join('\n');
}

function xmlEscape(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function tallyDate(value: string): string {
  const digits = String(value ?? '').replace(/\D/g, '');
  return digits.length >= 8 ? digits.slice(0, 8) : digits;
}

function isSalesDoc(invoice: InvoiceData): boolean {
  return (invoice.docType ?? 'invoice') === 'invoice';
}

function isNoteDoc(invoice: InvoiceData): boolean {
  return invoice.docType === 'credit_note' || invoice.docType === 'debit_note';
}

function noteSign(invoice: InvoiceData): number {
  if (invoice.docType === 'credit_note') return -1;
  if (invoice.docType === 'debit_note') return 1;
  return 1;
}

function stateCodeFor(invoice: InvoiceData, fallback?: string): string {
  const fromGstin = gstinStateCode(invoice.customerGstin) ?? gstinStateCode(fallback);
  if (fromGstin) return fromGstin;
  const name = normalizeState(invoice.customerState || invoice.sellerState || '');
  for (const [code, stateName] of Object.entries(GSTIN_STATE_CODES)) {
    if (normalizeState(stateName) === name) return code;
  }
  return '97';
}

function sellerStateCodeFor(invoice: InvoiceData, fallback?: string): string {
  const fromGstin = gstinStateCode(invoice.sellerGstin) ?? gstinStateCode(fallback);
  if (fromGstin) return fromGstin;
  const name = normalizeState(invoice.sellerState || '');
  for (const [code, stateName] of Object.entries(GSTIN_STATE_CODES)) {
    if (normalizeState(stateName) === name) return code;
  }
  return '97';
}

function periodFromDate(date: string | undefined, fallback: string): string {
  const match = /^(\d{4})-(\d{2})/.exec(String(date ?? ''));
  return match ? `${match[2]}${match[1]}` : fallback;
}

function gstDate(value: string | undefined): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value ?? ''));
  return match ? `${match[3]}-${match[2]}-${match[1]}` : '';
}

export interface HsnSummaryRow {
  hsn: string;
  description: string;
  uqc: string;
  qty: number;
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  totalGst: number;
  total: number;
}

/** HSN/SAC-wise summary across sales invoices and credit/debit notes. */
export function buildHsnSummary(invoices: InvoiceData[]): HsnSummaryRow[] {
  const map = new Map<string, HsnSummaryRow>();
  for (const invoice of invoices ?? []) {
    if (!isSalesDoc(invoice) && !isNoteDoc(invoice)) continue;
    const sign = noteSign(invoice);
    for (const item of invoice.lineItems ?? []) {
      const hsn = String(item.hsn ?? '').trim() || 'NA';
      const entry =
        map.get(hsn) ??
        ({
          hsn,
          description: '',
          uqc: 'OTH',
          qty: 0,
          taxable: 0,
          cgst: 0,
          sgst: 0,
          igst: 0,
          totalGst: 0,
          total: 0,
        } as HsnSummaryRow);
      if (!entry.description && item.description) entry.description = item.description;
      entry.qty = round2(entry.qty + sign * (item.qty ?? 0));
      entry.taxable = round2(entry.taxable + sign * (item.taxable ?? 0));
      entry.cgst = round2(entry.cgst + sign * (item.cgst ?? 0));
      entry.sgst = round2(entry.sgst + sign * (item.sgst ?? 0));
      entry.igst = round2(entry.igst + sign * (item.igst ?? 0));
      entry.totalGst = round2(entry.totalGst + sign * (item.gst ?? 0));
      entry.total = round2(entry.total + sign * (item.total ?? 0));
      map.set(hsn, entry);
    }
  }
  return Array.from(map.values()).sort((a, b) => a.hsn.localeCompare(b.hsn));
}

export interface B2cRateSummaryRow {
  rate: number;
  supplyType: 'INTRA' | 'INTER';
  placeOfSupply: string;
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  totalGst: number;
}

/** Rate-wise B2C aggregates for GSTR-1 table 7 (B2CS). */
export function buildB2cRateSummary(invoices: InvoiceData[]): B2cRateSummaryRow[] {
  const map = new Map<string, B2cRateSummaryRow>();
  for (const invoice of invoices ?? []) {
    if (!isSalesDoc(invoice) && !isNoteDoc(invoice)) continue;
    if (String(invoice.customerGstin ?? '').trim()) continue;
    const sign = noteSign(invoice);
    const pos = stateCodeFor(invoice);
    for (const item of invoice.lineItems ?? []) {
      const rate = round2(item.gstRate ?? 0);
      const supplyType: 'INTRA' | 'INTER' = item.igst > 0 || invoice.interState ? 'INTER' : 'INTRA';
      const key = `${supplyType}|${rate}|${pos}`;
      const entry =
        map.get(key) ??
        ({
          rate,
          supplyType,
          placeOfSupply: pos,
          taxable: 0,
          cgst: 0,
          sgst: 0,
          igst: 0,
          totalGst: 0,
        } as B2cRateSummaryRow);
      entry.taxable = round2(entry.taxable + sign * (item.taxable ?? 0));
      entry.cgst = round2(entry.cgst + sign * (item.cgst ?? 0));
      entry.sgst = round2(entry.sgst + sign * (item.sgst ?? 0));
      entry.igst = round2(entry.igst + sign * (item.igst ?? 0));
      entry.totalGst = round2(entry.totalGst + sign * (item.gst ?? 0));
      map.set(key, entry);
    }
  }
  return Array.from(map.values()).sort(
    (a, b) =>
      a.placeOfSupply.localeCompare(b.placeOfSupply) ||
      a.supplyType.localeCompare(b.supplyType) ||
      a.rate - b.rate,
  );
}

export interface Gstr1Json {
  gstin: string;
  fp: string;
  version: 'GST3.2';
  b2b: Array<{
    ctin: string;
    inv: Array<{
      inum: string;
      idt: string;
      val: number;
      pos: string;
      rchrg: 'N';
      inv_typ: 'R';
      itms: Array<{
        num: number;
        itm_det: {
          rt: number;
          txval: number;
          camt: number;
          samt: number;
          iamt: number;
          csamt: number;
        };
      }>;
    }>;
  }>;
  b2cs: Array<{
    sply_ty: 'INTER' | 'INTRA';
    rt: number;
    typ: 'OE';
    pos: string;
    txval: number;
    iamt: number;
    camt: number;
    samt: number;
    csamt: number;
  }>;
  hsn: {
    data: Array<{
      num: number;
      hsn_sc: string;
      desc: string;
      uqc: string;
      qty: number;
      txval: number;
      iamt: number;
      camt: number;
      samt: number;
      csamt: number;
    }>;
  };
  cdnr: Array<{
    ctin: string;
    nt: Array<{
      ntty: 'C' | 'D';
      nt_num: string;
      nt_dt: string;
      p_gst: 'N';
      inum: string;
      idt: string;
      val: number;
      pos: string;
      itms: Array<{
        num: number;
        itm_det: {
          rt: number;
          txval: number;
          camt: number;
          samt: number;
          iamt: number;
          csamt: number;
        };
      }>;
    }>;
  }>;
}

/**
 * Builds a GSTR-1 style JSON review export (B2B invoices, B2CS rate-wise
 * aggregates, HSN summary and credit/debit notes). It is a filing-prep
 * artefact and must be validated on the GST portal/GSP before upload.
 */
export function buildGstr1Json(
  invoices: InvoiceData[],
  options: { gstin?: string; period?: string; sellerState?: string } = {},
): Gstr1Json {
  const docs = (invoices ?? []).filter((invoice) => isSalesDoc(invoice) || isNoteDoc(invoice));
  const sellerGstin =
    String(options.gstin ?? '')
      .trim()
      .toUpperCase() ||
    docs.map((doc) => String(doc.sellerGstin ?? '')).find(Boolean) ||
    '';
  const latestDate = docs
    .map((doc) => String(doc.date ?? ''))
    .filter(Boolean)
    .sort()
    .pop();
  const fp = options.period || periodFromDate(latestDate, '');

  const b2bMap = new Map<string, Gstr1Json['b2b'][number]['inv']>();
  for (const invoice of docs) {
    if (!isSalesDoc(invoice)) continue;
    const ctin = String(invoice.customerGstin ?? '')
      .trim()
      .toUpperCase();
    if (!ctin) continue;
    const inv = b2bMap.get(ctin) ?? [];
    inv.push({
      inum: invoice.invoiceNumber,
      idt: gstDate(invoice.date),
      val: round2(invoice.grandTotal ?? 0),
      pos: stateCodeFor(invoice, options.sellerState),
      rchrg: 'N',
      inv_typ: 'R',
      itms: (invoice.lineItems ?? []).map((item, index) => ({
        num: index + 1,
        itm_det: {
          rt: round2(item.gstRate ?? 0),
          txval: round2(item.taxable ?? 0),
          camt: round2(item.cgst ?? 0),
          samt: round2(item.sgst ?? 0),
          iamt: round2(item.igst ?? 0),
          csamt: 0,
        },
      })),
    });
    b2bMap.set(ctin, inv);
  }

  const b2cs = buildB2cRateSummary(docs).map((row) => ({
    sply_ty: row.supplyType,
    rt: row.rate,
    typ: 'OE' as const,
    pos: row.placeOfSupply,
    txval: row.taxable,
    iamt: row.igst,
    camt: row.cgst,
    samt: row.sgst,
    csamt: 0,
  }));

  const cdnrMap = new Map<string, Gstr1Json['cdnr'][number]['nt']>();
  for (const invoice of docs) {
    if (!isNoteDoc(invoice)) continue;
    const ctin = String(invoice.customerGstin ?? '')
      .trim()
      .toUpperCase();
    if (!ctin) continue;
    const nt = cdnrMap.get(ctin) ?? [];
    nt.push({
      ntty: invoice.docType === 'credit_note' ? 'C' : 'D',
      nt_num: invoice.invoiceNumber,
      nt_dt: gstDate(invoice.date),
      p_gst: 'N',
      inum: invoice.originalInvoiceNumber ?? '',
      idt: gstDate(invoice.originalInvoiceDate),
      val: round2(invoice.grandTotal ?? 0),
      pos: stateCodeFor(invoice, options.sellerState),
      itms: (invoice.lineItems ?? []).map((item, index) => ({
        num: index + 1,
        itm_det: {
          rt: round2(item.gstRate ?? 0),
          txval: round2(item.taxable ?? 0),
          camt: round2(item.cgst ?? 0),
          samt: round2(item.sgst ?? 0),
          iamt: round2(item.igst ?? 0),
          csamt: 0,
        },
      })),
    });
    cdnrMap.set(ctin, nt);
  }

  return {
    gstin: sellerGstin,
    fp,
    version: 'GST3.2',
    b2b: Array.from(b2bMap.entries()).map(([ctin, inv]) => ({ ctin, inv })),
    b2cs,
    hsn: {
      data: buildHsnSummary(docs).map((row, index) => ({
        num: index + 1,
        hsn_sc: row.hsn,
        desc: row.description,
        uqc: row.uqc,
        qty: row.qty,
        txval: row.taxable,
        iamt: row.igst,
        camt: row.cgst,
        samt: row.sgst,
        csamt: 0,
      })),
    },
    cdnr: Array.from(cdnrMap.entries()).map(([ctin, nt]) => ({ ctin, nt })),
  };
}

export interface Gstr3bSummary {
  gstin: string;
  period: string;
  outward: {
    invoiceCount: number;
    taxableValue: number;
    igst: number;
    cgst: number;
    sgst: number;
    totalGst: number;
    grandTotal: number;
  };
  itc: {
    taxableValue: number;
    igst: number;
    cgst: number;
    sgst: number;
    totalGst: number;
  };
  netPayable: { igst: number; cgst: number; sgst: number; total: number };
}

/** GSTR-3B style outward supply + input tax credit summary for review. */
export function buildGstr3bSummary(
  invoices: InvoiceData[],
  expenses: AccountingExpenseLike[] = [],
  options: { gstin?: string; period?: string } = {},
): Gstr3bSummary {
  const docs = (invoices ?? []).filter((invoice) => isSalesDoc(invoice) || isNoteDoc(invoice));
  let taxableValue = 0;
  let igst = 0;
  let cgst = 0;
  let sgst = 0;
  let grandTotal = 0;
  let invoiceCount = 0;
  for (const invoice of docs) {
    const sign = noteSign(invoice);
    invoiceCount += 1;
    taxableValue = round2(taxableValue + sign * (invoice.subtotal ?? 0));
    igst = round2(igst + sign * (invoice.igst ?? 0));
    cgst = round2(cgst + sign * (invoice.cgst ?? 0));
    sgst = round2(sgst + sign * (invoice.sgst ?? 0));
    grandTotal = round2(grandTotal + sign * (invoice.grandTotal ?? 0));
  }
  let itcTaxable = 0;
  let itcIgst = 0;
  let itcCgst = 0;
  let itcSgst = 0;
  for (const expense of expenses ?? []) {
    const total = round2(Number(expense.amount) || 0);
    const split = expenseGstSplit(expense);
    itcTaxable = round2(itcTaxable + (total - split.gst));
    itcCgst = round2(itcCgst + split.cgst);
    itcSgst = round2(itcSgst + split.sgst);
    itcIgst = round2(itcIgst + split.igst);
  }
  const latestDate = docs
    .map((doc) => String(doc.date ?? ''))
    .filter(Boolean)
    .sort()
    .pop();
  const gstin =
    String(options.gstin ?? '')
      .trim()
      .toUpperCase() ||
    docs.map((doc) => String(doc.sellerGstin ?? '')).find(Boolean) ||
    '';
  const totalOutGst = round2(igst + cgst + sgst);
  const totalItc = round2(itcIgst + itcCgst + itcSgst);
  const netIgst = round2(Math.max(0, igst - itcIgst));
  const netCgst = round2(Math.max(0, cgst - itcCgst));
  const netSgst = round2(Math.max(0, sgst - itcSgst));
  return {
    gstin,
    period: options.period || periodFromDate(latestDate, ''),
    outward: {
      invoiceCount,
      taxableValue,
      igst,
      cgst,
      sgst,
      totalGst: totalOutGst,
      grandTotal,
    },
    itc: {
      taxableValue: itcTaxable,
      igst: itcIgst,
      cgst: itcCgst,
      sgst: itcSgst,
      totalGst: totalItc,
    },
    netPayable: {
      igst: netIgst,
      cgst: netCgst,
      sgst: netSgst,
      total: round2(netIgst + netCgst + netSgst),
    },
  };
}

export interface EInvoicePayload {
  Version: '1.1';
  TranDtls: { TaxSch: 'GST'; SupTyp: 'B2B' | 'B2C'; RegRev: 'N'; IgstOnIntra: 'N' };
  DocDtls: { Typ: 'INV' | 'CRN' | 'DBN'; No: string; Dt: string };
  SellerDtls: {
    Gstin: string;
    LglNm: string;
    Loc: string;
    Stcd: string;
    Pin?: number;
  };
  BuyerDtls: {
    Gstin: string;
    LglNm: string;
    Pos: string;
    Stcd: string;
    Loc: string;
  };
  ItemList: Array<{
    SlNo: string;
    PrdDesc: string;
    IsServc: 'Y' | 'N';
    HsnCd: string;
    Qty: number;
    Unit: string;
    UnitPrice: number;
    TotAmt: number;
    AssAmt: number;
    GstRt: number;
    CgstAmt: number;
    SgstAmt: number;
    IgstAmt: number;
    TotItemVal: number;
  }>;
  ValDtls: {
    AssVal: number;
    CgstVal: number;
    SgstVal: number;
    IgstVal: number;
    TotInvVal: number;
  };
}

/**
 * Builds an e-invoice (IRP schema v1.1) payload plus unsigned QR data. IRN
 * registration/signing requires IRP/GSP credentials and is not performed here;
 * `configured` only reflects whether those env credentials are present.
 */
export function buildEInvoiceExport(
  invoice: InvoiceData,
  options: { env?: NodeJS.ProcessEnv; sellerPin?: number } = {},
): {
  configured: boolean;
  irp: { configured: boolean; status: 'not_submitted' };
  payload: EInvoicePayload;
  qrData: Record<string, string | number>;
} {
  const env = options.env ?? process.env;
  const sellerStcd = sellerStateCodeFor(invoice);
  const buyerStcd = stateCodeFor(invoice);
  const buyerGstin = String(invoice.customerGstin ?? '')
    .trim()
    .toUpperCase();
  const payload: EInvoicePayload = {
    Version: '1.1',
    TranDtls: {
      TaxSch: 'GST',
      SupTyp: buyerGstin ? 'B2B' : 'B2C',
      RegRev: 'N',
      IgstOnIntra: 'N',
    },
    DocDtls: {
      Typ:
        invoice.docType === 'credit_note'
          ? 'CRN'
          : invoice.docType === 'debit_note'
            ? 'DBN'
            : 'INV',
      No: invoice.invoiceNumber,
      Dt: gstDate(invoice.date),
    },
    SellerDtls: {
      Gstin: String(invoice.sellerGstin ?? '').toUpperCase(),
      LglNm: invoice.sellerName || 'Business',
      Loc: invoice.sellerState || '',
      Stcd: sellerStcd,
      ...(options.sellerPin ? { Pin: options.sellerPin } : {}),
    },
    BuyerDtls: {
      Gstin: buyerGstin,
      LglNm: invoice.customerName,
      Pos: buyerStcd,
      Stcd: buyerStcd,
      Loc: invoice.customerState || '',
    },
    ItemList: (invoice.lineItems ?? []).map((item, index) => ({
      SlNo: String(index + 1),
      PrdDesc: item.description,
      IsServc: /^99/.test(String(item.hsn ?? '')) ? 'Y' : 'N',
      HsnCd: item.hsn || '',
      Qty: item.qty,
      Unit: 'OTH',
      UnitPrice: item.rate,
      TotAmt: round2(item.qty * item.rate),
      AssAmt: item.taxable,
      GstRt: item.gstRate,
      CgstAmt: item.cgst,
      SgstAmt: item.sgst,
      IgstAmt: item.igst,
      TotItemVal: item.total,
    })),
    ValDtls: {
      AssVal: invoice.subtotal,
      CgstVal: invoice.cgst,
      SgstVal: invoice.sgst,
      IgstVal: invoice.igst,
      TotInvVal: invoice.grandTotal,
    },
  };
  const irpConfigured = Boolean(
    env.IRP_CLIENT_ID?.trim() &&
      env.IRP_CLIENT_SECRET?.trim() &&
      (env.IRP_GSTIN?.trim() || invoice.sellerGstin),
  );
  const qrData = {
    SellerGstin: payload.SellerDtls.Gstin,
    BuyerGstin: payload.BuyerDtls.Gstin,
    DocNo: payload.DocDtls.No,
    DocTyp: payload.DocDtls.Typ,
    DocDt: payload.DocDtls.Dt,
    TotInvVal: payload.ValDtls.TotInvVal,
    ItemCnt: payload.ItemList.length,
  };
  return {
    configured: irpConfigured,
    irp: { configured: irpConfigured, status: 'not_submitted' },
    payload,
    qrData,
  };
}

export function exportInvoiceXml(
  invoice: InvoiceData,
  options: { system?: 'tally' | 'zoho' } = {},
): string {
  const system = options.system === 'zoho' ? 'zoho' : 'tally';
  const amount = (value: number): string => round2(value ?? 0).toFixed(2);
  if (system === 'zoho') {
    const items = (invoice.lineItems ?? [])
      .map(
        (item) =>
          `    <LineItem>
      <Description>${xmlEscape(item.description)}</Description>
      <HSNOrSAC>${xmlEscape(item.hsn)}</HSNOrSAC>
      <Quantity>${item.qty}</Quantity>
      <Rate>${amount(item.rate)}</Rate>
      <GSTRate>${item.gstRate}</GSTRate>
      <TaxableAmount>${amount(item.taxable)}</TaxableAmount>
      <LineTotal>${amount(item.total)}</LineTotal>
    </LineItem>`,
      )
      .join('\n');
    return `<?xml version="1.0" encoding="UTF-8"?>
<Invoice>
  <InvoiceNumber>${xmlEscape(invoice.invoiceNumber)}</InvoiceNumber>
  <Date>${xmlEscape(invoice.date)}</Date>
  <DueDate>${xmlEscape(invoice.dueDate)}</DueDate>
  <CustomerName>${xmlEscape(invoice.customerName)}</CustomerName>
  <CustomerGSTIN>${xmlEscape(invoice.customerGstin)}</CustomerGSTIN>
  <SellerName>${xmlEscape(invoice.sellerName)}</SellerName>
  <SellerGSTIN>${xmlEscape(invoice.sellerGstin)}</SellerGSTIN>
  <Status>${xmlEscape(invoice.status)}</Status>
  <LineItems>
${items}
  </LineItems>
  <SubTotal>${amount(invoice.subtotal)}</SubTotal>
  <CGST>${amount(invoice.cgst)}</CGST>
  <SGST>${amount(invoice.sgst)}</SGST>
  <IGST>${amount(invoice.igst)}</IGST>
  <Total>${amount(invoice.grandTotal)}</Total>
  <AmountPaid>${amount(invoice.amountPaid)}</AmountPaid>
  <BalanceDue>${amount(invoice.balanceDue)}</BalanceDue>
  <Notes>${xmlEscape(invoice.notes)}</Notes>
</Invoice>`;
  }

  const ledgerEntries: string[] = [];
  const pushLedger = (name: string, isDeemedPositive: 'Yes' | 'No', value: number) => {
    ledgerEntries.push(
      `            <ALLLEDGERENTRIES.LIST>
              <LEDGERNAME>${xmlEscape(name)}</LEDGERNAME>
              <ISDEEMEDPOSITIVE>${isDeemedPositive}</ISDEEMEDPOSITIVE>
              <AMOUNT>${value < 0 ? '-' : ''}${amount(Math.abs(value))}</AMOUNT>
            </ALLLEDGERENTRIES.LIST>`,
    );
  };
  pushLedger('Sales', 'No', -invoice.subtotal);
  if (invoice.cgst > 0) {
    pushLedger('CGST', 'No', -invoice.cgst);
  }
  if (invoice.sgst > 0) {
    pushLedger('SGST', 'No', -invoice.sgst);
  }
  if (invoice.igst > 0) {
    pushLedger('IGST', 'No', -invoice.igst);
  }
  pushLedger(invoice.customerName, 'Yes', invoice.grandTotal);
  return `<?xml version="1.0" encoding="UTF-8"?>
<ENVELOPE>
  <HEADER>
    <TALLYREQUEST>Import Data</TALLYREQUEST>
  </HEADER>
  <BODY>
    <IMPORTDATA>
      <REQUESTDESC>
        <REPORTNAME>Vouchers</REPORTNAME>
        <STATICVARIABLES>
          <SVCURRENTCOMPANY>${xmlEscape(invoice.sellerName || 'Business')}</SVCURRENTCOMPANY>
        </STATICVARIABLES>
      </REQUESTDESC>
      <REQUESTDATA>
        <TALLYMESSAGE xmlns:UDF="TallyUDF">
          <VOUCHER VCHTYPE="Sales" ACTION="Create" OBJVIEW="Invoice Voucher View">
            <DATE>${xmlEscape(tallyDate(invoice.date))}</DATE>
            <VOUCHERNUMBER>${xmlEscape(invoice.invoiceNumber)}</VOUCHERNUMBER>
            <PARTYLEDGERNAME>${xmlEscape(invoice.customerName)}</PARTYLEDGERNAME>
            <AMOUNT>${amount(invoice.grandTotal)}</AMOUNT>
            <NARRATION>${xmlEscape(invoice.notes || invoice.invoiceNumber)}</NARRATION>
${ledgerEntries.join('\n')}
          </VOUCHER>
        </TALLYMESSAGE>
      </REQUESTDATA>
    </IMPORTDATA>
  </BODY>
</ENVELOPE>`;
}
