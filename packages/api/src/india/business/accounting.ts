import { exportInvoiceXml, type InvoiceData } from './billing';
import { verifyHmacSignature } from './signature';

export type AccountingSyncProvider = 'tally' | 'zoho';

export class AccountingSyncError extends Error {
  status: number;
  code: string;
  retryable: boolean;
  attempts?: number;
  constructor(status: number, code: string, message: string, retryable?: boolean) {
    super(message);
    this.name = 'AccountingSyncError';
    this.status = status;
    this.code = code;
    this.retryable =
      retryable ??
      (status >= 500 &&
        code !== 'accounting_sync_not_configured' &&
        code !== 'accounting_sync_unavailable');
  }
}

export interface AccountingSyncConfig {
  provider: AccountingSyncProvider;
  configured: boolean;
  url: string;
  hasToken: boolean;
  organizationId: string;
  missing: string[];
}

function envString(env: NodeJS.ProcessEnv, key: string): string {
  const value = env[key];
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * Resolves Tally/Zoho sync config from env. Fail closed: when the provider is
 * set but its URL/token are missing, `configured` stays false with `missing`.
 */
export function resolveAccountingSyncConfig(
  env: NodeJS.ProcessEnv = process.env,
): AccountingSyncConfig {
  const raw = envString(env, 'ACCOUNTING_SYNC_PROVIDER').toLowerCase();
  const provider: AccountingSyncProvider = raw === 'zoho' ? 'zoho' : 'tally';
  const missing: string[] = [];
  if (!raw) missing.push('ACCOUNTING_SYNC_PROVIDER');
  else if (raw !== 'tally' && raw !== 'zoho') missing.push('ACCOUNTING_SYNC_PROVIDER');
  let url = '';
  let hasToken = false;
  let organizationId = '';
  if (provider === 'zoho') {
    const base = envString(env, 'ZOHO_BOOKS_API_URL');
    organizationId = envString(env, 'ZOHO_BOOKS_ORGANIZATION_ID');
    url = base ? `${base.replace(/\/+$/, '')}/invoices` : '';
    hasToken = Boolean(envString(env, 'ZOHO_BOOKS_ACCESS_TOKEN'));
    if (!base) missing.push('ZOHO_BOOKS_API_URL');
    if (!hasToken) missing.push('ZOHO_BOOKS_ACCESS_TOKEN');
    if (!organizationId) missing.push('ZOHO_BOOKS_ORGANIZATION_ID');
  } else {
    url = envString(env, 'TALLY_SYNC_URL');
    hasToken = Boolean(envString(env, 'TALLY_SYNC_TOKEN'));
    if (!url) missing.push('TALLY_SYNC_URL');
  }
  return {
    provider,
    configured: missing.length === 0,
    url,
    hasToken,
    organizationId,
    missing,
  };
}

export interface AccountingSyncAdapter {
  provider: AccountingSyncProvider;
  configured: boolean;
  missing: string[];
  syncInvoice(invoice: InvoiceData): Promise<{
    ok: true;
    provider: AccountingSyncProvider;
    reference: string | null;
    status: number;
  }>;
}

/**
 * Env-gated Tally/Zoho invoice push. Unconfigured or misconfigured deployments
 * throw 503 (fail closed); provider failures throw 502.
 */
export function createAccountingSyncAdapter(
  options: {
    env?: NodeJS.ProcessEnv;
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
  } = {},
): AccountingSyncAdapter {
  const env = options.env ?? process.env;
  const config = resolveAccountingSyncConfig(env);
  const doFetch = options.fetchImpl ?? globalThis.fetch;
  return {
    provider: config.provider,
    configured: config.configured,
    missing: config.missing,
    async syncInvoice(invoice) {
      if (!config.configured) {
        throw new AccountingSyncError(
          503,
          'accounting_sync_not_configured',
          `Accounting sync (${config.provider}) is not configured: missing ${config.missing.join(', ')}`,
        );
      }
      if (typeof doFetch !== 'function') {
        throw new AccountingSyncError(503, 'accounting_sync_unavailable', 'fetch is unavailable');
      }
      const headers: Record<string, string> = {};
      let body: string;
      if (config.provider === 'zoho') {
        headers['Content-Type'] = 'application/json';
        headers.Authorization = `Zoho-oauthtoken ${envString(env, 'ZOHO_BOOKS_ACCESS_TOKEN')}`;
        headers['X-Zoho-Organization-Id'] = config.organizationId;
        body = JSON.stringify({
          invoice_number: invoice.invoiceNumber,
          date: invoice.date,
          due_date: invoice.dueDate,
          customer_name: invoice.customerName,
          customer_gstin: invoice.customerGstin,
          place_of_supply: invoice.customerState,
          line_items: (invoice.lineItems ?? []).map((item) => ({
            description: item.description,
            hsn_or_sac: item.hsn,
            quantity: item.qty,
            rate: item.rate,
            gst_rate: item.gstRate,
            taxable_amount: item.taxable,
            item_total: item.total,
          })),
          sub_total: invoice.subtotal,
          cgst: invoice.cgst,
          sgst: invoice.sgst,
          igst: invoice.igst,
          total: invoice.grandTotal,
        });
      } else {
        headers['Content-Type'] = 'application/xml';
        const token = envString(env, 'TALLY_SYNC_TOKEN');
        if (token) headers.Authorization = `Bearer ${token}`;
        body = exportInvoiceXml(invoice, { system: 'tally' });
      }
      let response: Response;
      try {
        response = await doFetch(config.url, {
          method: 'POST',
          headers,
          signal: AbortSignal.timeout(options.timeoutMs ?? 15000),
          body,
        });
      } catch {
        throw new AccountingSyncError(
          502,
          'accounting_sync_failed',
          `Accounting sync (${config.provider}) request failed`,
        );
      }
      if (!response.ok) {
        throw new AccountingSyncError(
          502,
          'accounting_sync_failed',
          `Accounting sync (${config.provider}) failed (${response.status})`,
        );
      }
      let reference: string | null = null;
      try {
        const payload = (await response.json()) as Record<string, unknown>;
        const candidate =
          payload?.invoice_id ??
          payload?.invoice_number ??
          payload?.reference ??
          payload?.TALLYMESSAGE;
        if (typeof candidate === 'string' && candidate.trim()) reference = candidate.trim();
      } catch {
        // Tally often returns XML/text; reference is optional.
      }
      return { ok: true, provider: config.provider, reference, status: response.status };
    },
  };
}

export interface AccountingSyncRetryOptions {
  maxAttempts?: number;
  baseDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

function clampAttempts(value: number | undefined): number {
  if (value == null || !Number.isFinite(value) || value <= 0) {
    return 3;
  }
  return Math.min(10, Math.max(1, Math.floor(value)));
}

function defaultSleep(ms: number): Promise<void> {
  if (ms <= 0) {
    return Promise.resolve();
  }
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Retries a transient accounting sync failure with bounded exponential backoff.
 * Unconfigured/unavailable failures are not retried; the last error is rethrown
 * with `attempts` set so the handler can record a dead letter.
 */
export async function syncInvoiceWithRetry(
  adapter: Pick<AccountingSyncAdapter, 'syncInvoice'>,
  invoice: InvoiceData,
  options: AccountingSyncRetryOptions = {},
): Promise<{
  ok: true;
  provider: AccountingSyncProvider;
  reference: string | null;
  status: number;
  attempts: number;
}> {
  const maxAttempts = clampAttempts(options.maxAttempts);
  const baseDelayMs =
    options.baseDelayMs != null && Number.isFinite(options.baseDelayMs) && options.baseDelayMs >= 0
      ? Math.floor(options.baseDelayMs)
      : 100;
  const sleep = options.sleep ?? defaultSleep;
  let attempt = 0;
  for (;;) {
    attempt += 1;
    try {
      const result = await adapter.syncInvoice(invoice);
      return { ...result, attempts: attempt };
    } catch (error) {
      const retryable = error instanceof AccountingSyncError ? error.retryable : true;
      if (!retryable || attempt >= maxAttempts) {
        if (error instanceof AccountingSyncError) {
          error.attempts = attempt;
        }
        throw error;
      }
      await sleep(baseDelayMs * 2 ** (attempt - 1));
    }
  }
}

export interface AccountingSyncDeadLetter {
  id: string;
  invoiceNumber: string;
  provider: AccountingSyncProvider;
  code: string;
  status: number;
  attempts: number;
  message: string;
  deadLetteredAt: string;
}

export interface AccountingSyncQueueJob {
  id: string;
  invoice: InvoiceData;
  attempts: number;
  state: 'queued' | 'synced' | 'dead_letter';
  reference?: string | null;
  error?: { code: string; status: number; message: string };
}

export interface AccountingSyncQueue {
  enqueue(invoice: InvoiceData): AccountingSyncQueueJob;
  processNext(): Promise<
    | { status: 'empty' }
    | { status: 'synced'; job: AccountingSyncQueueJob }
    | { status: 'dead_letter'; job: AccountingSyncQueueJob; deadLetter: AccountingSyncDeadLetter }
  >;
  pending(): AccountingSyncQueueJob[];
  deadLetters(): AccountingSyncDeadLetter[];
}

/**
 * Bounded in-process retry queue with a dead-letter list. Durable queueing
 * across restarts is an operator/external concern; this seam keeps failed jobs
 * inspectable and retryable within the process.
 */
export function createAccountingSyncQueue(options: {
  adapter: Pick<AccountingSyncAdapter, 'provider' | 'syncInvoice'>;
  maxAttempts?: number;
  baseDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
  maxDeadLetters?: number;
  now?: () => Date;
  generateId?: () => string;
}): AccountingSyncQueue {
  const pendingJobs: AccountingSyncQueueJob[] = [];
  const deadLetterJobs: AccountingSyncDeadLetter[] = [];
  const maxDeadLetters = Math.max(1, Math.min(1000, Math.floor(options.maxDeadLetters ?? 100)));
  const now = options.now ?? (() => new Date());
  let sequence = 0;
  const nextId = () => options.generateId?.() ?? `acct-${now().getTime()}-${++sequence}`;

  return {
    enqueue(invoice) {
      const job: AccountingSyncQueueJob = {
        id: nextId(),
        invoice,
        attempts: 0,
        state: 'queued',
      };
      pendingJobs.push(job);
      return job;
    },
    pending() {
      return pendingJobs.filter((job) => job.state === 'queued');
    },
    deadLetters() {
      return [...deadLetterJobs];
    },
    async processNext() {
      const job = pendingJobs.find((entry) => entry.state === 'queued');
      if (!job) {
        return { status: 'empty' };
      }
      try {
        const result = await syncInvoiceWithRetry(options.adapter, job.invoice, {
          maxAttempts: options.maxAttempts,
          baseDelayMs: options.baseDelayMs,
          sleep: options.sleep,
        });
        job.attempts = result.attempts;
        job.state = 'synced';
        job.reference = result.reference;
        return { status: 'synced', job };
      } catch (error) {
        const syncError =
          error instanceof AccountingSyncError
            ? error
            : new AccountingSyncError(502, 'accounting_sync_failed', 'Accounting sync failed');
        job.attempts = syncError.attempts ?? 1;
        job.state = 'dead_letter';
        job.error = {
          code: syncError.code,
          status: syncError.status,
          message: syncError.message,
        };
        const deadLetter: AccountingSyncDeadLetter = {
          id: job.id,
          invoiceNumber: job.invoice.invoiceNumber,
          provider: options.adapter.provider,
          code: syncError.code,
          status: syncError.status,
          attempts: job.attempts,
          message: syncError.message,
          deadLetteredAt: now().toISOString(),
        };
        deadLetterJobs.push(deadLetter);
        if (deadLetterJobs.length > maxDeadLetters) {
          deadLetterJobs.splice(0, deadLetterJobs.length - maxDeadLetters);
        }
        return { status: 'dead_letter', job, deadLetter };
      }
    },
  };
}

export interface AccountingWebhookConfig {
  configured: boolean;
  secret: string;
  missing: string[];
}

export function resolveAccountingWebhookConfig(
  env: NodeJS.ProcessEnv = process.env,
): AccountingWebhookConfig {
  const secret = envString(env, 'ACCOUNTING_WEBHOOK_SECRET');
  return {
    configured: Boolean(secret),
    secret,
    missing: secret ? [] : ['ACCOUNTING_WEBHOOK_SECRET'],
  };
}

export function verifyAccountingWebhookSignature(
  rawBody: string,
  signature: unknown,
  secret: string,
): boolean {
  return verifyHmacSignature(rawBody, signature, secret);
}
