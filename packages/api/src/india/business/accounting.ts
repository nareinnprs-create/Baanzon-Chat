import { exportInvoiceXml, type InvoiceData } from './billing';

export type AccountingSyncProvider = 'tally' | 'zoho';

export class AccountingSyncError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'AccountingSyncError';
    this.status = status;
    this.code = code;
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
