import { logger } from '@librechat/data-schemas';
import type { Request, Response } from 'express';
import type { PublicApiRequest } from './auth';
import { validateScopesInput } from './auth';

export interface OAuthClientHandlerDeps {
  createOAuthClient: (input: {
    userId: string;
    name: string;
    scopes: string[];
    redirectUris?: string[];
    tenantId?: string;
  }) => Promise<{
    id: string;
    name: string;
    clientId: string;
    clientSecret: string;
    secretPrefix: string;
    scopes: string[];
    redirectUris?: string[];
    createdAt: Date;
  }>;
  listOAuthClients: (userId: string) => Promise<
    Array<{
      id: string;
      name: string;
      clientId: string;
      secretPrefix: string;
      scopes: string[];
      redirectUris?: string[];
      revokedAt?: Date;
      lastUsedAt?: Date;
      createdAt: Date;
    }>
  >;
  revokeOAuthClient: (
    clientId: string,
    userId: string,
  ) => Promise<{
    id: string;
    name: string;
    clientId: string;
    secretPrefix: string;
    scopes: string[];
    redirectUris?: string[];
    revokedAt?: Date;
    lastUsedAt?: Date;
    createdAt: Date;
  } | null>;
}

export function createOAuthClientHandlers(deps: OAuthClientHandlerDeps) {
  function requireUser(
    req: Request,
    res: Response,
  ): (PublicApiRequest & { user: { id: string; tenantId?: string } }) | null {
    const user = (req as PublicApiRequest).user as { id?: string; tenantId?: string } | undefined;
    if (!user?.id) {
      res.status(401).json({ error: 'Authentication required' });
      return null;
    }
    return req as PublicApiRequest & { user: { id: string; tenantId?: string } };
  }

  async function list(req: Request, res: Response): Promise<void> {
    const authed = requireUser(req, res);
    if (!authed) return;
    try {
      const clients = await deps.listOAuthClients(authed.user.id);
      res.status(200).json({ clients });
    } catch (error) {
      logger.error('[developerOAuth] Error listing OAuth clients:', error);
      res.status(500).json({ error: 'Failed to list OAuth clients' });
    }
  }

  async function create(req: Request, res: Response): Promise<void> {
    const authed = requireUser(req, res);
    if (!authed) return;
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    if (!name || name.length > 100) {
      res.status(400).json({ error: 'name is required and must be 100 characters or fewer' });
      return;
    }
    const scopes = validateScopesInput(req.body?.scopes);
    if (scopes === null) {
      res.status(400).json({ error: 'scopes must be a non-empty array of valid scopes' });
      return;
    }
    const rawRedirectUris = req.body?.redirectUris ?? req.body?.redirect_uris;
    let redirectUris: string[] | undefined;
    if (rawRedirectUris !== undefined) {
      if (
        !Array.isArray(rawRedirectUris) ||
        rawRedirectUris.some((uri) => typeof uri !== 'string' || uri.trim() === '')
      ) {
        res.status(400).json({ error: 'redirectUris must be an array of non-empty strings' });
        return;
      }
      redirectUris = rawRedirectUris.map((uri: string) => uri.trim());
    }
    try {
      const client = await deps.createOAuthClient({
        userId: authed.user.id,
        name,
        scopes,
        ...(redirectUris ? { redirectUris } : {}),
        ...(authed.user.tenantId ? { tenantId: authed.user.tenantId } : {}),
      });
      res.status(201).json({ client });
    } catch (error) {
      logger.error('[developerOAuth] Error creating OAuth client:', error);
      res.status(500).json({ error: 'Failed to create OAuth client' });
    }
  }

  async function revoke(req: Request, res: Response): Promise<void> {
    const authed = requireUser(req, res);
    if (!authed) return;
    const id = typeof req.params?.id === 'string' ? req.params.id : '';
    if (!id) {
      res.status(400).json({ error: 'Invalid OAuth client id' });
      return;
    }
    try {
      const client = await deps.revokeOAuthClient(id, authed.user.id);
      if (!client) {
        res.status(404).json({ error: 'OAuth client not found' });
        return;
      }
      res.status(200).json({ client });
    } catch (error) {
      logger.error('[developerOAuth] Error revoking OAuth client:', error);
      res.status(500).json({ error: 'Failed to revoke OAuth client' });
    }
  }

  return { list, create, revoke };
}
