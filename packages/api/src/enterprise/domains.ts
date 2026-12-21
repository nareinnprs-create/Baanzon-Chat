import { randomBytes } from 'node:crypto';
import { resolveTxt } from 'node:dns/promises';
import type {
  CreateDomainVerificationInput,
  DomainVerification,
  SetDomainVerificationResultInput,
} from '@librechat/data-schemas';
import type { Response } from 'express';
import type { ServerRequest } from '~/types/http';
import { buildRequestAuditContext, isPlainObject, resolveCaller } from './shared';

export type DnsTxtResolver = (recordName: string) => Promise<string[][]>;

export interface DomainVerificationOptions {
  txtLabel: string;
  txtPrefix: string;
}

export const DEFAULT_DOMAIN_TXT_LABEL = '_baanzon-challenge';
export const DEFAULT_DOMAIN_TXT_PREFIX = 'baanzon-verification=';

export function createSystemDnsTxtResolver(timeoutMs = 5000): DnsTxtResolver {
  return (recordName: string) =>
    new Promise<string[][]>((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          reject(new Error('DNS lookup timed out'));
        }
      }, timeoutMs);
      resolveTxt(recordName)
        .then((records) => {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            resolve(records);
          }
        })
        .catch((error) => {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            reject(error);
          }
        });
    });
}

export function normalizeDomain(domain: string): string {
  return domain.trim().toLowerCase().replace(/\.$/, '');
}

export function isValidDomain(domain: string): boolean {
  const normalized = normalizeDomain(domain);
  if (!normalized || normalized.length > 253) return false;
  const labels = normalized.split('.');
  if (labels.length < 2) return false;
  return labels.every(
    (label) =>
      label.length >= 1 && label.length <= 63 && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label),
  );
}

export function expectedDnsRecord(
  domain: string,
  token: string,
  options: Partial<DomainVerificationOptions> = {},
): { recordName: string; value: string } {
  const label = options.txtLabel ?? DEFAULT_DOMAIN_TXT_LABEL;
  const prefix = options.txtPrefix ?? DEFAULT_DOMAIN_TXT_PREFIX;
  return {
    recordName: `${label}.${normalizeDomain(domain)}`,
    value: `${prefix}${token}`,
  };
}

export async function verifyDomainTxt(
  resolver: DnsTxtResolver,
  recordName: string,
  expectedValue: string,
): Promise<{ verified: boolean; error?: string; records: string[] }> {
  try {
    const records = await resolver(recordName);
    const flattened = (Array.isArray(records) ? records : [])
      .map((chunks) => (Array.isArray(chunks) ? chunks.join('') : String(chunks ?? '')))
      .map((value) => value.trim());
    const verified = flattened.some((value) => value === expectedValue.trim());
    return {
      verified,
      records: flattened,
      ...(verified ? {} : { error: 'Expected TXT record not found' }),
    };
  } catch (error) {
    return {
      verified: false,
      records: [],
      error: error instanceof Error ? error.message : 'DNS lookup failed',
    };
  }
}

export interface DomainAuditEntry {
  action: 'enterprise.domain_added' | 'enterprise.domain_verified' | 'enterprise.domain_removed';
  actorId: string;
  actorName: string;
  tenantId?: string;
  target: { type: string; id?: string; name?: string };
  metadata?: Record<string, string | number | boolean | null>;
  context?: Record<string, string | undefined>;
}

export interface DomainHandlerDeps {
  listDomains: (tenantId: string | undefined) => Promise<DomainVerification[]>;
  getDomain: (tenantId: string | undefined, id: string) => Promise<DomainVerification | null>;
  findDomain: (tenantId: string | undefined, domain: string) => Promise<DomainVerification | null>;
  createDomain: (
    tenantId: string | undefined,
    input: CreateDomainVerificationInput,
  ) => Promise<DomainVerification>;
  setDomainResult: (
    tenantId: string | undefined,
    id: string,
    result: SetDomainVerificationResultInput,
  ) => Promise<DomainVerification | null>;
  deleteDomain: (tenantId: string | undefined, id: string) => Promise<DomainVerification | null>;
  resolveTxt: DnsTxtResolver;
  txtLabel?: string;
  txtPrefix?: string;
  getOptions?: (req: ServerRequest) => Partial<DomainVerificationOptions>;
  audit?: (entry: DomainAuditEntry) => Promise<void> | void;
  logger?: { error: (...args: unknown[]) => void; warn: (...args: unknown[]) => void };
}

function isDuplicateKey(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: number }).code === 11000;
}

function withDns(domain: DomainVerification, options: Partial<DomainVerificationOptions>) {
  return {
    ...domain,
    dns: expectedDnsRecord(domain.domain, domain.verificationToken, options),
  };
}

export function createDomainHandlers(deps: DomainHandlerDeps) {
  const logger = deps.logger ?? { error: () => undefined, warn: () => undefined };
  const baseOptions: Partial<DomainVerificationOptions> = {
    ...(deps.txtLabel ? { txtLabel: deps.txtLabel } : {}),
    ...(deps.txtPrefix ? { txtPrefix: deps.txtPrefix } : {}),
  };
  const optionsFor = (req: ServerRequest): Partial<DomainVerificationOptions> => ({
    ...baseOptions,
    ...(deps.getOptions?.(req) ?? {}),
  });

  async function emitAudit(
    req: ServerRequest,
    caller: { userId: string; name: string; tenantId?: string },
    entry: Omit<DomainAuditEntry, 'actorId' | 'actorName' | 'tenantId' | 'context'>,
  ) {
    if (!deps.audit) return;
    try {
      await deps.audit({
        ...entry,
        actorId: caller.userId,
        actorName: caller.name,
        tenantId: caller.tenantId,
        context: buildRequestAuditContext(req),
      });
    } catch (err) {
      logger.warn('[enterprise] domain audit failed', err);
    }
  }

  async function listDomains(req: ServerRequest, res: Response) {
    try {
      const caller = resolveCaller(req);
      if (!caller) return res.status(401).json({ error: 'Authentication required' });
      const domains = await deps.listDomains(caller.tenantId);
      const options = optionsFor(req);
      return res.status(200).json({ domains: domains.map((d) => withDns(d, options)) });
    } catch (err) {
      logger.error('[enterprise] list domains error', err);
      return res.status(500).json({ error: 'Failed to list domains' });
    }
  }

  async function addDomain(req: ServerRequest, res: Response) {
    try {
      const caller = resolveCaller(req);
      if (!caller) return res.status(401).json({ error: 'Authentication required' });
      const body = req.body;
      if (!isPlainObject(body)) return res.status(400).json({ error: 'Invalid request body' });
      const rawDomain = typeof body.domain === 'string' ? normalizeDomain(body.domain) : '';
      if (!isValidDomain(rawDomain)) {
        return res.status(400).json({ error: 'A valid domain name is required' });
      }
      const existing = await deps.findDomain(caller.tenantId, rawDomain);
      if (existing) {
        return res.status(409).json({ error: 'Domain is already registered' });
      }
      const verificationToken = randomBytes(16).toString('hex');
      const created = await deps.createDomain(caller.tenantId, {
        domain: rawDomain,
        verificationToken,
        createdBy: caller.userId,
      });
      await emitAudit(req, caller, {
        action: 'enterprise.domain_added',
        target: { type: 'domain', id: created.id, name: created.domain },
      });
      return res.status(201).json({ domain: withDns(created, optionsFor(req)) });
    } catch (err) {
      if (isDuplicateKey(err)) {
        return res.status(409).json({ error: 'Domain is already registered' });
      }
      if (err instanceof Error && /required|invalid/i.test(err.message)) {
        return res.status(400).json({ error: err.message });
      }
      logger.error('[enterprise] add domain error', err);
      return res.status(500).json({ error: 'Failed to add domain' });
    }
  }

  async function verifyDomain(req: ServerRequest, res: Response) {
    try {
      const caller = resolveCaller(req);
      if (!caller) return res.status(401).json({ error: 'Authentication required' });
      const { id } = req.params as { id?: string };
      if (!id) return res.status(400).json({ error: 'Domain id is required' });
      const domain = await deps.getDomain(caller.tenantId, id);
      if (!domain) return res.status(404).json({ error: 'Domain not found' });
      const options = optionsFor(req);
      const expected = expectedDnsRecord(domain.domain, domain.verificationToken, options);
      const result = await verifyDomainTxt(deps.resolveTxt, expected.recordName, expected.value);
      const checkedAt = new Date();
      const updated = await deps.setDomainResult(caller.tenantId, id, {
        verified: result.verified,
        checkedAt,
        error: result.error,
      });
      if (!updated) return res.status(404).json({ error: 'Domain not found' });
      if (result.verified) {
        await emitAudit(req, caller, {
          action: 'enterprise.domain_verified',
          target: { type: 'domain', id: updated.id, name: updated.domain },
        });
      }
      return res.status(200).json({
        domain: withDns(updated, options),
        verified: result.verified,
        expected,
        ...(result.error ? { error: result.error } : {}),
      });
    } catch (err) {
      logger.error('[enterprise] verify domain error', err);
      return res.status(500).json({ error: 'Failed to verify domain' });
    }
  }

  async function removeDomain(req: ServerRequest, res: Response) {
    try {
      const caller = resolveCaller(req);
      if (!caller) return res.status(401).json({ error: 'Authentication required' });
      const { id } = req.params as { id?: string };
      if (!id) return res.status(400).json({ error: 'Domain id is required' });
      const deleted = await deps.deleteDomain(caller.tenantId, id);
      if (!deleted) return res.status(404).json({ error: 'Domain not found' });
      await emitAudit(req, caller, {
        action: 'enterprise.domain_removed',
        target: { type: 'domain', id: deleted.id, name: deleted.domain },
      });
      return res.status(200).json({ domain: withDns(deleted, optionsFor(req)) });
    } catch (err) {
      logger.error('[enterprise] remove domain error', err);
      return res.status(500).json({ error: 'Failed to remove domain' });
    }
  }

  return { listDomains, addDomain, verifyDomain, removeDomain };
}
