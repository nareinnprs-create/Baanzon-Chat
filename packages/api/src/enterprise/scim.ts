import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type {
  ScimFilter,
  ScimGroupInput,
  ScimGroupRecord,
  ScimUserInput,
  ScimUserRecord,
} from '@librechat/data-schemas';
import type { NextFunction, Response } from 'express';
import type { ServerRequest } from '~/types/http';
import { buildRequestAuditContext, isPlainObject } from './shared';

export const SCIM_CONTENT_TYPE = 'application/scim+json';
export const SCIM_ERROR_SCHEMA = 'urn:ietf:params:scim:api:messages:2.0:Error';
export const SCIM_LIST_SCHEMA = 'urn:ietf:params:scim:api:messages:2.0:ListResponse';
export const SCIM_PATCH_SCHEMA = 'urn:ietf:params:scim:api:messages:2.0:PatchOp';
export const SCIM_USER_SCHEMA = 'urn:ietf:params:scim:schemas:core:2.0:User';
export const SCIM_GROUP_SCHEMA = 'urn:ietf:params:scim:schemas:core:2.0:Group';
export const SCIM_SERVICE_PROVIDER_SCHEMA =
  'urn:ietf:params:scim:schemas:core:2.0:ServiceProviderConfig';

const MAX_SCIM_COUNT = 200;
const DEFAULT_SCIM_COUNT = 100;

export interface ScimRequest extends ServerRequest {
  scimTenantId?: string;
  scimTokenId?: string;
  scimAuthType?: 'static' | 'token';
}

export interface ScimTokenLookup {
  id: string;
  tenantId?: string;
  name?: string;
  revokedAt?: Date;
  expiresAt?: Date;
}

export function hashScimToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function generateScimToken(): { token: string; tokenHash: string; tokenPrefix: string } {
  const token = `scim_${randomBytes(32).toString('hex')}`;
  return {
    token,
    tokenHash: hashScimToken(token),
    tokenPrefix: token.slice(0, 12),
  };
}

function safeEqualHex(a: string, b: string): boolean {
  const left = Buffer.from(a, 'utf8');
  const right = Buffer.from(b, 'utf8');
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export interface ScimAuthDeps {
  findScimTokenByHash: (hash: string) => Promise<ScimTokenLookup | null>;
  touchScimToken?: (id: string) => Promise<void>;
  staticTokens?: string[];
  getStaticTokens?: (req: ScimRequest) => string[];
  defaultTenantId?: string;
  getDefaultTenantId?: (req: ScimRequest) => string | undefined;
  isEnabled?: (req: ScimRequest) => boolean;
  logger?: { warn: (...args: unknown[]) => void };
}

function scimErrorBody(status: number, detail: string, scimType?: string) {
  return {
    schemas: [SCIM_ERROR_SCHEMA],
    status: String(status),
    ...(scimType ? { scimType } : {}),
    detail,
  };
}

export function sendScimError(
  res: Response,
  status: number,
  detail: string,
  scimType?: string,
): Response {
  res.setHeader('Content-Type', SCIM_CONTENT_TYPE);
  return res.status(status).json(scimErrorBody(status, detail, scimType));
}

export function createScimAuthMiddleware(deps: ScimAuthDeps) {
  return async function scimAuth(req: ScimRequest, res: Response, next: NextFunction) {
    try {
      if (deps.isEnabled && !deps.isEnabled(req)) {
        return sendScimError(res, 403, 'SCIM provisioning is disabled');
      }
      const header = req.headers?.authorization;
      const value = Array.isArray(header) ? header[0] : header;
      if (typeof value !== 'string' || !/^Bearer\s+/i.test(value)) {
        res.setHeader('WWW-Authenticate', 'Bearer');
        return sendScimError(res, 401, 'Missing or invalid bearer token');
      }
      const token = value.replace(/^Bearer\s+/i, '').trim();
      if (!token) {
        res.setHeader('WWW-Authenticate', 'Bearer');
        return sendScimError(res, 401, 'Missing or invalid bearer token');
      }
      const hash = hashScimToken(token);
      const staticTokens = [
        ...(deps.staticTokens ?? []),
        ...(deps.getStaticTokens?.(req) ?? []),
      ].filter((t) => typeof t === 'string' && t.trim().length > 0);
      const staticMatch = staticTokens.some((candidate) =>
        safeEqualHex(hash, hashScimToken(candidate.trim())),
      );
      const defaultTenantId = deps.getDefaultTenantId?.(req) ?? deps.defaultTenantId;
      if (staticMatch) {
        req.scimAuthType = 'static';
        req.scimTenantId = defaultTenantId;
        res.locals.scimTenantId = defaultTenantId;
        return next();
      }
      const record = await deps.findScimTokenByHash(hash);
      if (!record || record.revokedAt) {
        res.setHeader('WWW-Authenticate', 'Bearer');
        return sendScimError(res, 401, 'Invalid or revoked bearer token');
      }
      if (record.expiresAt && record.expiresAt.getTime() <= Date.now()) {
        res.setHeader('WWW-Authenticate', 'Bearer');
        return sendScimError(res, 401, 'Expired bearer token');
      }
      req.scimAuthType = 'token';
      req.scimTokenId = record.id;
      req.scimTenantId = record.tenantId ?? defaultTenantId;
      res.locals.scimTenantId = req.scimTenantId;
      res.locals.scimTokenId = record.id;
      if (deps.touchScimToken) {
        deps.touchScimToken(record.id).catch((err) => {
          deps.logger?.warn?.('[scim] failed to update token lastUsedAt', err);
        });
      }
      return next();
    } catch (err) {
      deps.logger?.warn?.('[scim] auth error', err);
      return sendScimError(res, 500, 'Authentication failed');
    }
  };
}

export function parseScimFilter(
  raw: unknown,
): { ok: true; filter?: ScimFilter } | { ok: false; error: string } {
  if (raw == null || raw === '') return { ok: true };
  if (typeof raw !== 'string') return { ok: false, error: 'filter must be a string' };
  const match = /^\s*([A-Za-z][A-Za-z0-9_.]*)\s+(eq|co)\s+"((?:[^"\\]|\\.)*)"\s*$/i.exec(raw);
  if (!match) {
    return { ok: false, error: 'Unsupported filter; expected: attribute eq|co "value"' };
  }
  const [, attribute, operator, encoded] = match;
  const value = encoded.replace(/\\(["\\])/g, '$1');
  return {
    ok: true,
    filter: {
      attribute,
      operator: operator.toLowerCase() as 'eq' | 'co',
      value,
    },
  };
}

function parseScimListQuery(
  query: Record<string, unknown>,
):
  | { ok: true; startIndex: number; count: number; filter?: ScimFilter }
  | { ok: false; error: string } {
  const filter = parseScimFilter(query.filter);
  if (!filter.ok) return filter;
  const rawStart = query.startIndex;
  const rawCount = query.count;
  const startIndex =
    rawStart == null || rawStart === '' ? 1 : Number.parseInt(String(rawStart), 10);
  const count =
    rawCount == null || rawCount === ''
      ? DEFAULT_SCIM_COUNT
      : Number.parseInt(String(rawCount), 10);
  if (!Number.isFinite(startIndex) || startIndex < 1) {
    return { ok: false, error: 'startIndex must be a positive integer' };
  }
  if (!Number.isFinite(count) || count < 0 || count > MAX_SCIM_COUNT) {
    return { ok: false, error: `count must be between 0 and ${MAX_SCIM_COUNT}` };
  }
  return {
    ok: true,
    startIndex: Math.floor(startIndex),
    count: Math.floor(count) || DEFAULT_SCIM_COUNT,
    filter: filter.filter,
  };
}

function getScimBaseUrl(req: ScimRequest): string {
  const baseUrl = req.baseUrl || '';
  const host = typeof req.get === 'function' ? req.get('host') : undefined;
  const protocol = req.protocol || 'http';
  return host ? `${protocol}://${host}${baseUrl}` : baseUrl;
}

function splitName(name?: string): Record<string, string> | undefined {
  if (!name || !name.trim()) return undefined;
  const trimmed = name.trim();
  const parts = trimmed.split(/\s+/);
  if (parts.length === 1) return { formatted: trimmed, givenName: trimmed };
  return {
    formatted: trimmed,
    givenName: parts[0],
    familyName: parts.slice(1).join(' '),
  };
}

export function userToScim(user: ScimUserRecord, baseUrl: string) {
  const name = splitName(user.name);
  return {
    schemas: [SCIM_USER_SCHEMA],
    id: user.id,
    ...(user.externalId ? { externalId: user.externalId } : {}),
    userName: user.userName,
    ...(name ? { name } : {}),
    displayName: user.name ?? user.userName,
    emails: user.email ? [{ value: user.email, type: 'work', primary: true }] : [],
    active: user.active,
    ...(user.role ? { roles: [{ value: user.role, primary: true }] } : {}),
    meta: {
      resourceType: 'User',
      ...(user.createdAt ? { created: user.createdAt } : {}),
      ...(user.updatedAt ? { lastModified: user.updatedAt } : {}),
      location: `${baseUrl}/Users/${user.id}`,
    },
  };
}

function groupToScim(group: ScimGroupRecord, members: ScimUserRecord[], baseUrl: string) {
  return {
    schemas: [SCIM_GROUP_SCHEMA],
    id: group.id,
    ...(group.externalId ? { externalId: group.externalId } : {}),
    displayName: group.displayName,
    ...(group.description ? { description: group.description } : {}),
    members: members.map((member) => ({
      value: member.id,
      display: member.name ?? member.userName,
      type: 'User',
      $ref: `${baseUrl}/Users/${member.id}`,
    })),
    meta: {
      resourceType: 'Group',
      ...(group.createdAt ? { created: group.createdAt } : {}),
      ...(group.updatedAt ? { lastModified: group.updatedAt } : {}),
      location: `${baseUrl}/Groups/${group.id}`,
    },
  };
}

function extractUserName(body: Record<string, unknown>): string | undefined {
  if (typeof body.userName === 'string' && body.userName.trim()) return body.userName.trim();
  const emails = body.emails;
  if (Array.isArray(emails)) {
    const primary = emails.find((e) => isPlainObject(e) && e.primary === true) ?? emails[0];
    if (isPlainObject(primary) && typeof primary.value === 'string') return primary.value.trim();
  }
  return undefined;
}

function extractEmail(body: Record<string, unknown>, userName?: string): string | undefined {
  const emails = body.emails;
  if (Array.isArray(emails)) {
    const primary = emails.find((e) => isPlainObject(e) && e.primary === true) ?? emails[0];
    if (isPlainObject(primary) && typeof primary.value === 'string') {
      return primary.value.trim().toLowerCase();
    }
  }
  if (typeof body.email === 'string' && body.email.trim()) return body.email.trim().toLowerCase();
  if (userName && userName.includes('@')) return userName.toLowerCase();
  return undefined;
}

function extractName(body: Record<string, unknown>): string | undefined {
  const name = body.name;
  if (typeof name === 'string' && name.trim()) return name.trim();
  if (isPlainObject(name)) {
    if (typeof name.formatted === 'string' && name.formatted.trim()) return name.formatted.trim();
    const parts = [name.givenName, name.familyName].filter(
      (p): p is string => typeof p === 'string' && p.trim().length > 0,
    );
    if (parts.length > 0) return parts.join(' ').trim();
  }
  if (typeof body.displayName === 'string' && body.displayName.trim()) {
    return body.displayName.trim();
  }
  return undefined;
}

function extractRole(body: Record<string, unknown>): string | undefined {
  if (typeof body.role === 'string' && body.role.trim()) return body.role.trim();
  const roles = body.roles;
  if (Array.isArray(roles)) {
    const first = roles.find((r) => isPlainObject(r) && typeof r.value === 'string');
    if (isPlainObject(first) && typeof first.value === 'string') return first.value.trim();
  }
  return undefined;
}

function extractMemberIds(body: Record<string, unknown>): string[] | undefined {
  if (!Array.isArray(body.members)) return undefined;
  return body.members
    .map((member) => {
      if (typeof member === 'string') return member;
      if (isPlainObject(member) && typeof member.value === 'string') return member.value;
      return undefined;
    })
    .filter((value): value is string => typeof value === 'string' && value.length > 0);
}

function parseUserCreateBody(
  body: unknown,
  defaultRole?: string,
): { ok: true; input: ScimUserInput } | { ok: false; error: string } {
  if (!isPlainObject(body)) return { ok: false, error: 'Request body must be a JSON object' };
  const userName = extractUserName(body);
  if (!userName) return { ok: false, error: 'userName or emails is required' };
  const email = extractEmail(body, userName);
  if (!email) return { ok: false, error: 'A valid email address is required' };
  const input: ScimUserInput = {
    userName,
    email,
    name: extractName(body) ?? userName,
    active: typeof body.active === 'boolean' ? body.active : true,
  };
  if (typeof body.externalId === 'string' && body.externalId.trim()) {
    input.externalId = body.externalId.trim();
  }
  if (typeof body.username === 'string' && body.username.trim()) {
    input.username = body.username.trim();
  }
  const role = extractRole(body) ?? defaultRole;
  if (role) input.role = role;
  return { ok: true, input };
}

function parseGroupCreateBody(
  body: unknown,
): { ok: true; input: ScimGroupInput } | { ok: false; error: string } {
  if (!isPlainObject(body)) return { ok: false, error: 'Request body must be a JSON object' };
  const displayName = typeof body.displayName === 'string' ? body.displayName.trim() : '';
  if (!displayName) return { ok: false, error: 'displayName is required' };
  const input: ScimGroupInput = {
    displayName,
    ...(typeof body.externalId === 'string' && body.externalId.trim()
      ? { externalId: body.externalId.trim() }
      : {}),
    ...(typeof body.description === 'string' ? { description: body.description } : {}),
  };
  const memberIds = extractMemberIds(body);
  if (memberIds) input.memberIds = memberIds;
  return { ok: true, input };
}

function parsePatchOperations(
  body: unknown,
):
  | { ok: true; operations: Array<{ op: string; path?: string; value?: unknown }> }
  | { ok: false; error: string } {
  if (!isPlainObject(body)) return { ok: false, error: 'Request body must be a JSON object' };
  if (Array.isArray(body.schemas) && !body.schemas.includes(SCIM_PATCH_SCHEMA)) {
    return { ok: false, error: 'schemas must include PatchOp' };
  }
  if (!Array.isArray(body.Operations) || body.Operations.length === 0) {
    return { ok: false, error: 'Operations must be a non-empty array' };
  }
  const operations: Array<{ op: string; path?: string; value?: unknown }> = [];
  for (const raw of body.Operations) {
    if (!isPlainObject(raw)) return { ok: false, error: 'Invalid patch operation' };
    const op = typeof raw.op === 'string' ? raw.op.toLowerCase() : '';
    if (op !== 'add' && op !== 'replace' && op !== 'remove') {
      return { ok: false, error: `Unsupported patch op: ${String(raw.op)}` };
    }
    operations.push({
      op,
      ...(typeof raw.path === 'string' && raw.path.trim() ? { path: raw.path.trim() } : {}),
      value: raw.value,
    });
  }
  return { ok: true, operations };
}

function applyObjectPatch(
  target: Record<string, unknown>,
  value: unknown,
  op: 'add' | 'replace' | 'remove',
) {
  if (!isPlainObject(value)) return;
  for (const [key, val] of Object.entries(value)) {
    if (key === 'schemas') continue;
    if (op === 'remove') {
      delete target[key];
    } else {
      target[key] = val;
    }
  }
}

function normalizePath(path: string): string {
  return path
    .replace(/\[[^\]]*\]/g, '')
    .replace(/^urn:ietf:params:scim:schemas:core:2\.0:(User|Group):/i, '')
    .trim();
}

export function applyUserPatch(
  current: ScimUserRecord,
  body: unknown,
  defaultRole?: string,
): { ok: true; input: Partial<ScimUserInput> } | { ok: false; error: string } {
  const parsed = parsePatchOperations(body);
  if (!parsed.ok) return parsed;
  const state: Record<string, unknown> = {
    userName: current.userName,
    name: current.name,
    displayName: current.name ?? current.userName,
    emails: current.email ? [{ value: current.email, type: 'work', primary: true }] : [],
    active: current.active,
    ...(current.externalId ? { externalId: current.externalId } : {}),
    ...(current.role ? { roles: [{ value: current.role, primary: true }] } : {}),
  };

  for (const operation of parsed.operations) {
    const op = operation.op as 'add' | 'replace' | 'remove';
    if (!operation.path) {
      if (op === 'remove') return { ok: false, error: 'remove requires a path' };
      applyObjectPatch(state, operation.value, op);
      continue;
    }
    const path = normalizePath(operation.path);
    if (path === 'active') {
      if (op === 'remove') state.active = true;
      else if (typeof operation.value === 'boolean') state.active = operation.value;
      else state.active = String(operation.value).toLowerCase() !== 'false';
    } else if (path === 'userName') {
      if (op === 'remove') delete state.userName;
      else if (typeof operation.value === 'string') state.userName = operation.value;
    } else if (path === 'externalId') {
      if (op === 'remove') delete state.externalId;
      else if (typeof operation.value === 'string') state.externalId = operation.value;
    } else if (path === 'displayName') {
      if (op === 'remove') delete state.displayName;
      else if (typeof operation.value === 'string') state.displayName = operation.value;
    } else if (
      path === 'name' ||
      path === 'name.formatted' ||
      path === 'name.givenName' ||
      path === 'name.familyName'
    ) {
      const existing = isPlainObject(state.name) ? { ...state.name } : {};
      if (path === 'name' && isPlainObject(operation.value)) {
        Object.assign(existing, operation.value);
      } else if (path === 'name' && typeof operation.value === 'string') {
        existing.formatted = operation.value;
      } else if (path === 'name.formatted') {
        existing.formatted = operation.value;
      } else if (path === 'name.givenName') {
        existing.givenName = operation.value;
      } else if (path === 'name.familyName') {
        existing.familyName = operation.value;
      }
      state.name = existing;
    } else if (path === 'emails' || path === 'emails.value') {
      if (op === 'remove') {
        state.emails = [];
      } else if (path === 'emails.value' && typeof operation.value === 'string') {
        state.emails = [{ value: operation.value, type: 'work', primary: true }];
      } else if (Array.isArray(operation.value)) {
        state.emails = operation.value;
      } else if (isPlainObject(operation.value) && typeof operation.value.value === 'string') {
        state.emails = [operation.value];
      }
    } else if (path === 'roles') {
      if (op === 'remove') delete state.roles;
      else if (Array.isArray(operation.value)) state.roles = operation.value;
    } else {
      return { ok: false, error: `Unsupported patch path: ${operation.path}` };
    }
  }

  const userName = typeof state.userName === 'string' ? state.userName.trim() : undefined;
  const email = extractEmail(state, userName);
  const name = extractName(state) ?? userName ?? current.userName;
  const role = extractRole(state) ?? current.role ?? defaultRole;
  const input: Partial<ScimUserInput> = {
    ...(userName ? { userName } : {}),
    ...(email ? { email } : {}),
    ...(name ? { name } : {}),
    ...(typeof state.active === 'boolean' ? { active: state.active } : {}),
    ...(typeof state.externalId === 'string' ? { externalId: state.externalId } : {}),
    ...(role ? { role } : {}),
  };
  return { ok: true, input };
}

export function applyGroupPatch(
  current: ScimGroupRecord,
  body: unknown,
): { ok: true; input: Partial<ScimGroupInput> } | { ok: false; error: string } {
  const parsed = parsePatchOperations(body);
  if (!parsed.ok) return parsed;
  const state: Record<string, unknown> = {
    displayName: current.displayName,
    ...(current.description ? { description: current.description } : {}),
    ...(current.externalId ? { externalId: current.externalId } : {}),
    members: current.memberIds.map((id) => ({ value: id })),
  };

  for (const operation of parsed.operations) {
    const op = operation.op as 'add' | 'replace' | 'remove';
    if (!operation.path) {
      if (op === 'remove') return { ok: false, error: 'remove requires a path' };
      applyObjectPatch(state, operation.value, op);
      continue;
    }
    const path = normalizePath(operation.path);
    if (path === 'displayName') {
      if (op === 'remove') delete state.displayName;
      else if (typeof operation.value === 'string') state.displayName = operation.value;
    } else if (path === 'description') {
      if (op === 'remove') delete state.description;
      else if (typeof operation.value === 'string') state.description = operation.value;
    } else if (path === 'externalId') {
      if (op === 'remove') delete state.externalId;
      else if (typeof operation.value === 'string') state.externalId = operation.value;
    } else if (path === 'members') {
      const currentMembers = Array.isArray(state.members)
        ? (state.members as Array<{ value?: string }>)
        : [];
      const incoming = extractMemberIds({ members: operation.value });
      const removeMatch = /\[value\s+eq\s+"([^"]+)"\]/i.exec(operation.path);
      if (op === 'remove') {
        if (removeMatch) {
          const removeId = removeMatch[1];
          state.members = currentMembers.filter((m) => m.value !== removeId);
        } else if (incoming) {
          const removeSet = new Set(incoming);
          state.members = currentMembers.filter((m) => !removeSet.has(m.value ?? ''));
        } else {
          state.members = [];
        }
      } else if (incoming) {
        if (op === 'replace') {
          state.members = incoming.map((value) => ({ value }));
        } else {
          const existing = new Set(currentMembers.map((m) => m.value));
          state.members = [
            ...currentMembers,
            ...incoming.filter((value) => !existing.has(value)).map((value) => ({ value })),
          ];
        }
      }
    } else {
      return { ok: false, error: `Unsupported patch path: ${operation.path}` };
    }
  }

  const displayName =
    typeof state.displayName === 'string' ? state.displayName.trim() : current.displayName;
  if (!displayName) return { ok: false, error: 'displayName is required' };
  const memberIds = Array.isArray(state.members)
    ? state.members
        .map((m) => (isPlainObject(m) && typeof m.value === 'string' ? m.value : undefined))
        .filter((v): v is string => typeof v === 'string' && v.length > 0)
    : current.memberIds;
  return {
    ok: true,
    input: {
      displayName,
      memberIds,
      ...(typeof state.description === 'string' ? { description: state.description } : {}),
      ...(typeof state.externalId === 'string' ? { externalId: state.externalId } : {}),
    },
  };
}

export interface ScimAuditEvent {
  action: string;
  tenantId?: string;
  actorId?: string;
  actorName?: string;
  target: { type: string; id?: string; name?: string };
  metadata?: Record<string, string | number | boolean | null>;
  context?: Record<string, string | undefined>;
  outcome?: 'success' | 'failure' | 'denied' | 'pending';
}

export interface ScimHandlerDeps {
  listUsers: (
    tenantId: string | undefined,
    options: { filter?: ScimFilter; startIndex: number; count: number },
  ) => Promise<{ users: ScimUserRecord[]; total: number }>;
  getUser: (tenantId: string | undefined, id: string) => Promise<ScimUserRecord | null>;
  createUser: (tenantId: string | undefined, input: ScimUserInput) => Promise<ScimUserRecord>;
  updateUser: (
    tenantId: string | undefined,
    id: string,
    input: Partial<ScimUserInput>,
  ) => Promise<ScimUserRecord | null>;
  deleteUser: (tenantId: string | undefined, id: string) => Promise<boolean>;
  listGroups: (
    tenantId: string | undefined,
    options: { filter?: ScimFilter; startIndex: number; count: number },
  ) => Promise<{ groups: ScimGroupRecord[]; total: number }>;
  getGroup: (tenantId: string | undefined, id: string) => Promise<ScimGroupRecord | null>;
  createGroup: (tenantId: string | undefined, input: ScimGroupInput) => Promise<ScimGroupRecord>;
  updateGroup: (
    tenantId: string | undefined,
    id: string,
    input: Partial<ScimGroupInput>,
  ) => Promise<ScimGroupRecord | null>;
  deleteGroup: (tenantId: string | undefined, id: string) => Promise<boolean>;
  resolveGroupMembers: (
    tenantId: string | undefined,
    memberIds: string[],
  ) => Promise<ScimUserRecord[]>;
  defaultRole?: string;
  getDefaultRole?: (req: ScimRequest) => string | undefined;
  audit?: (event: ScimAuditEvent) => Promise<void> | void;
  logger?: { warn: (...args: unknown[]) => void; error: (...args: unknown[]) => void };
}

function getTenant(req: ScimRequest, res: Response): string | undefined {
  return req.scimTenantId ?? (res.locals.scimTenantId as string | undefined);
}

function setScimContentType(res: Response) {
  res.setHeader('Content-Type', SCIM_CONTENT_TYPE);
}

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: number }).code === 11000;
}

function isValidationError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const name = (error as { name?: string }).name;
  return name === 'ValidationError' || name === 'CastError';
}

export function createScimHandlers(deps: ScimHandlerDeps) {
  const logger = deps.logger ?? { warn: () => undefined, error: () => undefined };

  async function emitAudit(req: ScimRequest, event: Omit<ScimAuditEvent, 'tenantId' | 'context'>) {
    if (!deps.audit) return;
    try {
      await deps.audit({
        ...event,
        tenantId: req.scimTenantId,
        context: buildRequestAuditContext(req),
      });
    } catch (err) {
      logger.warn('[scim] audit emission failed', err);
    }
  }

  function handleError(res: Response, error: unknown, context: string): Response {
    if (isDuplicateKeyError(error)) {
      return sendScimError(res, 409, 'Resource already exists', 'uniqueness');
    }
    if (
      isValidationError(error) ||
      (error instanceof Error && /required|invalid/i.test(error.message))
    ) {
      return sendScimError(
        res,
        400,
        error instanceof Error ? error.message : 'Invalid request',
        'invalidValue',
      );
    }
    logger.error(`[scim] ${context} error`, error);
    return sendScimError(res, 500, 'Internal server error');
  }

  async function serviceProviderConfig(req: ScimRequest, res: Response) {
    const baseUrl = getScimBaseUrl(req);
    setScimContentType(res);
    return res.status(200).json({
      schemas: [SCIM_SERVICE_PROVIDER_SCHEMA],
      patch: { supported: true },
      bulk: { supported: false, maxOperations: 0, maxPayloadSize: 0 },
      filter: { supported: true, maxResults: MAX_SCIM_COUNT },
      changePassword: { supported: false },
      sort: { supported: false },
      etag: { supported: false },
      authenticationSchemes: [
        {
          type: 'oauthbearertoken',
          name: 'Bearer Token',
          description: 'SCIM provisioning bearer token',
          primary: true,
        },
      ],
      meta: {
        resourceType: 'ServiceProviderConfig',
        location: `${baseUrl}/ServiceProviderConfig`,
      },
    });
  }

  async function listUsers(req: ScimRequest, res: Response) {
    try {
      const parsed = parseScimListQuery(req.query as Record<string, unknown>);
      if (!parsed.ok) return sendScimError(res, 400, parsed.error, 'invalidFilter');
      const tenantId = getTenant(req, res);
      const { users, total } = await deps.listUsers(tenantId, {
        filter: parsed.filter,
        startIndex: parsed.startIndex,
        count: parsed.count,
      });
      const baseUrl = getScimBaseUrl(req);
      setScimContentType(res);
      return res.status(200).json({
        schemas: [SCIM_LIST_SCHEMA],
        totalResults: total,
        startIndex: parsed.startIndex,
        itemsPerPage: users.length,
        Resources: users.map((u) => userToScim(u, baseUrl)),
      });
    } catch (error) {
      return handleError(res, error, 'listUsers');
    }
  }

  async function getUser(req: ScimRequest, res: Response) {
    try {
      const tenantId = getTenant(req, res);
      const { id } = req.params as { id?: string };
      if (!id) return sendScimError(res, 400, 'User id is required');
      const user = await deps.getUser(tenantId, id);
      if (!user) return sendScimError(res, 404, 'User not found');
      setScimContentType(res);
      return res.status(200).json(userToScim(user, getScimBaseUrl(req)));
    } catch (error) {
      return handleError(res, error, 'getUser');
    }
  }

  async function createUser(req: ScimRequest, res: Response) {
    try {
      const parsed = parseUserCreateBody(req.body, deps.getDefaultRole?.(req) ?? deps.defaultRole);
      if (!parsed.ok) return sendScimError(res, 400, parsed.error, 'invalidValue');
      const tenantId = getTenant(req, res);
      const created = await deps.createUser(tenantId, parsed.input);
      await emitAudit(req, {
        action: 'enterprise.scim_user_provisioned',
        target: { type: 'user', id: created.id, name: created.userName },
        metadata: { externalId: created.externalId ?? null, active: created.active },
      });
      setScimContentType(res);
      res.setHeader('Location', `${getScimBaseUrl(req)}/Users/${created.id}`);
      return res.status(201).json(userToScim(created, getScimBaseUrl(req)));
    } catch (error) {
      return handleError(res, error, 'createUser');
    }
  }

  async function patchUser(req: ScimRequest, res: Response) {
    try {
      const tenantId = getTenant(req, res);
      const { id } = req.params as { id?: string };
      if (!id) return sendScimError(res, 400, 'User id is required');
      const existing = await deps.getUser(tenantId, id);
      if (!existing) return sendScimError(res, 404, 'User not found');
      const patched = applyUserPatch(
        existing,
        req.body,
        deps.getDefaultRole?.(req) ?? deps.defaultRole,
      );
      if (!patched.ok) return sendScimError(res, 400, patched.error, 'invalidValue');
      const updated = await deps.updateUser(tenantId, id, patched.input);
      if (!updated) return sendScimError(res, 404, 'User not found');
      await emitAudit(req, {
        action: 'enterprise.scim_user_updated',
        target: { type: 'user', id: updated.id, name: updated.userName },
        metadata: { active: updated.active },
      });
      setScimContentType(res);
      return res.status(200).json(userToScim(updated, getScimBaseUrl(req)));
    } catch (error) {
      return handleError(res, error, 'patchUser');
    }
  }

  async function replaceUser(req: ScimRequest, res: Response) {
    try {
      const tenantId = getTenant(req, res);
      const { id } = req.params as { id?: string };
      if (!id) return sendScimError(res, 400, 'User id is required');
      const existing = await deps.getUser(tenantId, id);
      if (!existing) return sendScimError(res, 404, 'User not found');
      const parsed = parseUserCreateBody(req.body, deps.getDefaultRole?.(req) ?? deps.defaultRole);
      if (!parsed.ok) return sendScimError(res, 400, parsed.error, 'invalidValue');
      const updated = await deps.updateUser(tenantId, id, parsed.input);
      if (!updated) return sendScimError(res, 404, 'User not found');
      await emitAudit(req, {
        action: 'enterprise.scim_user_updated',
        target: { type: 'user', id: updated.id, name: updated.userName },
        metadata: { active: updated.active },
      });
      setScimContentType(res);
      return res.status(200).json(userToScim(updated, getScimBaseUrl(req)));
    } catch (error) {
      return handleError(res, error, 'replaceUser');
    }
  }

  async function deleteUser(req: ScimRequest, res: Response) {
    try {
      const tenantId = getTenant(req, res);
      const { id } = req.params as { id?: string };
      if (!id) return sendScimError(res, 400, 'User id is required');
      const existing = await deps.getUser(tenantId, id);
      if (!existing) return sendScimError(res, 404, 'User not found');
      const deleted = await deps.deleteUser(tenantId, id);
      if (!deleted) return sendScimError(res, 404, 'User not found');
      await emitAudit(req, {
        action: 'enterprise.scim_user_deprovisioned',
        target: { type: 'user', id: existing.id, name: existing.userName },
      });
      return res.status(204).end();
    } catch (error) {
      return handleError(res, error, 'deleteUser');
    }
  }

  async function listGroups(req: ScimRequest, res: Response) {
    try {
      const parsed = parseScimListQuery(req.query as Record<string, unknown>);
      if (!parsed.ok) return sendScimError(res, 400, parsed.error, 'invalidFilter');
      const tenantId = getTenant(req, res);
      const { groups, total } = await deps.listGroups(tenantId, {
        filter: parsed.filter,
        startIndex: parsed.startIndex,
        count: parsed.count,
      });
      const baseUrl = getScimBaseUrl(req);
      const resources = await Promise.all(
        groups.map(async (group) => {
          const members = await deps.resolveGroupMembers(tenantId, group.memberIds);
          return groupToScim(group, members, baseUrl);
        }),
      );
      setScimContentType(res);
      return res.status(200).json({
        schemas: [SCIM_LIST_SCHEMA],
        totalResults: total,
        startIndex: parsed.startIndex,
        itemsPerPage: resources.length,
        Resources: resources,
      });
    } catch (error) {
      return handleError(res, error, 'listGroups');
    }
  }

  async function getGroup(req: ScimRequest, res: Response) {
    try {
      const tenantId = getTenant(req, res);
      const { id } = req.params as { id?: string };
      if (!id) return sendScimError(res, 400, 'Group id is required');
      const group = await deps.getGroup(tenantId, id);
      if (!group) return sendScimError(res, 404, 'Group not found');
      const members = await deps.resolveGroupMembers(tenantId, group.memberIds);
      setScimContentType(res);
      return res.status(200).json(groupToScim(group, members, getScimBaseUrl(req)));
    } catch (error) {
      return handleError(res, error, 'getGroup');
    }
  }

  async function createGroup(req: ScimRequest, res: Response) {
    try {
      const parsed = parseGroupCreateBody(req.body);
      if (!parsed.ok) return sendScimError(res, 400, parsed.error, 'invalidValue');
      const tenantId = getTenant(req, res);
      const created = await deps.createGroup(tenantId, parsed.input);
      const members = await deps.resolveGroupMembers(tenantId, created.memberIds);
      await emitAudit(req, {
        action: 'enterprise.scim_group_provisioned',
        target: { type: 'group', id: created.id, name: created.displayName },
        metadata: { memberCount: members.length },
      });
      setScimContentType(res);
      res.setHeader('Location', `${getScimBaseUrl(req)}/Groups/${created.id}`);
      return res.status(201).json(groupToScim(created, members, getScimBaseUrl(req)));
    } catch (error) {
      return handleError(res, error, 'createGroup');
    }
  }

  async function patchGroup(req: ScimRequest, res: Response) {
    try {
      const tenantId = getTenant(req, res);
      const { id } = req.params as { id?: string };
      if (!id) return sendScimError(res, 400, 'Group id is required');
      const existing = await deps.getGroup(tenantId, id);
      if (!existing) return sendScimError(res, 404, 'Group not found');
      const patched = applyGroupPatch(existing, req.body);
      if (!patched.ok) return sendScimError(res, 400, patched.error, 'invalidValue');
      const updated = await deps.updateGroup(tenantId, id, patched.input);
      if (!updated) return sendScimError(res, 404, 'Group not found');
      const members = await deps.resolveGroupMembers(tenantId, updated.memberIds);
      await emitAudit(req, {
        action: 'enterprise.scim_group_updated',
        target: { type: 'group', id: updated.id, name: updated.displayName },
        metadata: { memberCount: members.length },
      });
      setScimContentType(res);
      return res.status(200).json(groupToScim(updated, members, getScimBaseUrl(req)));
    } catch (error) {
      return handleError(res, error, 'patchGroup');
    }
  }

  async function deleteGroup(req: ScimRequest, res: Response) {
    try {
      const tenantId = getTenant(req, res);
      const { id } = req.params as { id?: string };
      if (!id) return sendScimError(res, 400, 'Group id is required');
      const existing = await deps.getGroup(tenantId, id);
      if (!existing) return sendScimError(res, 404, 'Group not found');
      const deleted = await deps.deleteGroup(tenantId, id);
      if (!deleted) return sendScimError(res, 404, 'Group not found');
      await emitAudit(req, {
        action: 'enterprise.scim_group_deleted',
        target: { type: 'group', id: existing.id, name: existing.displayName },
      });
      return res.status(204).end();
    } catch (error) {
      return handleError(res, error, 'deleteGroup');
    }
  }

  return {
    serviceProviderConfig,
    listUsers,
    getUser,
    createUser,
    patchUser,
    replaceUser,
    deleteUser,
    listGroups,
    getGroup,
    createGroup,
    patchGroup,
    deleteGroup,
  };
}
