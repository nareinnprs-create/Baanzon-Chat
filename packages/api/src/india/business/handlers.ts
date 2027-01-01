import { z } from 'zod';
import { createHash, randomUUID } from 'crypto';
import { logger } from '@librechat/data-schemas';
import type { Response } from 'express';
import type { ServerRequest } from '~/types/http';
import {
  applyPayment,
  buildBusinessReport,
  buildEInvoiceExport,
  buildGstr1Json,
  buildGstr3bSummary,
  buildInvoice,
  buildUpiUri,
  decorateInvoice,
  exportAccountingCsv,
  exportGstrCsv,
  exportInvoiceCsv,
  exportInvoiceHtml,
  exportInvoiceXml,
  isValidGstin,
  type BuildInvoiceInput,
  type InvoiceData,
} from './billing';
import {
  AccountingSyncError,
  createAccountingSyncAdapter,
  resolveAccountingWebhookConfig,
  syncInvoiceWithRetry,
  verifyAccountingWebhookSignature,
} from './accounting';
import {
  BusinessValidationError,
  type BusinessHandlerDeps,
  type BusinessHandlers,
  type IndiaRecordLike,
} from './types';
import {
  buildReminderMessage,
  buildUdhaarEntry,
  computeLedger,
  summarizeUdhaar,
  type UdhaarEntryData,
} from './udhaar';
import {
  createIndiaCreditGuard,
  type IndiaCreditCharge,
  type IndiaUsageAction,
} from '../commerce/credits';
import { buildExpense, parseBillText, summarizeCashflow, type ExpenseData } from './expenses';
import { CommerceError, type IndiaStore } from '../commerce/errors';
import { EInvoiceError, createEInvoiceAdapter } from './einvoice';
import { generateWhatsAppCopilot } from './whatsapp';

export const BUSINESS_KINDS = {
  invoice: 'india_invoice',
  customer: 'india_customer',
  udhaar: 'india_udhaar_entry',
  expense: 'india_expense',
  consent: 'india_consent',
  accountingSyncDlq: 'india_accounting_sync_dlq',
  accountingSyncJob: 'india_accounting_sync_job',
  accountingWebhookEvent: 'india_accounting_webhook_event',
} as const;

const AUTH_REQUIRED = 'Authentication required';

const amountLike = z.union([z.number(), z.string()]);
const dateLike = z.string().max(40);

const lineItemSchema = z.object({
  description: z.string().max(300),
  hsn: z.string().max(30).optional(),
  qty: amountLike,
  rate: amountLike,
  gstRate: amountLike.optional(),
});

const copilotSchema = z.object({
  intent: z.enum(['reply', 'product', 'campaign', 'review', 'order_status']),
  message: z.string().max(4000).optional(),
  context: z.unknown().optional(),
  language: z.string().max(30).optional(),
  tone: z.string().max(30).optional(),
  optedIn: z.boolean().optional(),
  campaignId: z.string().max(60).optional(),
});

const createInvoiceSchema = z.object({
  docType: z.enum(['invoice', 'quotation', 'po', 'credit_note', 'debit_note']).optional(),
  invoiceNumber: z.string().max(40).optional(),
  date: dateLike.optional(),
  customerId: z.string().max(80).optional(),
  customerName: z.string().max(120).optional(),
  customerPhone: z.string().max(20).optional(),
  customerGstin: z.string().max(20).optional(),
  customerState: z.string().max(60).optional(),
  sellerName: z.string().max(120).optional(),
  sellerState: z.string().max(60).optional(),
  sellerGstin: z.string().max(20).optional(),
  lineItems: z.array(lineItemSchema).min(1).max(100),
  dueDate: dateLike.optional(),
  notes: z.string().max(1000).optional(),
  status: z.enum(['draft', 'sent', 'paid', 'partial', 'overdue']).optional(),
  interState: z.boolean().optional(),
  originalInvoiceNumber: z.string().max(40).optional(),
  originalInvoiceDate: dateLike.optional(),
  reason: z.string().max(300).optional(),
});

const patchInvoiceSchema = z.object({
  status: z.enum(['draft', 'sent', 'paid', 'partial', 'overdue']).optional(),
  notes: z.string().max(1000).optional(),
  dueDate: dateLike.optional(),
  customerName: z.string().max(120).optional(),
});

const paymentSchema = z.object({
  amount: amountLike,
  method: z.string().max(30).optional(),
  reference: z.string().max(80).optional(),
  date: dateLike.optional(),
});

const customerSchema = z.object({
  name: z.string().max(120),
  phone: z.string().max(20).optional(),
  email: z.string().max(120).optional(),
  gstin: z.string().max(20).optional(),
  state: z.string().max(60).optional(),
  address: z.string().max(300).optional(),
  notes: z.string().max(500).optional(),
});

const udhaarEntrySchema = z.object({
  customerId: z.string().min(1).max(80),
  type: z.enum(['credit', 'payment']),
  amount: amountLike,
  note: z.string().max(300).optional(),
  dueAt: dateLike.optional(),
  date: dateLike.optional(),
});

const reminderSchema = z.object({
  customerId: z.string().min(1).max(80),
  language: z.string().max(30).optional(),
  businessName: z.string().max(120).optional(),
});

const expenseSchema = z.object({
  date: dateLike.optional(),
  vendor: z.string().max(150),
  category: z.string().max(60).optional(),
  amount: amountLike,
  gstAmount: amountLike.optional(),
  cgst: amountLike.optional(),
  sgst: amountLike.optional(),
  igst: amountLike.optional(),
  gstRate: amountLike.optional(),
  interState: z.boolean().optional(),
  buyerState: z.string().max(60).optional(),
  paymentMode: z.string().max(30).optional(),
  note: z.string().max(500).optional(),
  invoiceNumber: z.string().max(40).optional(),
  gstin: z.string().max(20).optional(),
  confidence: amountLike.optional(),
});

const consentSchema = z.object({
  phone: z.string().max(20).optional(),
  customerId: z.string().max(80).optional(),
  channel: z.string().max(20).optional(),
  purpose: z.string().max(30).optional(),
  optedIn: z.boolean(),
  campaignId: z.string().max(60).optional(),
  source: z.string().max(60).optional(),
  note: z.string().max(300).optional(),
});

const fromBillSchema = z.object({
  text: z.string().max(50000).optional(),
  imageBase64: z.string().max(8000000).optional(),
  fileName: z.string().max(200).optional(),
  category: z.string().max(60).optional(),
  paymentMode: z.string().max(30).optional(),
  note: z.string().max(500).optional(),
});

function resolveUserId(req: ServerRequest): string | null {
  const user = req.user;
  if (!user) {
    return null;
  }
  const userId = user._id?.toString() ?? user.id;
  return userId || null;
}

function param(req: ServerRequest, key: string): string {
  const params = req.params as Record<string, string | undefined> | undefined;
  return String(params?.[key] ?? '');
}

function queryValue(req: ServerRequest, key: string): string {
  const query = req.query as Record<string, unknown> | undefined;
  const value = query?.[key];
  return typeof value === 'string' ? value : '';
}

function queryLimit(req: ServerRequest, fallback = 50): number {
  const parsed = Number.parseInt(queryValue(req, 'limit'), 10);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return Math.min(200, Math.max(1, parsed));
}

function recordView(record: IndiaRecordLike): Record<string, unknown> {
  return {
    id: record.id,
    ...(record.data as Record<string, unknown>),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

function toData(value: object): Record<string, unknown> {
  return { ...(value as Record<string, unknown>) };
}

function invoiceFromData(data: Record<string, unknown>): InvoiceData {
  return data as unknown as InvoiceData;
}

function expenseFromData(data: Record<string, unknown>): ExpenseData {
  return data as unknown as ExpenseData;
}

function firstIssue(error: z.ZodError): string {
  return error.issues?.[0]?.message ?? 'Invalid request body';
}

function fail(res: Response, error: unknown, label: string): Response {
  if (error instanceof BusinessValidationError) {
    return res.status(400).json({ error: error.message });
  }
  if (error instanceof CommerceError) {
    return res.status(error.status).json({ error: error.message, ...(error.details ?? {}) });
  }
  logger.error(`[business] Error ${label}`, error);
  return res.status(500).json({ error: `Error ${label}` });
}

function requestIndiaConfig(req: ServerRequest): unknown {
  const config = (req as unknown as { config?: { india?: unknown; config?: { india?: unknown } } })
    .config;
  return config?.india ?? config?.config?.india;
}

/**
 * Express handlers for the SME Business group (WhatsApp copilot, GST billing,
 * udhaar ledger and bill OCR/cashflow). All persistence goes through the
 * injected user-scoped India record store; the LLM and OCR adapters are
 * optional so deterministic behaviour holds without any provider configured.
 */
export function createBusinessHandlers(deps: BusinessHandlerDeps): BusinessHandlers {
  const { store, llm, ocr } = deps;
  const env = deps.env ?? process.env;
  const now = (): Date => deps.now?.() ?? new Date();
  const consentRequired = (() => {
    const raw = env.WHATSAPP_CONSENT_REQUIRED;
    if (typeof raw === 'string' && raw.trim()) {
      return ['1', 'true', 'yes', 'on'].includes(raw.trim().toLowerCase());
    }
    return env.NODE_ENV === 'production';
  })();
  const generateId = (prefix: string): string => deps.generateId?.() ?? `${prefix}-${randomUUID()}`;
  const creditGuard = createIndiaCreditGuard({
    db: store as unknown as IndiaStore,
    env: deps.enforcement?.env,
    config: deps.enforcement?.config,
    resolvePlan: deps.enforcement?.resolvePlan,
    recordUsage: deps.enforcement?.recordUsage,
    now,
  });

  async function chargeFor(
    req: ServerRequest,
    userId: string,
    action: IndiaUsageAction,
    metadata: Record<string, unknown>,
  ): Promise<IndiaCreditCharge | null> {
    return creditGuard.charge({
      userId,
      action,
      metadata,
      config: requestIndiaConfig(req),
    });
  }

  async function commitCharge(
    userId: string,
    action: IndiaUsageAction,
    charge: IndiaCreditCharge | null,
    metadata: Record<string, unknown>,
  ): Promise<void> {
    if (!charge) return;
    await creditGuard.recordUsage({
      userId,
      action,
      credits: charge.credits,
      chargeId: charge.id,
      metadata,
    });
  }

  function gate(req: ServerRequest, res: Response): string | null {
    const userId = resolveUserId(req);
    if (!userId) {
      res.status(401).json({ error: AUTH_REQUIRED });
      return null;
    }
    return userId;
  }

  async function whatsappCopilot(req: ServerRequest, res: Response): Promise<Response> {
    const userId = gate(req, res);
    if (!userId) {
      return res;
    }
    const parsed = copilotSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: firstIssue(parsed.error) });
    }
    const controller = new AbortController();
    res.on('close', () => controller.abort());
    const body = parsed.data;
    const metadata = { intent: body.intent };
    let charge: IndiaCreditCharge | null = null;
    try {
      let consent: {
        optedIn?: boolean;
        source: 'request' | 'store' | 'default';
        recordId?: string;
      } = { source: 'default' };
      if (body.intent === 'campaign') {
        if (typeof body.optedIn === 'boolean') {
          consent = { optedIn: body.optedIn, source: 'request' };
          try {
            const record = await store.createIndiaRecord(userId, BUSINESS_KINDS.consent, {
              channel: 'whatsapp',
              purpose: 'marketing',
              optedIn: body.optedIn,
              campaignId: body.campaignId ?? null,
              customerId:
                body.context && typeof body.context === 'object'
                  ? String((body.context as Record<string, unknown>).customerId ?? '') || null
                  : null,
              phone:
                body.context && typeof body.context === 'object'
                  ? String((body.context as Record<string, unknown>).phone ?? '') || null
                  : null,
              source: 'copilot_request',
              recordedAt: now().toISOString(),
            });
            consent.recordId = record.id;
          } catch {
            // consent persistence is best-effort; the request still carries the explicit flag
          }
        } else {
          const records = await store.listIndiaRecords(userId, BUSINESS_KINDS.consent, {
            limit: 200,
          });
          const match = records.find((record) => {
            const data = record.data ?? {};
            if (String(data.channel ?? 'whatsapp') !== 'whatsapp') return false;
            const purpose = String(data.purpose ?? 'marketing');
            if (purpose !== 'marketing') return false;
            if (body.campaignId && data.campaignId && data.campaignId !== body.campaignId) {
              return false;
            }
            return true;
          });
          if (match) {
            consent = {
              optedIn: match.data.optedIn === true,
              source: 'store',
              recordId: match.id,
            };
          }
        }
      }
      charge = await chargeFor(req, userId, 'whatsapp.copilot', metadata);
      const result = await generateWhatsAppCopilot(
        { ...body, ...(consent.optedIn !== undefined ? { optedIn: consent.optedIn } : {}) },
        { llm, signal: controller.signal, requireOptIn: consentRequired },
      );
      await commitCharge(userId, 'whatsapp.copilot', charge, metadata);
      return res.json({
        ok: true,
        ...result,
        ...(body.intent === 'campaign'
          ? {
              consent: {
                required: consentRequired,
                source: consent.source,
                optedIn: result.optIn.optedIn,
                allowed: result.optIn.allowed,
                ...(consent.recordId ? { recordId: consent.recordId } : {}),
              },
            }
          : {}),
      });
    } catch (error) {
      await creditGuard.refund({
        userId,
        charge,
        reason: error instanceof Error ? error.message : 'action_failed',
      });
      return fail(res, error, 'generating WhatsApp copilot reply');
    }
  }

  async function listInvoices(req: ServerRequest, res: Response): Promise<Response> {
    const userId = gate(req, res);
    if (!userId) {
      return res;
    }
    try {
      const records = await store.listIndiaRecords(userId, BUSINESS_KINDS.invoice, {
        limit: queryLimit(req),
      });
      const docTypeFilter = queryValue(req, 'docType');
      const statusFilter = queryValue(req, 'status');
      const invoices = records
        .map((record) =>
          decorateInvoice(invoiceFromData(record.data), { upiVpa: deps.upiVpa, now: now() }),
        )
        .map((invoice, index) => ({ ...invoice, id: records[index].id }))
        .filter((invoice) => !docTypeFilter || invoice.docType === docTypeFilter)
        .filter((invoice) => !statusFilter || invoice.status === statusFilter);
      return res.json({ invoices });
    } catch (error) {
      return fail(res, error, 'listing invoices');
    }
  }

  async function createInvoice(req: ServerRequest, res: Response): Promise<Response> {
    const userId = gate(req, res);
    if (!userId) {
      return res;
    }
    const parsed = createInvoiceSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: firstIssue(parsed.error) });
    }
    const body = parsed.data;
    let charge: IndiaCreditCharge | null = null;
    try {
      let customerData: Record<string, unknown> = {};
      if (body.customerId) {
        const customer = await store.getIndiaRecord(
          userId,
          BUSINESS_KINDS.customer,
          body.customerId,
        );
        if (!customer) {
          return res.status(404).json({ error: 'Customer not found' });
        }
        customerData = customer.data as Record<string, unknown>;
      }
      const existing = await store.listIndiaRecords(userId, BUSINESS_KINDS.invoice, { limit: 200 });
      const existingNumbers = existing
        .map((record) => String(record.data.invoiceNumber ?? ''))
        .filter(Boolean);
      if (body.invoiceNumber && existingNumbers.includes(body.invoiceNumber.trim())) {
        return res.status(409).json({ error: 'Invoice number already exists' });
      }
      const str = (value: unknown): string | undefined =>
        typeof value === 'string' && value.trim() ? value : undefined;
      let generatedInvoiceNumber: string | undefined;
      if (!body.invoiceNumber && deps.nextInvoiceNumber) {
        generatedInvoiceNumber = await deps.nextInvoiceNumber({
          docType: body.docType ?? 'invoice',
          userId,
          now: now(),
        });
        if (generatedInvoiceNumber && existingNumbers.includes(generatedInvoiceNumber)) {
          return res.status(409).json({ error: 'Invoice number already exists' });
        }
      }
      const input: BuildInvoiceInput = {
        ...body,
        ...(generatedInvoiceNumber ? { invoiceNumber: generatedInvoiceNumber } : {}),
        customerName: body.customerName ?? str(customerData.name),
        customerPhone: body.customerPhone ?? str(customerData.phone),
        customerGstin: body.customerGstin ?? str(customerData.gstin),
        customerState: body.customerState ?? str(customerData.state),
      };
      const invoice = buildInvoice(input, { existingNumbers, now: now() });
      const metadata = { docType: invoice.docType, invoiceNumber: invoice.invoiceNumber };
      charge = await chargeFor(req, userId, 'invoice.create', metadata);
      const record = await store.createIndiaRecord(userId, BUSINESS_KINDS.invoice, toData(invoice));
      await commitCharge(userId, 'invoice.create', charge, metadata);
      const decorated = decorateInvoice(invoice, { upiVpa: deps.upiVpa, now: now() });
      return res.status(201).json({ invoice: { ...decorated, id: record.id } });
    } catch (error) {
      await creditGuard.refund({
        userId,
        charge,
        reason: error instanceof Error ? error.message : 'action_failed',
      });
      return fail(res, error, 'creating invoice');
    }
  }

  async function getInvoice(req: ServerRequest, res: Response): Promise<Response> {
    const userId = gate(req, res);
    if (!userId) {
      return res;
    }
    try {
      const record = await store.getIndiaRecord(userId, BUSINESS_KINDS.invoice, param(req, 'id'));
      if (!record) {
        return res.status(404).json({ error: 'Invoice not found' });
      }
      const decorated = decorateInvoice(invoiceFromData(record.data), {
        upiVpa: deps.upiVpa,
        now: now(),
      });
      return res.json({ invoice: { ...decorated, id: record.id } });
    } catch (error) {
      return fail(res, error, 'loading invoice');
    }
  }

  async function updateInvoice(req: ServerRequest, res: Response): Promise<Response> {
    const userId = gate(req, res);
    if (!userId) {
      return res;
    }
    const parsed = patchInvoiceSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: firstIssue(parsed.error) });
    }
    const body = parsed.data;
    try {
      const record = await store.getIndiaRecord(userId, BUSINESS_KINDS.invoice, param(req, 'id'));
      if (!record) {
        return res.status(404).json({ error: 'Invoice not found' });
      }
      const current = invoiceFromData(record.data);
      const updates: Record<string, unknown> = {};
      if (body.notes !== undefined) {
        updates.notes = body.notes.trim().slice(0, 1000);
      }
      if (body.customerName !== undefined) {
        if (!body.customerName.trim()) {
          return res.status(400).json({ error: 'customerName cannot be empty' });
        }
        updates.customerName = body.customerName.trim().slice(0, 120);
      }
      if (body.dueDate !== undefined) {
        const due = new Date(
          /^\d{4}-\d{2}-\d{2}$/.test(body.dueDate.trim())
            ? `${body.dueDate.trim()}T00:00:00.000Z`
            : body.dueDate.trim(),
        );
        if (Number.isNaN(due.getTime())) {
          return res.status(400).json({ error: 'dueDate must be a valid date' });
        }
        updates.dueDate = due.toISOString().slice(0, 10);
      }
      if (body.status !== undefined) {
        updates.status = body.status;
        if (body.status === 'paid') {
          updates.amountPaid = current.grandTotal;
          updates.balanceDue = 0;
        }
      }
      if (Object.keys(updates).length > 0) {
        await store.updateIndiaRecord(userId, BUSINESS_KINDS.invoice, record.id, updates);
      }
      const merged = { ...(record.data as Record<string, unknown>), ...updates };
      const decorated = decorateInvoice(invoiceFromData(merged), {
        upiVpa: deps.upiVpa,
        now: now(),
      });
      return res.json({ invoice: { ...decorated, id: record.id } });
    } catch (error) {
      return fail(res, error, 'updating invoice');
    }
  }

  async function recordPayment(req: ServerRequest, res: Response): Promise<Response> {
    const userId = gate(req, res);
    if (!userId) {
      return res;
    }
    const parsed = paymentSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: firstIssue(parsed.error) });
    }
    try {
      const record = await store.getIndiaRecord(userId, BUSINESS_KINDS.invoice, param(req, 'id'));
      if (!record) {
        return res.status(404).json({ error: 'Invoice not found' });
      }
      const current = invoiceFromData(record.data);
      const result = applyPayment(current, parsed.data, {
        now: now(),
        id: generateId('pay'),
      });
      const updates = {
        amountPaid: result.invoice.amountPaid,
        balanceDue: result.invoice.balanceDue,
        status: result.invoice.status,
        payments: result.invoice.payments,
      };
      await store.updateIndiaRecord(userId, BUSINESS_KINDS.invoice, record.id, updates);
      const merged = { ...(record.data as Record<string, unknown>), ...updates };
      const decorated = decorateInvoice(invoiceFromData(merged), {
        upiVpa: deps.upiVpa,
        now: now(),
      });
      return res.json({
        invoice: { ...decorated, id: record.id },
        payment: result.payment,
        outstanding: result.outstanding,
        reconciliation: result.reconciliation,
      });
    } catch (error) {
      return fail(res, error, 'recording payment');
    }
  }

  async function exportInvoice(req: ServerRequest, res: Response): Promise<Response> {
    const userId = gate(req, res);
    if (!userId) {
      return res;
    }
    try {
      const record = await store.getIndiaRecord(userId, BUSINESS_KINDS.invoice, param(req, 'id'));
      if (!record) {
        return res.status(404).json({ error: 'Invoice not found' });
      }
      const invoice = decorateInvoice(invoiceFromData(record.data), {
        upiVpa: deps.upiVpa,
        now: now(),
      });
      const format = queryValue(req, 'format').toLowerCase() || 'csv';
      const safeName = String(invoice.invoiceNumber || 'invoice').replace(/[^A-Za-z0-9_-]/g, '_');
      if (format === 'csv') {
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${safeName}.csv"`);
        return res.send(exportInvoiceCsv(invoice));
      }
      if (format === 'xml') {
        const system = queryValue(req, 'system').toLowerCase() === 'zoho' ? 'zoho' : 'tally';
        res.setHeader('Content-Type', 'application/xml; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${safeName}-${system}.xml"`);
        return res.send(exportInvoiceXml(invoice, { system }));
      }
      if (format === 'html') {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Content-Disposition', `inline; filename="${safeName}.html"`);
        return res.send(exportInvoiceHtml(invoice));
      }
      if (format === 'einvoice' || format === 'irp') {
        const exported = buildEInvoiceExport(invoice, { env });
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${safeName}-einvoice.json"`);
        return res.send(JSON.stringify(exported, null, 2));
      }
      return res.status(400).json({ error: 'format must be csv, xml, html or einvoice' });
    } catch (error) {
      return fail(res, error, 'exporting invoice');
    }
  }

  function inDateRange(date: unknown, from: string, to: string): boolean {
    const value = String(date ?? '');
    return (!from || value >= from) && (!to || value <= to);
  }

  async function exportGstCsv(req: ServerRequest, res: Response): Promise<Response> {
    const userId = gate(req, res);
    if (!userId) {
      return res;
    }
    try {
      const from = queryValue(req, 'from');
      const to = queryValue(req, 'to');
      const records = await store.listIndiaRecords(userId, BUSINESS_KINDS.invoice, { limit: 200 });
      const invoices = records
        .map((record) => invoiceFromData(record.data))
        .filter((invoice) => inDateRange(invoice.date, from, to));
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="gstr-summary.csv"');
      return res.send(exportGstrCsv(invoices));
    } catch (error) {
      return fail(res, error, 'exporting GST summary');
    }
  }

  async function loadAccountingData(req: ServerRequest, userId: string) {
    const from = queryValue(req, 'from');
    const to = queryValue(req, 'to');
    const [invoiceRecords, expenseRecords] = await Promise.all([
      store.listIndiaRecords(userId, BUSINESS_KINDS.invoice, { limit: 200 }),
      store.listIndiaRecords(userId, BUSINESS_KINDS.expense, { limit: 200 }),
    ]);
    const invoices = invoiceRecords
      .map((record) => invoiceFromData(record.data))
      .filter((invoice) => inDateRange(invoice.date, from, to));
    const expenses = expenseRecords
      .map((record) => expenseFromData(record.data))
      .filter((expense) => inDateRange(expense.date, from, to));
    return { invoices, expenses };
  }

  async function exportAccountingCsvHandler(req: ServerRequest, res: Response): Promise<Response> {
    const userId = gate(req, res);
    if (!userId) {
      return res;
    }
    try {
      const { invoices, expenses } = await loadAccountingData(req, userId);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="accounting-export.csv"');
      return res.send(exportAccountingCsv({ invoices, expenses }));
    } catch (error) {
      return fail(res, error, 'exporting accounting CSV');
    }
  }

  async function exportGstr1JsonHandler(req: ServerRequest, res: Response): Promise<Response> {
    const userId = gate(req, res);
    if (!userId) {
      return res;
    }
    try {
      const { invoices } = await loadAccountingData(req, userId);
      const payload = buildGstr1Json(invoices, {
        gstin: queryValue(req, 'gstin') || undefined,
        period: queryValue(req, 'period') || undefined,
        sellerState: queryValue(req, 'sellerState') || undefined,
      });
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="gstr1.json"');
      return res.send(JSON.stringify(payload, null, 2));
    } catch (error) {
      return fail(res, error, 'exporting GSTR-1 JSON');
    }
  }

  async function exportGstr3bJsonHandler(req: ServerRequest, res: Response): Promise<Response> {
    const userId = gate(req, res);
    if (!userId) {
      return res;
    }
    try {
      const { invoices, expenses } = await loadAccountingData(req, userId);
      const payload = buildGstr3bSummary(invoices, expenses, {
        gstin: queryValue(req, 'gstin') || undefined,
        period: queryValue(req, 'period') || undefined,
      });
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="gstr3b.json"');
      return res.send(JSON.stringify(payload, null, 2));
    } catch (error) {
      return fail(res, error, 'exporting GSTR-3B summary');
    }
  }

  async function syncInvoiceAccountingHandler(
    req: ServerRequest,
    res: Response,
  ): Promise<Response> {
    const userId = gate(req, res);
    if (!userId) {
      return res;
    }
    try {
      const record = await store.getIndiaRecord(userId, BUSINESS_KINDS.invoice, param(req, 'id'));
      if (!record) {
        return res.status(404).json({ error: 'Invoice not found' });
      }
      const invoice = decorateInvoice(invoiceFromData(record.data), {
        upiVpa: deps.upiVpa,
        now: now(),
      });
      const adapter = createAccountingSyncAdapter({ env });
      if (!adapter.configured) {
        return res.status(503).json({
          error: `Accounting sync (${adapter.provider}) is not configured`,
          code: 'accounting_sync_not_configured',
          provider: adapter.provider,
          missing: adapter.missing,
        });
      }
      const maxAttempts = Number(env.ACCOUNTING_SYNC_MAX_ATTEMPTS);
      const baseDelayMs = Number(env.ACCOUNTING_SYNC_RETRY_DELAY_MS);
      const jobRecord = await store.createIndiaRecord(userId, BUSINESS_KINDS.accountingSyncJob, {
        invoiceId: record.id,
        invoiceNumber: invoice.invoiceNumber,
        provider: adapter.provider,
        state: 'queued',
        attempts: 0,
        invoice,
        createdAt: now().toISOString(),
      });
      try {
        const result = await syncInvoiceWithRetry(adapter, invoice, {
          maxAttempts: Number.isFinite(maxAttempts) && maxAttempts > 0 ? maxAttempts : undefined,
          baseDelayMs: Number.isFinite(baseDelayMs) && baseDelayMs >= 0 ? baseDelayMs : undefined,
        });
        const syncedAt = now().toISOString();
        await store
          .updateIndiaRecord(userId, BUSINESS_KINDS.accountingSyncJob, jobRecord.id, {
            state: 'synced',
            attempts: result.attempts,
            reference: result.reference,
            syncedAt,
          })
          .catch(() => null);
        await store
          .updateIndiaRecord(userId, BUSINESS_KINDS.invoice, record.id, {
            accountingSync: {
              provider: adapter.provider,
              reference: result.reference,
              status: 'synced',
              syncedAt,
              jobId: jobRecord.id,
            },
          })
          .catch(() => null);
        return res.json({ ...result, ok: true, jobId: jobRecord.id });
      } catch (error) {
        if (error instanceof AccountingSyncError) {
          const deadLetteredAt = now().toISOString();
          await store
            .updateIndiaRecord(userId, BUSINESS_KINDS.accountingSyncJob, jobRecord.id, {
              state: 'dead_letter',
              attempts: error.attempts ?? 1,
              error: {
                code: error.code,
                status: error.status,
                message: error.message,
              },
              deadLetteredAt,
            })
            .catch(() => null);
          try {
            await store.createIndiaRecord(userId, BUSINESS_KINDS.accountingSyncDlq, {
              jobId: jobRecord.id,
              invoiceId: record.id,
              invoiceNumber: invoice.invoiceNumber,
              provider: adapter.provider,
              code: error.code,
              status: error.status,
              attempts: error.attempts ?? 1,
              message: error.message,
              deadLetteredAt,
            });
          } catch {
            // Dead-letter persistence is best-effort; the caller still sees the failure.
          }
          return res.status(error.status).json({
            error: error.message,
            code: error.code,
            attempts: error.attempts ?? 1,
            deadLettered: true,
            jobId: jobRecord.id,
          });
        }
        throw error;
      }
    } catch (error) {
      if (error instanceof AccountingSyncError) {
        return res.status(error.status).json({ error: error.message, code: error.code });
      }
      return fail(res, error, 'syncing invoice to accounting');
    }
  }

  async function submitEInvoice(req: ServerRequest, res: Response): Promise<Response> {
    const userId = gate(req, res);
    if (!userId) {
      return res;
    }
    try {
      const record = await store.getIndiaRecord(userId, BUSINESS_KINDS.invoice, param(req, 'id'));
      if (!record) {
        return res.status(404).json({ error: 'Invoice not found' });
      }
      const invoice = decorateInvoice(invoiceFromData(record.data), {
        upiVpa: deps.upiVpa,
        now: now(),
      });
      const adapter = createEInvoiceAdapter({
        env,
        ...(deps.einvoiceSigner ? { signer: deps.einvoiceSigner } : {}),
      });
      if (!adapter.configured) {
        return res.status(503).json({
          error: `E-invoice IRP submission is not configured: missing ${adapter.missing.join(', ')}`,
          code: 'einvoice_not_configured',
          missing: adapter.missing,
        });
      }
      const result = await adapter.submitInvoice(invoice);
      try {
        await store.updateIndiaRecord(userId, BUSINESS_KINDS.invoice, record.id, {
          eInvoice: {
            irn: result.irn,
            ackNo: result.ackNo,
            ackDate: result.ackDate,
            signedQrCode: result.signedQrCode,
            submittedAt: now().toISOString(),
          },
        });
      } catch {
        // IRN is already issued; failing to attach it locally must not hide success.
      }
      return res.json({ ok: true, eInvoice: result });
    } catch (error) {
      if (error instanceof EInvoiceError) {
        return res.status(error.status).json({
          error: error.message,
          code: error.code,
          ...(error.missing ? { missing: error.missing } : {}),
        });
      }
      return fail(res, error, 'submitting e-invoice');
    }
  }

  async function accountingWebhook(req: ServerRequest, res: Response): Promise<Response> {
    const config = resolveAccountingWebhookConfig(env);
    if (!config.configured) {
      return res.status(503).json({
        error: 'Accounting webhook is not configured',
        code: 'accounting_webhook_not_configured',
        missing: config.missing,
      });
    }
    const request = req as ServerRequest & { rawBody?: string };
    const rawBody =
      typeof request.rawBody === 'string'
        ? request.rawBody
        : typeof req.body === 'string'
          ? req.body
          : JSON.stringify(req.body ?? {});
    const headers = (req.headers ?? {}) as Record<string, unknown>;
    const signature =
      headers['x-baanzon-signature'] ?? headers['x-accounting-signature'] ?? undefined;
    if (!verifyAccountingWebhookSignature(rawBody, signature, config.secret)) {
      return res
        .status(401)
        .json({ error: 'Invalid webhook signature', code: 'invalid_signature' });
    }
    let payload: Record<string, unknown> = {};
    try {
      const parsed = JSON.parse(rawBody);
      if (parsed != null && typeof parsed === 'object' && !Array.isArray(parsed)) {
        payload = parsed as Record<string, unknown>;
      }
    } catch {
      payload = {};
    }
    const provider = typeof payload.provider === 'string' ? payload.provider : undefined;
    const eventName =
      typeof payload.event === 'string'
        ? payload.event
        : typeof payload.type === 'string'
          ? payload.type
          : undefined;
    const eventId =
      typeof payload.eventId === 'string' && payload.eventId.trim()
        ? payload.eventId.trim()
        : typeof payload.id === 'string' && payload.id.trim()
          ? payload.id.trim()
          : createHash('sha256').update(rawBody).digest('hex');
    const metadata =
      payload.metadata && typeof payload.metadata === 'object' && !Array.isArray(payload.metadata)
        ? (payload.metadata as Record<string, unknown>)
        : {};
    const userIdRaw = payload.userId ?? metadata.userId;
    const userId = typeof userIdRaw === 'string' && userIdRaw.trim() ? userIdRaw.trim() : null;
    if (!userId) {
      return res.json({
        ok: true,
        received: true,
        provider,
        event: eventName,
        ignored: 'no userId',
      });
    }
    try {
      const prior = await store.listIndiaRecords(userId, BUSINESS_KINDS.accountingWebhookEvent, {
        limit: 20,
        filter: { eventId },
      });
      const existing = prior.find((record) => record.data.eventId === eventId);
      if (existing && existing.data.status !== 'failed') {
        return res.json({
          ok: true,
          received: true,
          duplicate: true,
          provider,
          event: eventName,
        });
      }
      const eventRecord = existing
        ? await store.updateIndiaRecord(
            userId,
            BUSINESS_KINDS.accountingWebhookEvent,
            existing.id,
            { status: 'processing', updatedAt: now().toISOString() },
          )
        : await store.createIndiaRecord(userId, BUSINESS_KINDS.accountingWebhookEvent, {
            eventId,
            provider: provider ?? null,
            event: eventName ?? null,
            status: 'processing',
            createdAt: now().toISOString(),
          });
      try {
        const mutation = await applyAccountingWebhookLedgerMutation({
          userId,
          payload,
          eventName: (eventName ?? '').toLowerCase(),
          eventId,
          provider,
        });
        if (eventRecord) {
          await store.updateIndiaRecord(
            userId,
            BUSINESS_KINDS.accountingWebhookEvent,
            eventRecord.id,
            {
              status: mutation ? 'processed' : 'ignored',
              mutation: mutation ?? null,
              processedAt: now().toISOString(),
            },
          );
        }
        return res.json({
          ok: true,
          received: true,
          provider,
          event: eventName,
          ...(mutation ? { mutation } : { ignored: 'unhandled event' }),
        });
      } catch (mutationError) {
        if (eventRecord) {
          await store
            .updateIndiaRecord(userId, BUSINESS_KINDS.accountingWebhookEvent, eventRecord.id, {
              status: 'failed',
              error:
                mutationError instanceof Error
                  ? mutationError.message.slice(0, 300)
                  : 'mutation_failed',
              updatedAt: now().toISOString(),
            })
            .catch(() => null);
        }
        throw mutationError;
      }
    } catch (error) {
      logger.error('[business] accounting webhook mutation failed', error);
      return res.status(500).json({
        ok: false,
        received: false,
        error: 'Accounting webhook processing failed',
      });
    }
  }

  async function applyAccountingWebhookLedgerMutation(params: {
    userId: string;
    payload: Record<string, unknown>;
    eventName: string;
    eventId: string;
    provider?: string;
  }): Promise<Record<string, unknown> | null> {
    const { userId, payload, eventName, eventId } = params;
    const invoiceId = typeof payload.invoiceId === 'string' ? payload.invoiceId.trim() : '';
    const invoiceNumber =
      typeof payload.invoiceNumber === 'string' ? payload.invoiceNumber.trim() : '';
    let record = invoiceId
      ? await store.getIndiaRecord(userId, BUSINESS_KINDS.invoice, invoiceId)
      : null;
    if (!record && invoiceNumber) {
      const matches = await store.listIndiaRecords(userId, BUSINESS_KINDS.invoice, {
        limit: 5,
        filter: { invoiceNumber },
      });
      record = matches.find((entry) => entry.data.invoiceNumber === invoiceNumber) ?? null;
    }
    if (!record) {
      return null;
    }
    const timestamp = now().toISOString();
    const reference =
      typeof payload.reference === 'string'
        ? payload.reference.trim().slice(0, 120)
        : typeof payload.providerReference === 'string'
          ? payload.providerReference.trim().slice(0, 120)
          : null;
    const isSyncEvent =
      eventName.includes('sync') ||
      eventName === 'invoice.synced' ||
      eventName === 'invoice.updated';
    const isPaymentEvent =
      eventName === 'invoice.paid' ||
      eventName === 'payment.recorded' ||
      eventName === 'invoice.payment' ||
      eventName === 'payment.succeeded';
    if (isSyncEvent) {
      const accountingSync = {
        provider:
          params.provider ?? (typeof payload.provider === 'string' ? payload.provider : null),
        reference,
        status: 'synced',
        syncedAt: timestamp,
        eventId,
      };
      await store.updateIndiaRecord(userId, BUSINESS_KINDS.invoice, record.id, { accountingSync });
      if (typeof payload.jobId === 'string' && payload.jobId.trim()) {
        await store
          .updateIndiaRecord(userId, BUSINESS_KINDS.accountingSyncJob, payload.jobId.trim(), {
            state: 'synced',
            reference,
            syncedAt: timestamp,
          })
          .catch(() => null);
      }
      return {
        invoiceId: record.id,
        invoiceNumber: record.data.invoiceNumber ?? null,
        action: 'sync',
      };
    }
    if (isPaymentEvent) {
      const current = invoiceFromData(record.data);
      if (current.status === 'paid') {
        return {
          invoiceId: record.id,
          invoiceNumber: current.invoiceNumber,
          action: 'already_paid',
        };
      }
      const rawAmount = payload.amount ?? payload.amountInr;
      if (rawAmount !== undefined && rawAmount !== null && rawAmount !== '') {
        const result = applyPayment(
          current,
          {
            amount: rawAmount as number | string,
            method: (typeof payload.method === 'string' ? payload.method : 'upi') as never,
            reference:
              reference ??
              (typeof payload.paymentRef === 'string' ? payload.paymentRef : undefined),
            date: typeof payload.date === 'string' ? payload.date : undefined,
          },
          { now: now(), id: generateId('pay') },
        );
        await store.updateIndiaRecord(userId, BUSINESS_KINDS.invoice, record.id, {
          amountPaid: result.invoice.amountPaid,
          balanceDue: result.invoice.balanceDue,
          status: result.invoice.status,
          payments: result.invoice.payments,
        });
        return {
          invoiceId: record.id,
          invoiceNumber: current.invoiceNumber,
          action: 'payment',
          amount: result.payment.amount,
          outstanding: result.outstanding,
        };
      }
      await store.updateIndiaRecord(userId, BUSINESS_KINDS.invoice, record.id, {
        status: 'paid',
        amountPaid: current.grandTotal,
        balanceDue: 0,
      });
      return { invoiceId: record.id, invoiceNumber: current.invoiceNumber, action: 'paid' };
    }
    return null;
  }

  async function recordConsentHandler(req: ServerRequest, res: Response): Promise<Response> {
    const userId = gate(req, res);
    if (!userId) {
      return res;
    }
    const parsed = consentSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: firstIssue(parsed.error) });
    }
    try {
      const body = parsed.data;
      const record = await store.createIndiaRecord(userId, BUSINESS_KINDS.consent, {
        channel: body.channel?.trim().toLowerCase() || 'whatsapp',
        purpose: body.purpose?.trim().toLowerCase() || 'marketing',
        optedIn: body.optedIn,
        campaignId: body.campaignId?.trim() || null,
        phone: body.phone?.trim() || null,
        customerId: body.customerId?.trim() || null,
        source: body.source?.trim().slice(0, 60) || 'api',
        note: body.note?.trim().slice(0, 300) || '',
        recordedAt: now().toISOString(),
      });
      return res.status(201).json({ consent: recordView(record) });
    } catch (error) {
      return fail(res, error, 'recording consent');
    }
  }

  async function listConsentsHandler(req: ServerRequest, res: Response): Promise<Response> {
    const userId = gate(req, res);
    if (!userId) {
      return res;
    }
    try {
      const records = await store.listIndiaRecords(userId, BUSINESS_KINDS.consent, {
        limit: queryLimit(req),
      });
      return res.json({ consents: records.map(recordView) });
    } catch (error) {
      return fail(res, error, 'listing consents');
    }
  }

  async function getReports(req: ServerRequest, res: Response): Promise<Response> {
    const userId = gate(req, res);
    if (!userId) {
      return res;
    }
    try {
      const records = await store.listIndiaRecords(userId, BUSINESS_KINDS.invoice, { limit: 200 });
      const report = buildBusinessReport(
        records.map((record) => invoiceFromData(record.data)),
        { now: now() },
      );
      return res.json({ report });
    } catch (error) {
      return fail(res, error, 'building reports');
    }
  }

  async function listCustomers(req: ServerRequest, res: Response): Promise<Response> {
    const userId = gate(req, res);
    if (!userId) {
      return res;
    }
    try {
      const records = await store.listIndiaRecords(userId, BUSINESS_KINDS.customer, {
        limit: queryLimit(req),
      });
      return res.json({ customers: records.map(recordView) });
    } catch (error) {
      return fail(res, error, 'listing customers');
    }
  }

  async function createCustomer(req: ServerRequest, res: Response): Promise<Response> {
    const userId = gate(req, res);
    if (!userId) {
      return res;
    }
    const parsed = customerSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: firstIssue(parsed.error) });
    }
    const body = parsed.data;
    try {
      const name = body.name.trim();
      if (!name) {
        return res.status(400).json({ error: 'name is required' });
      }
      const gstin = String(body.gstin ?? '')
        .trim()
        .toUpperCase();
      if (gstin && !isValidGstin(gstin)) {
        return res.status(400).json({ error: 'gstin is not a valid GSTIN' });
      }
      const record = await store.createIndiaRecord(userId, BUSINESS_KINDS.customer, {
        name,
        phone: String(body.phone ?? '')
          .trim()
          .slice(0, 20),
        email: String(body.email ?? '')
          .trim()
          .slice(0, 120),
        gstin,
        state: String(body.state ?? '')
          .trim()
          .slice(0, 60),
        address: String(body.address ?? '')
          .trim()
          .slice(0, 300),
        notes: String(body.notes ?? '')
          .trim()
          .slice(0, 500),
      });
      return res.status(201).json({ customer: recordView(record) });
    } catch (error) {
      return fail(res, error, 'creating customer');
    }
  }

  async function listUdhaar(req: ServerRequest, res: Response): Promise<Response> {
    const userId = gate(req, res);
    if (!userId) {
      return res;
    }
    try {
      const [customerRecords, entryRecords] = await Promise.all([
        store.listIndiaRecords(userId, BUSINESS_KINDS.customer, { limit: 200 }),
        store.listIndiaRecords(userId, BUSINESS_KINDS.udhaar, { limit: 200 }),
      ]);
      const customers = customerRecords.map((record) => ({
        ...(record.data as Record<string, unknown>),
        id: record.id,
      }));
      const entries = entryRecords.map(
        (record) =>
          ({
            ...(record.data as Record<string, unknown>),
            id: record.id,
          }) as unknown as UdhaarEntryData,
      );
      const summary = summarizeUdhaar(customers, entries, { now: now() });
      const businessName = deps.businessName || 'Business';
      const ledgers = summary.ledgers.map((ledger) =>
        ledger.balance > 0
          ? {
              ...ledger,
              upi: buildUpiUri({
                vpa: deps.upiVpa,
                payeeName: businessName,
                amount: ledger.balance,
                note: `Udhaar ${ledger.customerName}`,
              }),
            }
          : ledger,
      );
      return res.json({ ...summary, ledgers });
    } catch (error) {
      return fail(res, error, 'loading udhaar ledger');
    }
  }

  async function createUdhaarEntry(req: ServerRequest, res: Response): Promise<Response> {
    const userId = gate(req, res);
    if (!userId) {
      return res;
    }
    const parsed = udhaarEntrySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: firstIssue(parsed.error) });
    }
    const body = parsed.data;
    try {
      const customer = await store.getIndiaRecord(userId, BUSINESS_KINDS.customer, body.customerId);
      if (!customer) {
        return res.status(404).json({ error: 'Customer not found' });
      }
      const customerLike = {
        ...(customer.data as Record<string, unknown>),
        id: customer.id,
      };
      const existing = await store.listIndiaRecords(userId, BUSINESS_KINDS.udhaar, {
        filter: { customerId: body.customerId },
        limit: 200,
      });
      const existingEntries = existing.map(
        (record) =>
          ({
            ...(record.data as Record<string, unknown>),
            id: record.id,
          }) as unknown as UdhaarEntryData,
      );
      const entryData = buildUdhaarEntry(body, { now: now() });
      if (entryData.type === 'payment') {
        const before = computeLedger(customerLike, existingEntries, { now: now() });
        if (entryData.amount > before.balance + 0.005) {
          return res.status(400).json({
            error: `Payment exceeds outstanding balance of ${before.balance.toFixed(2)}`,
          });
        }
      }
      const record = await store.createIndiaRecord(
        userId,
        BUSINESS_KINDS.udhaar,
        toData(entryData),
      );
      const allEntries = [...existingEntries, { ...entryData, id: record.id }];
      const ledger = computeLedger(customerLike, allEntries, { now: now() });
      return res.status(201).json({ entry: recordView(record), ledger });
    } catch (error) {
      return fail(res, error, 'recording udhaar entry');
    }
  }

  async function generateReminders(req: ServerRequest, res: Response): Promise<Response> {
    const userId = gate(req, res);
    if (!userId) {
      return res;
    }
    const parsed = reminderSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: firstIssue(parsed.error) });
    }
    const body = parsed.data;
    let charge: IndiaCreditCharge | null = null;
    try {
      const customer = await store.getIndiaRecord(userId, BUSINESS_KINDS.customer, body.customerId);
      if (!customer) {
        return res.status(404).json({ error: 'Customer not found' });
      }
      const customerLike = {
        ...(customer.data as Record<string, unknown>),
        id: customer.id,
      };
      const existing = await store.listIndiaRecords(userId, BUSINESS_KINDS.udhaar, {
        filter: { customerId: body.customerId },
        limit: 200,
      });
      const entries = existing.map(
        (record) =>
          ({
            ...(record.data as Record<string, unknown>),
            id: record.id,
          }) as unknown as UdhaarEntryData,
      );
      const ledger = computeLedger(customerLike, entries, { now: now() });
      if (ledger.balance <= 0) {
        return res.status(400).json({ error: 'No outstanding balance for this customer' });
      }
      const metadata = { customerId: body.customerId, language: body.language ?? 'en' };
      charge = await chargeFor(req, userId, 'udhaar.reminder', metadata);
      const businessName = body.businessName?.trim() || deps.businessName || 'Business';
      const upi = buildUpiUri({
        vpa: deps.upiVpa,
        payeeName: businessName,
        amount: ledger.balance,
        note: `Udhaar ${ledger.customerName}`,
      });
      const reminder = buildReminderMessage({
        customerName: ledger.customerName,
        businessName,
        amount: ledger.balance,
        dueDate: ledger.oldestDueDate ?? undefined,
        upiUri: upi.upiUri,
        language: body.language,
      });
      await commitCharge(userId, 'udhaar.reminder', charge, metadata);
      return res.json({
        ok: true,
        reminder: {
          ...reminder,
          customerId: ledger.customerId,
          customerName: ledger.customerName,
          amount: ledger.balance,
          dueDate: ledger.oldestDueDate,
          upi,
        },
      });
    } catch (error) {
      await creditGuard.refund({
        userId,
        charge,
        reason: error instanceof Error ? error.message : 'action_failed',
      });
      return fail(res, error, 'generating payment reminder');
    }
  }

  async function listExpenses(req: ServerRequest, res: Response): Promise<Response> {
    const userId = gate(req, res);
    if (!userId) {
      return res;
    }
    try {
      const records = await store.listIndiaRecords(userId, BUSINESS_KINDS.expense, {
        limit: queryLimit(req),
      });
      const categoryFilter = queryValue(req, 'category').toLowerCase();
      const from = queryValue(req, 'from');
      const to = queryValue(req, 'to');
      const expenses = records
        .map(recordView)
        .filter(
          (expense) =>
            !categoryFilter || String(expense.category ?? '').toLowerCase() === categoryFilter,
        )
        .filter((expense) => !from || String(expense.date ?? '') >= from)
        .filter((expense) => !to || String(expense.date ?? '') <= to);
      return res.json({ expenses });
    } catch (error) {
      return fail(res, error, 'listing expenses');
    }
  }

  async function createExpense(req: ServerRequest, res: Response): Promise<Response> {
    const userId = gate(req, res);
    if (!userId) {
      return res;
    }
    const parsed = expenseSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: firstIssue(parsed.error) });
    }
    try {
      const expense = buildExpense({ ...parsed.data, source: 'manual' }, { now: now() });
      const record = await store.createIndiaRecord(userId, BUSINESS_KINDS.expense, toData(expense));
      return res.status(201).json({ expense: recordView(record) });
    } catch (error) {
      return fail(res, error, 'creating expense');
    }
  }

  async function createExpenseFromBill(req: ServerRequest, res: Response): Promise<Response> {
    const userId = gate(req, res);
    if (!userId) {
      return res;
    }
    const parsed = fromBillSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: firstIssue(parsed.error) });
    }
    const body = parsed.data;
    const metadata = { hasText: Boolean(body.text?.trim()), hasImage: Boolean(body.imageBase64) };
    let charge: IndiaCreditCharge | null = null;
    const refundCharge = async (reason: string) => {
      await creditGuard.refund({ userId, charge, reason });
    };
    try {
      let text = String(body.text ?? '').trim();
      let ocrInfo: { configured: boolean; mode: 'live' | 'mock' | 'unconfigured' } = {
        configured: ocr?.configured ?? false,
        mode: ocr?.mode ?? (env.NODE_ENV === 'production' ? 'unconfigured' : 'mock'),
      };
      if (!text && body.imageBase64 && ocr) {
        charge = await chargeFor(req, userId, 'expense.from_bill', metadata);
        try {
          const extracted = await ocr.extractText({
            imageBase64: body.imageBase64,
            fileName: body.fileName,
          });
          ocrInfo = { configured: extracted.configured, mode: extracted.mode };
          text = extracted.text.trim();
        } catch (error) {
          await refundCharge('ocr_provider_failed');
          logger.error('[business] Error running OCR', error);
          return res.status(502).json({
            error: 'OCR provider failed',
            configured: ocrInfo.configured,
            mode: ocrInfo.mode,
          });
        }
      }
      if (!text) {
        await refundCharge('bill_text_missing');
        if (ocrInfo.mode === 'unconfigured' || env.NODE_ENV === 'production') {
          return res.status(503).json({
            error: 'OCR provider is not configured',
            code: 'ocr_not_configured',
            configured: ocrInfo.configured,
            mode: ocrInfo.mode,
          });
        }
        return res.status(422).json({
          error: 'Bill text is required; provide text or configure OCR',
          configured: ocrInfo.configured,
          mode: ocrInfo.mode,
        });
      }
      const bill = parseBillText(text);
      if (bill.amount === null) {
        await refundCharge('bill_amount_missing');
        return res.status(422).json({
          error: 'Could not detect bill amount',
          parsed: bill,
          ocr: ocrInfo,
        });
      }
      const expense = buildExpense(
        {
          date: bill.date ?? undefined,
          vendor: bill.vendor,
          category: body.category || bill.category,
          amount: bill.amount,
          gstAmount: bill.gstAmount,
          paymentMode: body.paymentMode,
          note: body.note ?? (bill.invoiceNumber ? `Invoice ${bill.invoiceNumber}` : ''),
          source: 'bill_ocr',
          invoiceNumber: bill.invoiceNumber ?? '',
          gstin: bill.gstin ?? '',
          confidence: bill.confidence,
        },
        { now: now() },
      );
      const record = await store.createIndiaRecord(userId, BUSINESS_KINDS.expense, toData(expense));
      await commitCharge(userId, 'expense.from_bill', charge, metadata);
      return res.status(201).json({
        expense: recordView(record),
        parsed: bill,
        ocr: ocrInfo,
      });
    } catch (error) {
      await refundCharge(error instanceof Error ? error.message : 'action_failed');
      return fail(res, error, 'creating expense from bill');
    }
  }

  async function getCashflow(req: ServerRequest, res: Response): Promise<Response> {
    const userId = gate(req, res);
    if (!userId) {
      return res;
    }
    try {
      const parsedMonths = Number.parseInt(queryValue(req, 'months'), 10);
      const months = Number.isFinite(parsedMonths) ? parsedMonths : 6;
      const [invoiceRecords, expenseRecords] = await Promise.all([
        store.listIndiaRecords(userId, BUSINESS_KINDS.invoice, { limit: 200 }),
        store.listIndiaRecords(userId, BUSINESS_KINDS.expense, { limit: 200 }),
      ]);
      const cashflow = summarizeCashflow(
        {
          invoices: invoiceRecords.map((record) => invoiceFromData(record.data)),
          expenses: expenseRecords.map((record) => expenseFromData(record.data)),
        },
        { now: now(), months },
      );
      return res.json({ cashflow });
    } catch (error) {
      return fail(res, error, 'building cashflow summary');
    }
  }

  return {
    whatsappCopilot,
    listInvoices,
    createInvoice,
    getInvoice,
    updateInvoice,
    recordPayment,
    exportInvoice,
    exportGstCsv,
    exportAccountingCsv: exportAccountingCsvHandler,
    exportGstr1Json: exportGstr1JsonHandler,
    exportGstr3bJson: exportGstr3bJsonHandler,
    syncInvoiceAccounting: syncInvoiceAccountingHandler,
    submitEInvoice,
    accountingWebhook,
    recordConsent: recordConsentHandler,
    listConsents: listConsentsHandler,
    getReports,
    listCustomers,
    createCustomer,
    listUdhaar,
    createUdhaarEntry,
    generateReminders,
    listExpenses,
    createExpense,
    createExpenseFromBill,
    getCashflow,
  };
}
