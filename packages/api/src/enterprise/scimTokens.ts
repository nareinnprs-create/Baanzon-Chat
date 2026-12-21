import type { ScimToken } from '@librechat/data-schemas';
import type { Response } from 'express';
import type { ServerRequest } from '~/types/http';
import { buildRequestAuditContext, resolveCaller } from './shared';
import { generateScimToken } from './scim';

export interface ScimTokenAuditEntry {
  action: 'enterprise.scim_token_created' | 'enterprise.scim_token_revoked';
  actorId: string;
  actorName: string;
  tenantId?: string;
  target: { type: string; id?: string; name?: string };
  metadata?: Record<string, string | number | boolean | null>;
  context?: Record<string, string | undefined>;
}

export interface ScimTokenHandlerDeps {
  listTokens: (tenantId: string | undefined) => Promise<ScimToken[]>;
  createToken: (
    tenantId: string | undefined,
    input: { name: string; tokenHash: string; tokenPrefix: string; createdBy: string },
  ) => Promise<ScimToken>;
  revokeToken: (tenantId: string | undefined, id: string) => Promise<ScimToken | null>;
  audit?: (entry: ScimTokenAuditEntry) => Promise<void> | void;
  isEnabled?: (req: ServerRequest) => boolean;
  isStaticTokenConfigured?: (req: ServerRequest) => boolean;
  logger?: { error: (...args: unknown[]) => void; warn: (...args: unknown[]) => void };
}

export function createScimTokenHandlers(deps: ScimTokenHandlerDeps) {
  const logger = deps.logger ?? { error: () => undefined, warn: () => undefined };

  async function emitAudit(
    req: ServerRequest,
    caller: { userId: string; name: string; tenantId?: string },
    entry: Omit<ScimTokenAuditEntry, 'actorId' | 'actorName' | 'tenantId' | 'context'>,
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
      logger.warn('[enterprise] scim token audit failed', err);
    }
  }

  async function getStatus(req: ServerRequest, res: Response) {
    try {
      const caller = resolveCaller(req);
      if (!caller) return res.status(401).json({ error: 'Authentication required' });
      const tokens = await deps.listTokens(caller.tenantId);
      return res.status(200).json({
        enabled: deps.isEnabled ? deps.isEnabled(req) : true,
        staticTokenConfigured: deps.isStaticTokenConfigured
          ? deps.isStaticTokenConfigured(req)
          : false,
        scimBasePath: '/api/enterprise/scim/v2',
        tokenCount: tokens.filter((token) => !token.revokedAt).length,
        tokens,
      });
    } catch (err) {
      logger.error('[enterprise] scim status error', err);
      return res.status(500).json({ error: 'Failed to load SCIM status' });
    }
  }

  async function listTokens(req: ServerRequest, res: Response) {
    try {
      const caller = resolveCaller(req);
      if (!caller) return res.status(401).json({ error: 'Authentication required' });
      const tokens = await deps.listTokens(caller.tenantId);
      return res.status(200).json({ tokens });
    } catch (err) {
      logger.error('[enterprise] list scim tokens error', err);
      return res.status(500).json({ error: 'Failed to list SCIM tokens' });
    }
  }

  async function createToken(req: ServerRequest, res: Response) {
    try {
      const caller = resolveCaller(req);
      if (!caller) return res.status(401).json({ error: 'Authentication required' });
      const rawName = (req.body as { name?: unknown } | undefined)?.name;
      const name = typeof rawName === 'string' ? rawName.trim() : '';
      if (!name) return res.status(400).json({ error: 'Token name is required' });
      if (name.length > 120) return res.status(400).json({ error: 'Token name is too long' });
      const generated = generateScimToken();
      const created = await deps.createToken(caller.tenantId, {
        name,
        tokenHash: generated.tokenHash,
        tokenPrefix: generated.tokenPrefix,
        createdBy: caller.userId,
      });
      await emitAudit(req, caller, {
        action: 'enterprise.scim_token_created',
        target: { type: 'scim_token', id: created.id, name: created.name },
        metadata: { tokenPrefix: created.tokenPrefix },
      });
      return res.status(201).json({ token: generated.token, scimToken: created });
    } catch (err) {
      logger.error('[enterprise] create scim token error', err);
      return res.status(500).json({ error: 'Failed to create SCIM token' });
    }
  }

  async function revokeToken(req: ServerRequest, res: Response) {
    try {
      const caller = resolveCaller(req);
      if (!caller) return res.status(401).json({ error: 'Authentication required' });
      const { id } = req.params as { id?: string };
      if (!id) return res.status(400).json({ error: 'Token id is required' });
      const revoked = await deps.revokeToken(caller.tenantId, id);
      if (!revoked) return res.status(404).json({ error: 'SCIM token not found' });
      await emitAudit(req, caller, {
        action: 'enterprise.scim_token_revoked',
        target: { type: 'scim_token', id: revoked.id, name: revoked.name },
        metadata: { tokenPrefix: revoked.tokenPrefix },
      });
      return res.status(200).json({ scimToken: revoked });
    } catch (err) {
      logger.error('[enterprise] revoke scim token error', err);
      return res.status(500).json({ error: 'Failed to revoke SCIM token' });
    }
  }

  return { getStatus, listTokens, createToken, revokeToken };
}
