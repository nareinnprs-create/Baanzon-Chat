/* eslint-disable no-nested-ternary */
import type { Response } from 'express';
import type { ServerRequest } from '~/types/http';
import { buildRequestAuditContext, isPlainObject, resolveCaller } from './shared';

export type IpAllowlistScope = 'workspace' | 'user';

export interface IpAllowlistPolicy {
  id: string;
  tenantId?: string;
  scope: IpAllowlistScope;
  targetId: string;
  cidrs: string[];
  enabled: boolean;
  updatedBy?: string;
  createdAt?: Date | string;
  updatedAt?: Date | string;
}

export interface UpsertIpAllowlistInput {
  scope: IpAllowlistScope;
  targetId: string;
  cidrs: string[];
  enabled: boolean;
  updatedBy: string;
}

export interface IpAllowlistGlobalConfig {
  enabled?: boolean;
  entries?: string[];
}

export type ParsedIp = { family: 4; value: number } | { family: 6; groups: number[] };

export interface ParsedCidr {
  family: 4 | 6;
  value?: number;
  groups?: number[];
  prefix: number;
  source: string;
}

export interface IpAllowlistEvaluation {
  allowed: boolean;
  configured: boolean;
  source?: 'global' | 'user' | 'workspace';
  policyId?: string;
  reason?: string;
  code?: 'ip_not_allowed' | 'ip_allowlist_invalid' | 'ip_unparseable';
}

function parseIpv4(raw: string): number | null {
  const parts = raw.split('.');
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    if (part.length > 1 && part.startsWith('0')) return null;
    const n = Number(part);
    if (n > 255) return null;
    value = ((value << 8) | n) >>> 0;
  }
  return value >>> 0;
}

function parseIpv6(raw: string): number[] | null {
  if (!raw || raw.includes('%')) return null;
  let input = raw.toLowerCase();
  if (input.startsWith('[') && input.endsWith(']')) {
    input = input.slice(1, -1);
  }
  if (input.includes('.')) {
    const lastColon = input.lastIndexOf(':');
    if (lastColon === -1) return null;
    const tail = parseIpv4(input.slice(lastColon + 1));
    if (tail == null) return null;
    input = `${input.slice(0, lastColon + 1)}${((tail >>> 16) & 0xffff).toString(16)}:${(
      tail & 0xffff
    ).toString(16)}`;
  }
  const doubleColon = input.indexOf('::');
  if (doubleColon !== -1 && input.indexOf('::', doubleColon + 1) !== -1) return null;
  const parseGroups = (part: string): number[] | null => {
    if (part === '') return [];
    const out: number[] = [];
    for (const group of part.split(':')) {
      if (!/^[0-9a-f]{1,4}$/.test(group)) return null;
      out.push(parseInt(group, 16));
    }
    return out;
  };
  if (doubleColon !== -1) {
    const left = parseGroups(input.slice(0, doubleColon));
    const right = parseGroups(input.slice(doubleColon + 2));
    if (!left || !right) return null;
    const missing = 8 - left.length - right.length;
    if (missing < 1) return null;
    return [...left, ...new Array<number>(missing).fill(0), ...right];
  }
  const all = parseGroups(input);
  return all && all.length === 8 ? all : null;
}

/** Parses IPv4/IPv6 (including IPv4-mapped `::ffff:a.b.c.d` and bracketed IPv6). */
export function parseIp(raw: string): ParsedIp | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  if (!value) return null;
  if (value.includes(':')) {
    const groups = parseIpv6(value);
    if (!groups) return null;
    const mapped =
      groups[0] === 0 &&
      groups[1] === 0 &&
      groups[2] === 0 &&
      groups[3] === 0 &&
      groups[4] === 0 &&
      groups[5] === 0xffff;
    if (mapped) {
      return { family: 4, value: ((groups[6] << 16) | groups[7]) >>> 0 };
    }
    return { family: 6, groups };
  }
  const ipv4 = parseIpv4(value);
  return ipv4 == null ? null : { family: 4, value: ipv4 };
}

export function parseCidr(entry: string): ParsedCidr | null {
  if (typeof entry !== 'string') return null;
  const source = entry.trim();
  if (!source || /\s/.test(source)) return null;
  const slash = source.indexOf('/');
  const addressPart = slash === -1 ? source : source.slice(0, slash);
  const prefixPart = slash === -1 ? null : source.slice(slash + 1);
  const ip = parseIp(addressPart);
  if (!ip) return null;
  const isMappedV6 = ip.family === 4 && addressPart.includes(':');
  const maxPrefix = ip.family === 4 && !isMappedV6 ? 32 : 128;
  let prefix = maxPrefix;
  if (prefixPart != null) {
    if (!/^\d{1,3}$/.test(prefixPart)) return null;
    prefix = Number(prefixPart);
    if (prefix < 0 || prefix > maxPrefix) return null;
  }
  if (isMappedV6) {
    // IPv4-mapped IPv6 CIDR (e.g. ::ffff:10.0.0.0/104) normalizes to IPv4 /8.
    if (prefix < 96) return null;
    return { family: 4, value: ip.value, prefix: prefix - 96, source };
  }
  return ip.family === 4
    ? { family: 4, value: ip.value, prefix, source }
    : { family: 6, groups: ip.groups, prefix, source };
}

export function ipMatchesCidr(ip: ParsedIp, cidr: ParsedCidr): boolean {
  if (ip.family !== cidr.family) return false;
  if (ip.family === 4 && cidr.family === 4) {
    if (cidr.prefix === 0) return true;
    const mask = cidr.prefix === 32 ? 0xffffffff : ~((1 << (32 - cidr.prefix)) - 1) >>> 0;
    return (ip.value & mask) >>> 0 === (cidr.value! & mask) >>> 0;
  }
  if (ip.family === 6 && cidr.family === 6) {
    const fullGroups = Math.floor(cidr.prefix / 16);
    const remainingBits = cidr.prefix % 16;
    for (let i = 0; i < fullGroups; i += 1) {
      if (ip.groups[i] !== cidr.groups![i]) return false;
    }
    if (remainingBits > 0) {
      const mask = (0xffff << (16 - remainingBits)) & 0xffff;
      if ((ip.groups[fullGroups] & mask) !== (cidr.groups![fullGroups] & mask)) return false;
    }
    return true;
  }
  return false;
}

/** True only when `ip` parses and matches at least one valid entry. Empty/invalid lists deny. */
export function isIpAllowed(ip: string, entries: string[]): boolean {
  const parsed = parseIp(ip);
  if (!parsed || !Array.isArray(entries) || entries.length === 0) return false;
  for (const entry of entries) {
    const cidr = parseCidr(entry);
    if (cidr && ipMatchesCidr(parsed, cidr)) return true;
  }
  return false;
}

export function parseAllowlistText(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === 'string');
  }
  if (typeof value === 'string') {
    return value.split(/[\s,]+/);
  }
  return [];
}

export function normalizeAllowlistEntries(value: unknown): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of parseAllowlistText(value)) {
    const entry = raw.trim();
    if (!entry) continue;
    const key = entry.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(entry);
  }
  return out;
}

export function validateAllowlistEntries(
  entries: string[],
): { ok: true } | { ok: false; invalid: string[] } {
  const invalid = entries.filter((entry) => parseCidr(entry) == null);
  return invalid.length > 0 ? { ok: false, invalid } : { ok: true };
}

/**
 * Precedence: enabled user policy for this user > enabled workspace policy for
 * the user's tenant > global env/config entries. No applicable rule = allowed.
 * Once a rule applies it fails closed on unparseable IPs, empty lists and
 * invalid CIDRs.
 */
export function evaluateIpAllowlist(context: {
  ip: string;
  userId?: string;
  tenantId?: string;
  globalEntries?: string[];
  policies?: IpAllowlistPolicy[];
}): IpAllowlistEvaluation {
  const policies = (context.policies ?? []).filter((policy) => policy.enabled !== false);
  const userPolicy = context.userId
    ? policies.find((policy) => policy.scope === 'user' && policy.targetId === context.userId)
    : undefined;
  const workspacePolicy = context.tenantId
    ? policies.find(
        (policy) => policy.scope === 'workspace' && policy.targetId === context.tenantId,
      )
    : undefined;
  const globalEntries = normalizeAllowlistEntries(context.globalEntries ?? []);
  const chosen = userPolicy
    ? { entries: userPolicy.cidrs ?? [], source: 'user' as const, policyId: userPolicy.id }
    : workspacePolicy
      ? {
          entries: workspacePolicy.cidrs ?? [],
          source: 'workspace' as const,
          policyId: workspacePolicy.id,
        }
      : globalEntries.length > 0
        ? { entries: globalEntries, source: 'global' as const, policyId: undefined }
        : null;
  if (!chosen) {
    return { allowed: true, configured: false };
  }
  const base = { configured: true, source: chosen.source, policyId: chosen.policyId };
  if (chosen.entries.length === 0) {
    return { ...base, allowed: false, reason: 'empty_allowlist', code: 'ip_not_allowed' };
  }
  const validation = validateAllowlistEntries(chosen.entries);
  if (!validation.ok) {
    return {
      ...base,
      allowed: false,
      reason: 'invalid_allowlist',
      code: 'ip_allowlist_invalid',
    };
  }
  const parsed = parseIp(context.ip);
  if (!parsed) {
    return { ...base, allowed: false, reason: 'ip_unparseable', code: 'ip_unparseable' };
  }
  const matched = chosen.entries.some((entry) => {
    const cidr = parseCidr(entry);
    return cidr != null && ipMatchesCidr(parsed, cidr);
  });
  return matched
    ? { ...base, allowed: true }
    : { ...base, allowed: false, reason: 'ip_not_allowed', code: 'ip_not_allowed' };
}

export interface RequestLike {
  ip?: string;
  headers?: Record<string, string | string[] | undefined>;
  socket?: { remoteAddress?: string };
  connection?: { remoteAddress?: string };
}

/** Uses Express `req.ip` (trust-proxy aware), then the socket, then x-forwarded-for. */
export function extractRequestIp(req: RequestLike): string {
  if (typeof req.ip === 'string' && req.ip.trim()) return req.ip.trim();
  if (typeof req.socket?.remoteAddress === 'string' && req.socket.remoteAddress) {
    return req.socket.remoteAddress;
  }
  if (typeof req.connection?.remoteAddress === 'string' && req.connection.remoteAddress) {
    return req.connection.remoteAddress;
  }
  const forwarded = req.headers?.['x-forwarded-for'];
  const first = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  if (typeof first === 'string' && first.trim()) return first.split(',')[0].trim();
  return '';
}

export interface IpAllowlistAuditEntry {
  action:
    | 'enterprise.ip_allowlist_updated'
    | 'enterprise.ip_allowlist_deleted'
    | 'enterprise.ip_allowlist_denied'
    | 'enterprise.ip_allowlist_lockout_blocked';
  outcome?: 'success' | 'failure';
  actorId?: string;
  actorName?: string;
  tenantId?: string;
  target: { type: string; id?: string; name?: string };
  metadata?: Record<string, string | number | boolean | null>;
  context?: Record<string, string | undefined>;
}

export interface IpAllowlistHandlerDeps {
  listPolicies: (tenantId: string | undefined) => Promise<IpAllowlistPolicy[]>;
  upsertPolicy: (
    tenantId: string | undefined,
    input: UpsertIpAllowlistInput,
  ) => Promise<IpAllowlistPolicy>;
  deletePolicy: (tenantId: string | undefined, id: string) => Promise<IpAllowlistPolicy | null>;
  getGlobal?: (req: ServerRequest) => IpAllowlistGlobalConfig | undefined;
  isEnforcementEnabled?: (req: ServerRequest) => boolean;
  audit?: (entry: IpAllowlistAuditEntry) => Promise<void> | void;
  logger?: { error: (...args: unknown[]) => void; warn: (...args: unknown[]) => void };
}

function parseScope(value: unknown): IpAllowlistScope | undefined {
  return value === 'workspace' || value === 'user' ? value : undefined;
}

export function createIpAllowlistHandlers(deps: IpAllowlistHandlerDeps) {
  const logger = deps.logger ?? { error: () => undefined, warn: () => undefined };

  async function emitAudit(
    req: ServerRequest,
    caller: { userId: string; name: string; tenantId?: string },
    entry: Omit<IpAllowlistAuditEntry, 'actorId' | 'actorName' | 'tenantId' | 'context'>,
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
      logger.warn('[enterprise] ip allowlist audit failed', err);
    }
  }

  async function listPolicies(req: ServerRequest, res: Response) {
    try {
      const caller = resolveCaller(req);
      if (!caller) return res.status(401).json({ error: 'Authentication required' });
      const policies = await deps.listPolicies(caller.tenantId);
      const globalConfig = deps.getGlobal?.(req) ?? {};
      const entries = normalizeAllowlistEntries(globalConfig.entries ?? []);
      return res.status(200).json({
        policies,
        global: {
          enabled: globalConfig.enabled === true || entries.length > 0,
          entries,
        },
        enforcementEnabled:
          deps.isEnforcementEnabled?.(req) ??
          process.env.ENTERPRISE_IP_ALLOWLIST_ENABLED === 'true',
      });
    } catch (err) {
      logger.error('[enterprise] list ip allowlist error', err);
      return res.status(500).json({ error: 'Failed to list IP allowlist policies' });
    }
  }

  async function upsertPolicy(req: ServerRequest, res: Response) {
    try {
      const caller = resolveCaller(req);
      if (!caller) return res.status(401).json({ error: 'Authentication required' });
      const body = req.body;
      if (!isPlainObject(body)) return res.status(400).json({ error: 'Invalid request body' });
      const scope = parseScope(body.scope);
      if (!scope) return res.status(400).json({ error: 'scope must be "workspace" or "user"' });
      const targetId = typeof body.targetId === 'string' ? body.targetId.trim() : '';
      if (!targetId) return res.status(400).json({ error: 'targetId is required' });
      if (targetId.length > 128) return res.status(400).json({ error: 'targetId is too long' });
      if (body.enabled !== undefined && typeof body.enabled !== 'boolean') {
        return res.status(400).json({ error: 'enabled must be a boolean' });
      }
      const cidrs = normalizeAllowlistEntries(body.cidrs);
      if (cidrs.length > 200) {
        return res.status(400).json({ error: 'At most 200 CIDR entries are allowed' });
      }
      const tooLong = cidrs.filter((entry) => entry.length > 64);
      if (tooLong.length > 0) {
        return res.status(400).json({ error: 'CIDR entries must be 64 characters or fewer' });
      }
      const validation = validateAllowlistEntries(cidrs);
      if (!validation.ok) {
        return res
          .status(400)
          .json({ error: `Invalid IP or CIDR entries: ${validation.invalid.join(', ')}` });
      }
      const enabled = body.enabled !== false;
      if (enabled && cidrs.length === 0) {
        return res
          .status(400)
          .json({ error: 'At least one IP or CIDR is required when the allowlist is enabled' });
      }
      const callerIp = extractRequestIp(req as unknown as RequestLike);
      const targetsCaller =
        (scope === 'user' && targetId === caller.userId) ||
        (scope === 'workspace' && caller.tenantId != null && targetId === caller.tenantId);
      if (enabled && targetsCaller && callerIp) {
        const verdict = evaluateIpAllowlist({
          ip: callerIp,
          userId: scope === 'user' ? caller.userId : undefined,
          tenantId: scope === 'workspace' ? caller.tenantId : undefined,
          policies: [{ id: 'pending', scope, targetId, cidrs, enabled }],
        });
        if (!verdict.allowed) {
          await emitAudit(req, caller, {
            action: 'enterprise.ip_allowlist_lockout_blocked',
            outcome: 'failure',
            target: { type: 'ip_allowlist_policy', name: `${scope}:${targetId}` },
            metadata: { scope, targetId, cidrCount: cidrs.length, callerIp },
          });
          return res.status(409).json({
            error: 'This allowlist would block the current admin session IP',
            code: 'ip_allowlist_lockout',
          });
        }
      }
      const policy = await deps.upsertPolicy(caller.tenantId, {
        scope,
        targetId,
        cidrs,
        enabled,
        updatedBy: caller.userId,
      });
      await emitAudit(req, caller, {
        action: 'enterprise.ip_allowlist_updated',
        target: { type: 'ip_allowlist_policy', id: policy.id, name: `${scope}:${targetId}` },
        metadata: { scope, targetId, cidrCount: cidrs.length, enabled },
      });
      return res.status(200).json({ policy });
    } catch (err) {
      if (err instanceof Error && /must be|required|duplicate/i.test(err.message)) {
        return res.status(400).json({ error: err.message });
      }
      logger.error('[enterprise] upsert ip allowlist error', err);
      return res.status(500).json({ error: 'Failed to save IP allowlist policy' });
    }
  }

  async function deletePolicy(req: ServerRequest, res: Response) {
    try {
      const caller = resolveCaller(req);
      if (!caller) return res.status(401).json({ error: 'Authentication required' });
      const { id } = req.params as { id?: string };
      if (!id) return res.status(400).json({ error: 'Policy id is required' });
      const policy = await deps.deletePolicy(caller.tenantId, id);
      if (!policy) return res.status(404).json({ error: 'IP allowlist policy not found' });
      await emitAudit(req, caller, {
        action: 'enterprise.ip_allowlist_deleted',
        target: {
          type: 'ip_allowlist_policy',
          id: policy.id,
          name: `${policy.scope}:${policy.targetId}`,
        },
      });
      return res.status(200).json({ policy });
    } catch (err) {
      logger.error('[enterprise] delete ip allowlist error', err);
      return res.status(500).json({ error: 'Failed to delete IP allowlist policy' });
    }
  }

  return { listPolicies, upsertPolicy, deletePolicy };
}
