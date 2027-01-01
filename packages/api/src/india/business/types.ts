import type { Response } from 'express';
import type { IndiaCreditUsageRecordInput } from '../commerce/credits';
import type { ServerRequest } from '~/types/http';

export interface EInvoiceSigner {
  /** Signs the serialized payload and returns the signature string. */
  sign(payload: string): Promise<string> | string;
}

export class BusinessValidationError extends Error {
  status = 400;
  constructor(message: string) {
    super(message);
    this.name = 'BusinessValidationError';
  }
}

export interface IndiaRecordLike {
  id: string;
  data: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface IndiaRecordListOptions {
  limit?: number;
  filter?: Record<string, unknown>;
  sort?: 'asc' | 'desc';
}

export interface BusinessStore {
  createIndiaRecord(
    userId: string,
    kind: string,
    data: Record<string, unknown>,
  ): Promise<IndiaRecordLike>;
  listIndiaRecords(
    userId: string,
    kind: string,
    options?: IndiaRecordListOptions,
  ): Promise<IndiaRecordLike[]>;
  getIndiaRecord(userId: string, kind: string, id: string): Promise<IndiaRecordLike | null>;
  updateIndiaRecord(
    userId: string,
    kind: string,
    id: string,
    patch: Record<string, unknown>,
  ): Promise<IndiaRecordLike | null>;
  deleteIndiaRecord(userId: string, kind: string, id: string): Promise<boolean>;
}

export interface BusinessLlm {
  complete(prompt: string, signal?: AbortSignal): Promise<string>;
}

export interface OcrExtractInput {
  imageBase64?: string;
  fileName?: string;
}

export interface OcrExtractResult {
  text: string;
  configured: boolean;
  mode: 'live' | 'mock' | 'unconfigured';
}

export interface OcrAdapter {
  configured: boolean;
  mode: 'live' | 'mock' | 'unconfigured';
  extractText(input: OcrExtractInput): Promise<OcrExtractResult>;
}

export interface BusinessEnforcementDeps {
  env?: NodeJS.ProcessEnv;
  config?: unknown;
  resolvePlan?: (userId: string) => Promise<string | null | undefined>;
  recordUsage?: (input: IndiaCreditUsageRecordInput) => Promise<void> | void;
}

export interface BusinessHandlerDeps {
  store: BusinessStore;
  llm?: BusinessLlm;
  ocr?: OcrAdapter;
  /** Optional certified DSC/EVC signing client for e-invoice IRP submission. */
  einvoiceSigner?: EInvoiceSigner;
  upiVpa?: string;
  businessName?: string;
  enforcement?: BusinessEnforcementDeps;
  /** Atomic seller-wide invoice number allocator; falls back to per-user max when absent. */
  nextInvoiceNumber?: (params: { docType: string; userId: string; now: Date }) => Promise<string>;
  env?: NodeJS.ProcessEnv;
  now?: () => Date;
  generateId?: () => string;
}

export interface BusinessHandlers {
  whatsappCopilot(req: ServerRequest, res: Response): Promise<Response>;
  listInvoices(req: ServerRequest, res: Response): Promise<Response>;
  createInvoice(req: ServerRequest, res: Response): Promise<Response>;
  getInvoice(req: ServerRequest, res: Response): Promise<Response>;
  updateInvoice(req: ServerRequest, res: Response): Promise<Response>;
  recordPayment(req: ServerRequest, res: Response): Promise<Response>;
  exportInvoice(req: ServerRequest, res: Response): Promise<Response>;
  exportGstCsv(req: ServerRequest, res: Response): Promise<Response>;
  exportAccountingCsv(req: ServerRequest, res: Response): Promise<Response>;
  exportGstr1Json(req: ServerRequest, res: Response): Promise<Response>;
  exportGstr3bJson(req: ServerRequest, res: Response): Promise<Response>;
  syncInvoiceAccounting(req: ServerRequest, res: Response): Promise<Response>;
  submitEInvoice(req: ServerRequest, res: Response): Promise<Response>;
  accountingWebhook(req: ServerRequest, res: Response): Promise<Response>;
  recordConsent(req: ServerRequest, res: Response): Promise<Response>;
  listConsents(req: ServerRequest, res: Response): Promise<Response>;
  getReports(req: ServerRequest, res: Response): Promise<Response>;
  listCustomers(req: ServerRequest, res: Response): Promise<Response>;
  createCustomer(req: ServerRequest, res: Response): Promise<Response>;
  listUdhaar(req: ServerRequest, res: Response): Promise<Response>;
  createUdhaarEntry(req: ServerRequest, res: Response): Promise<Response>;
  generateReminders(req: ServerRequest, res: Response): Promise<Response>;
  listExpenses(req: ServerRequest, res: Response): Promise<Response>;
  createExpense(req: ServerRequest, res: Response): Promise<Response>;
  createExpenseFromBill(req: ServerRequest, res: Response): Promise<Response>;
  getCashflow(req: ServerRequest, res: Response): Promise<Response>;
}
