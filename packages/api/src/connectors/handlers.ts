import { logger } from '@librechat/data-schemas';
import type { Request, Response } from 'express';
import type { ConnectorProviderId, ConnectorToolExecutionResult } from './types';
import type { ConnectorService } from './service';
import type { ConnectorParams } from './params';
import { ConnectorError } from './types';

export interface ConnectorHandlersDeps {
  service: ConnectorService;
  getBaseUrl?: (req: Request) => string;
  getClientBaseUrl?: (req: Request) => string;
}

export interface ConnectorHandlers {
  list: (req: Request, res: Response) => Promise<void>;
  listStatuses: (req: Request, res: Response) => Promise<void>;
  getProvider: (req: Request, res: Response) => Promise<void>;
  getProviderStatus: (req: Request, res: Response) => Promise<void>;
  startOAuth: (req: Request, res: Response) => Promise<void>;
  callback: (req: Request, res: Response) => Promise<void>;
  disconnect: (req: Request, res: Response) => Promise<void>;
  getTools: (req: Request, res: Response) => Promise<void>;
  executeTool: (req: Request, res: Response) => Promise<void>;
  startSync: (req: Request, res: Response) => Promise<void>;
  listSyncJobs: (req: Request, res: Response) => Promise<void>;
  listSyncLogs: (req: Request, res: Response) => Promise<void>;
}

interface RequestUserLike {
  id?: string;
  _id?: { toString(): string };
}

function requestUserId(req: Request): string {
  const user = (req as Request & { user?: RequestUserLike }).user;
  return user?.id ?? user?._id?.toString() ?? '';
}

function trimTrailingSlash(value: string): string {
  return value.replace(/\/+$/, '');
}

function defaultBaseUrl(req: Request): string {
  const configured = process.env.DOMAIN_SERVER?.trim();
  if (configured) {
    return trimTrailingSlash(configured);
  }
  const forwarded = req.headers?.['x-forwarded-proto'];
  const protoHeader = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  const proto = protoHeader?.split(',')[0]?.trim() || req.protocol || 'http';
  const host = req.get?.('host') ?? req.headers?.host ?? 'localhost';
  return `${proto}://${host}`;
}

function defaultClientBaseUrl(req: Request): string {
  const configured = process.env.DOMAIN_CLIENT?.trim();
  if (configured) {
    return trimTrailingSlash(configured);
  }
  return defaultBaseUrl(req);
}

function appendQuery(path: string, key: string, value: string): string {
  const separator = path.includes('?') ? '&' : '?';
  return `${path}${separator}${key}=${encodeURIComponent(value)}`;
}

function sendError(res: Response, error: unknown): void {
  if (error instanceof ConnectorError) {
    res.status(error.status).json({ error: error.message, code: error.code });
    return;
  }
  logger.error('[connectors] request failed', error);
  res.status(500).json({ error: 'Connector request failed', code: 'connector_error' });
}

function queryString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

function parseToolParams(body: unknown): ConnectorParams {
  if (body == null || typeof body !== 'object' || Array.isArray(body)) {
    return {};
  }
  const record = body as Record<string, unknown>;
  const nested = record.params;
  if (nested != null && typeof nested === 'object' && !Array.isArray(nested)) {
    return nested as ConnectorParams;
  }
  return record as ConnectorParams;
}

function parseSyncInput(body: unknown): { operation?: string; params: ConnectorParams } {
  if (body == null || typeof body !== 'object' || Array.isArray(body)) {
    return { params: {} };
  }
  const record = body as Record<string, unknown>;
  const operation = typeof record.operation === 'string' ? record.operation.trim() : undefined;
  const nested = record.params;
  if (nested != null && typeof nested === 'object' && !Array.isArray(nested)) {
    return { operation, params: nested as ConnectorParams };
  }
  const { operation: _ignored, ...rest } = record;
  return { operation, params: rest as ConnectorParams };
}

function providerFilter(req: Request): ConnectorProviderId | undefined {
  const fromQuery = queryString(req.query?.provider);
  if (fromQuery) {
    return fromQuery as ConnectorProviderId;
  }
  const fromParams = queryString(req.params?.provider);
  return fromParams ? (fromParams as ConnectorProviderId) : undefined;
}

export function createConnectorHandlers(deps: ConnectorHandlersDeps): ConnectorHandlers {
  const { service } = deps;
  const getBaseUrl = deps.getBaseUrl ?? defaultBaseUrl;
  const getClientBaseUrl = deps.getClientBaseUrl ?? defaultClientBaseUrl;

  function providerParam(req: Request): ConnectorProviderId {
    return String(req.params?.provider ?? '') as ConnectorProviderId;
  }

  function callbackUrl(req: Request, provider: ConnectorProviderId): string {
    return `${trimTrailingSlash(getBaseUrl(req))}/api/connectors/${encodeURIComponent(provider)}/oauth/callback`;
  }

  async function list(req: Request, res: Response): Promise<void> {
    const userId = requestUserId(req);
    if (!userId) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    try {
      const connectors = await service.getCatalog(userId);
      res.json({ connectors });
    } catch (error) {
      sendError(res, error);
    }
  }

  async function listStatuses(req: Request, res: Response): Promise<void> {
    const userId = requestUserId(req);
    if (!userId) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    try {
      const connectors = await service.listStatuses(userId);
      res.json({ connectors });
    } catch (error) {
      sendError(res, error);
    }
  }

  async function getProvider(req: Request, res: Response): Promise<void> {
    const userId = requestUserId(req);
    if (!userId) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    try {
      const provider = providerParam(req);
      const result = await service.getConnectorStatus(userId, provider);
      res.json({ connector: result.entry, connection: result.connection });
    } catch (error) {
      sendError(res, error);
    }
  }

  async function getProviderStatus(req: Request, res: Response): Promise<void> {
    const userId = requestUserId(req);
    if (!userId) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    try {
      const provider = providerParam(req);
      const result = await service.getConnectorStatus(userId, provider);
      res.json({
        provider: result.entry.id,
        mode: result.entry.mode,
        configured: result.entry.configured,
        status: result.entry.status,
        connected: result.entry.status === 'connected' || result.entry.status === 'mock',
        connection: result.connection,
      });
    } catch (error) {
      sendError(res, error);
    }
  }

  async function startOAuth(req: Request, res: Response): Promise<void> {
    const userId = requestUserId(req);
    if (!userId) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    try {
      const provider = providerParam(req);
      const body = (req.body ?? {}) as { returnTo?: unknown };
      const returnTo = typeof body.returnTo === 'string' ? body.returnTo : undefined;
      const result = await service.startOAuth(userId, provider, {
        redirectUri: callbackUrl(req, provider),
        returnTo,
      });
      res.json(result);
    } catch (error) {
      sendError(res, error);
    }
  }

  async function callback(req: Request, res: Response): Promise<void> {
    const provider = providerParam(req);
    const wantsJson = queryString(req.query?.format) === 'json';
    const clientBase = trimTrailingSlash(getClientBaseUrl(req));
    try {
      const result = await service.handleCallback({
        provider,
        code: queryString(req.query?.code),
        state: queryString(req.query?.state),
        error: queryString(req.query?.error),
        redirectUri: callbackUrl(req, provider),
      });
      if (wantsJson) {
        res.json({
          connected: true,
          provider: result.provider,
          connection: result.connection,
          returnTo: result.returnTo,
        });
        return;
      }
      const target = appendQuery(result.returnTo ?? '/connectors', 'connected', result.provider);
      res.redirect(302, `${clientBase}${target}`);
    } catch (error) {
      const connectorError =
        error instanceof ConnectorError
          ? error
          : new ConnectorError('oauth_failed', 'Connector authorization failed', 500);
      if (!(error instanceof ConnectorError)) {
        logger.error('[connectors] callback failed', error);
      }
      if (wantsJson) {
        res.status(connectorError.status).json({
          error: connectorError.message,
          code: connectorError.code,
        });
        return;
      }
      let target = appendQuery('/connectors', 'error', connectorError.code);
      target = appendQuery(target, 'provider', provider);
      res.redirect(302, `${clientBase}${target}`);
    }
  }

  async function disconnect(req: Request, res: Response): Promise<void> {
    const userId = requestUserId(req);
    if (!userId) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    try {
      const provider = providerParam(req);
      await service.disconnect(userId, provider);
      res.json({ provider, disconnected: true });
    } catch (error) {
      sendError(res, error);
    }
  }

  async function getTools(req: Request, res: Response): Promise<void> {
    const userId = requestUserId(req);
    if (!userId) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    try {
      const provider = providerParam(req);
      res.json({ provider, tools: service.getTools(provider) });
    } catch (error) {
      sendError(res, error);
    }
  }

  async function executeTool(req: Request, res: Response): Promise<void> {
    const userId = requestUserId(req);
    if (!userId) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    try {
      const provider = providerParam(req);
      const operation = String(req.params?.operation ?? '');
      const params = parseToolParams(req.body);
      const result: ConnectorToolExecutionResult = await service.executeTool(
        userId,
        provider,
        operation,
        params,
      );
      res.json(result);
    } catch (error) {
      sendError(res, error);
    }
  }

  async function startSync(req: Request, res: Response): Promise<void> {
    const userId = requestUserId(req);
    if (!userId) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    try {
      const provider = providerParam(req);
      const input = parseSyncInput(req.body);
      const job = await service.startSync(userId, provider, {
        ...(input.operation ? { operation: input.operation } : {}),
        params: input.params,
      });
      res.json({ job });
    } catch (error) {
      sendError(res, error);
    }
  }

  async function listSyncJobs(req: Request, res: Response): Promise<void> {
    const userId = requestUserId(req);
    if (!userId) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    try {
      const jobs = await service.listSyncJobs(userId, providerFilter(req));
      res.json({ jobs });
    } catch (error) {
      sendError(res, error);
    }
  }

  async function listSyncLogs(req: Request, res: Response): Promise<void> {
    const userId = requestUserId(req);
    if (!userId) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    try {
      const logs = await service.listSyncLogs(userId, providerFilter(req));
      res.json({ logs });
    } catch (error) {
      sendError(res, error);
    }
  }

  return {
    list,
    listStatuses,
    getProvider,
    getProviderStatus,
    startOAuth,
    callback,
    disconnect,
    getTools,
    executeTool,
    startSync,
    listSyncJobs,
    listSyncLogs,
  };
}
