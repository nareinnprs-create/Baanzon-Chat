import type { EInvoiceSigner } from './types';
import { signHmacPayload, verifyHmacSignature } from './signature';
import { buildEInvoiceExport, type InvoiceData } from './billing';

/**
 * E-invoice IRP submission seam.
 *
 * Live IRP/GSP credentials and a real DSC/EVC signing service are deployment
 * concerns. This module never fabricates an IRN or signature: without an
 * endpoint, credentials, GSTIN and signing hook it throws 503 so callers fail
 * closed. A signing hook can be injected (or an HMAC key configured for
 * non-production/tests); production should inject the certified signing client.
 */

export const IRP_ENDPOINT = 'IRP_ENDPOINT';
export const IRP_CLIENT_ID = 'IRP_CLIENT_ID';
export const IRP_CLIENT_SECRET = 'IRP_CLIENT_SECRET';
export const IRP_GSTIN = 'IRP_GSTIN';
export const IRP_API_KEY = 'IRP_API_KEY';
export const IRP_SIGNING_KEY = 'IRP_SIGNING_KEY';

export class EInvoiceError extends Error {
  status: number;
  code: string;
  missing?: string[];
  constructor(status: number, code: string, message: string, missing?: string[]) {
    super(message);
    this.name = 'EInvoiceError';
    this.status = status;
    this.code = code;
    if (missing) {
      this.missing = missing;
    }
  }
}

function envString(env: NodeJS.ProcessEnv, key: string): string {
  const value = env[key];
  return typeof value === 'string' ? value.trim() : '';
}

export interface EInvoiceConfig {
  configured: boolean;
  endpoint: string;
  hasClientId: boolean;
  hasClientSecret: boolean;
  hasApiKey: boolean;
  gstin: string;
  hasSigningKey: boolean;
  missing: string[];
}

export function resolveEInvoiceConfig(
  env: NodeJS.ProcessEnv = process.env,
  options: { sellerGstin?: string; hasSigner?: boolean } = {},
): EInvoiceConfig {
  const endpoint = envString(env, IRP_ENDPOINT);
  const hasClientId = Boolean(envString(env, IRP_CLIENT_ID));
  const hasClientSecret = Boolean(envString(env, IRP_CLIENT_SECRET));
  const hasApiKey = Boolean(envString(env, IRP_API_KEY));
  const gstin = envString(env, IRP_GSTIN) || String(options.sellerGstin ?? '').trim();
  const hasSigningKey = Boolean(envString(env, IRP_SIGNING_KEY));
  const missing: string[] = [];
  if (!endpoint) missing.push(IRP_ENDPOINT);
  if (!hasClientId) missing.push(IRP_CLIENT_ID);
  if (!hasClientSecret && !hasApiKey) missing.push(IRP_CLIENT_SECRET);
  if (!gstin) missing.push(IRP_GSTIN);
  if (!hasSigningKey && options.hasSigner !== true) missing.push(IRP_SIGNING_KEY);
  return {
    configured: missing.length === 0,
    endpoint,
    hasClientId,
    hasClientSecret,
    hasApiKey,
    gstin,
    hasSigningKey,
    missing,
  };
}

export type { EInvoiceSigner } from './types';

export interface EInvoiceSubmissionResult {
  ok: true;
  status: 'submitted';
  irn: string;
  ackNo: string | null;
  ackDate: string | null;
  signedQrCode: string | null;
  signature: string;
  providerStatus: number;
}

export interface EInvoiceAdapter {
  configured: boolean;
  missing: string[];
  submitInvoice(invoice: InvoiceData): Promise<EInvoiceSubmissionResult>;
}

export interface CreateEInvoiceAdapterOptions {
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
  signer?: EInvoiceSigner;
  timeoutMs?: number;
}

export function createEInvoiceAdapter(options: CreateEInvoiceAdapterOptions = {}): EInvoiceAdapter {
  const env = options.env ?? process.env;
  const doFetch = options.fetchImpl ?? globalThis.fetch;
  return {
    get configured() {
      return resolveEInvoiceConfig(env, { hasSigner: options.signer != null }).configured;
    },
    get missing() {
      return resolveEInvoiceConfig(env, { hasSigner: options.signer != null }).missing;
    },
    async submitInvoice(invoice) {
      const config = resolveEInvoiceConfig(env, {
        sellerGstin: invoice.sellerGstin,
        hasSigner: options.signer != null,
      });
      if (!config.configured) {
        throw new EInvoiceError(
          503,
          'einvoice_not_configured',
          `E-invoice IRP submission is not configured: missing ${config.missing.join(', ')}`,
          config.missing,
        );
      }
      const exported = buildEInvoiceExport(invoice, { env });
      const payload = JSON.stringify(exported.payload);
      const signingKey = envString(env, IRP_SIGNING_KEY);
      const allowHmacInProduction =
        envString(env, 'EINVOICE_ALLOW_HMAC_SIGNER').toLowerCase() === 'true';
      if (
        !options.signer &&
        signingKey &&
        env.NODE_ENV === 'production' &&
        !allowHmacInProduction
      ) {
        throw new EInvoiceError(
          503,
          'einvoice_hmac_signer_forbidden',
          'HMAC e-invoice signing is disabled in production; inject a certified signer or set EINVOICE_ALLOW_HMAC_SIGNER=true',
        );
      }
      const signer: EInvoiceSigner | undefined =
        options.signer ??
        (signingKey ? { sign: (value) => signHmacPayload(value, signingKey) } : undefined);
      if (!signer) {
        throw new EInvoiceError(
          503,
          'einvoice_signing_not_configured',
          'E-invoice signing hook is not configured',
          [IRP_SIGNING_KEY],
        );
      }
      let signature: string;
      try {
        signature = String((await signer.sign(payload)) ?? '').trim();
      } catch {
        throw new EInvoiceError(502, 'einvoice_signing_failed', 'E-invoice signing failed');
      }
      if (!signature) {
        throw new EInvoiceError(
          502,
          'einvoice_signing_failed',
          'E-invoice signer returned no signature',
        );
      }
      if (typeof doFetch !== 'function') {
        throw new EInvoiceError(503, 'einvoice_unavailable', 'fetch is unavailable');
      }
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-IRP-Client-Id': envString(env, IRP_CLIENT_ID),
        'X-IRP-GSTIN': config.gstin,
        Authorization: `Bearer ${envString(env, IRP_API_KEY) || envString(env, IRP_CLIENT_SECRET)}`,
      };
      let response: Response;
      try {
        response = await doFetch(config.endpoint, {
          method: 'POST',
          headers,
          signal: AbortSignal.timeout(options.timeoutMs ?? 15000),
          body: JSON.stringify({ payload, signature }),
        });
      } catch {
        throw new EInvoiceError(502, 'einvoice_submission_failed', 'E-invoice IRP request failed');
      }
      if (!response.ok) {
        throw new EInvoiceError(
          502,
          'einvoice_submission_failed',
          `E-invoice IRP submission failed (${response.status})`,
        );
      }
      let payloadResponse: Record<string, unknown> = {};
      try {
        const parsed = (await response.json()) as unknown;
        if (parsed != null && typeof parsed === 'object' && !Array.isArray(parsed)) {
          payloadResponse = parsed as Record<string, unknown>;
        }
      } catch {
        throw new EInvoiceError(502, 'einvoice_submission_failed', 'Invalid IRP response');
      }
      const pick = (...keys: string[]): string | null => {
        for (const key of keys) {
          const value = payloadResponse[key];
          if (typeof value === 'string' && value.trim()) {
            return value.trim();
          }
        }
        return null;
      };
      const irn = pick('irn', 'Irn', 'IRN');
      if (!irn) {
        throw new EInvoiceError(
          502,
          'einvoice_submission_failed',
          'IRP response did not include an IRN',
        );
      }
      return {
        ok: true,
        status: 'submitted',
        irn,
        ackNo: pick('ackNo', 'AckNo', 'ack_no'),
        ackDate: pick('ackDate', 'AckDt', 'ack_dt'),
        signedQrCode: pick('signedQrCode', 'SignedQRCode', 'signed_qr_code'),
        signature,
        providerStatus: response.status,
      };
    },
  };
}

/** Verifies an HMAC-signed e-invoice payload (the non-production signing fallback). */
export function verifyEInvoiceSignature(
  payload: string,
  signature: unknown,
  secret: string,
): boolean {
  return verifyHmacSignature(payload, signature, secret);
}
