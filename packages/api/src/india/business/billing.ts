import { BusinessValidationError } from './types';
import { formatInr } from './language';

export type DocType = 'invoice' | 'quotation' | 'po';
export type InvoiceStatus = 'draft' | 'sent' | 'paid' | 'partial' | 'overdue';
export type PaymentMethod = 'cash' | 'upi' | 'card' | 'bank_transfer' | 'cheque' | 'other';

export const DOC_TYPES: DocType[] = ['invoice', 'quotation', 'po'];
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
const DAY_MS = 24 * 60 * 60 * 1000;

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
  return GSTIN_PATTERN.test(value.trim().toUpperCase());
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

function todayIso(now: Date): string {
  return now.toISOString().slice(0, 10);
}

function addDaysIso(now: Date, days: number): string {
  return new Date(now.getTime() + days * DAY_MS).toISOString().slice(0, 10);
}

function normalizeState(state?: string): string {
  return String(state ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

export function isInterState(sellerState?: string, buyerState?: string): boolean {
  const seller = normalizeState(sellerState);
  const buyer = normalizeState(buyerState);
  return Boolean(seller && buyer && seller !== buyer);
}

function normalizeGstin(value: unknown, label: string): string {
  const gstin = optionalText(value, 20).toUpperCase();
  if (gstin && !isValidGstin(gstin)) {
    throw new BusinessValidationError(`${label} is not a valid GSTIN`);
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
};

export function generateInvoiceNumber(
  docType: DocType,
  existingNumbers: string[] = [],
  now: Date = new Date(),
): string {
  const prefix = DOC_PREFIX[docType] ?? DOC_PREFIX.invoice;
  const period = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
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
