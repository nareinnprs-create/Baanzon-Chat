import { logger } from '@librechat/data-schemas';
import { createHash, randomBytes } from 'node:crypto';
import type { Request, Response } from 'express';
import type { PublicApiKeyValidation, PublicApiRequest } from './auth';
import { hasScope, normalizeScopes } from './auth';

export interface OAuthClientRecord {
  id?: string;
  clientId: string;
  userId: string;
  name?: string;
  scopes: string[];
  redirectUris?: string[];
  tenantId?: string;
}

export interface OAuthAuthorizationCode {
  code: string;
  clientId: string;
  userId: string;
  scopes: string[];
  redirectUri: string;
  codeChallenge: string;
  tenantId?: string;
  expiresAt: number;
}

export interface OAuthRefreshRecord {
  clientId: string;
  userId: string;
  scopes: string[];
  tenantId?: string;
  expiresAt: number;
}

export interface OAuthAccessRecord {
  clientId: string;
  userId: string;
  scopes: string[];
  tenantId?: string;
  expiresAt: number;
}

export interface OAuthTokenStore {
  saveCode(code: string, record: OAuthAuthorizationCode, ttlMs: number): Promise<void>;
  consumeCode(code: string): Promise<OAuthAuthorizationCode | null>;
  saveRefreshToken(hash: string, record: OAuthRefreshRecord, ttlMs: number): Promise<void>;
  consumeRefreshToken(hash: string): Promise<OAuthRefreshRecord | null>;
  saveAccessToken(hash: string, record: OAuthAccessRecord, ttlMs: number): Promise<void>;
  getAccessToken(hash: string): Promise<OAuthAccessRecord | null>;
}

/** Single-process fallback store; replace with Redis for multi-replica deployments. */
export function createMemoryOAuthTokenStore(now: () => number = () => Date.now()): OAuthTokenStore {
  const codes = new Map<string, OAuthAuthorizationCode>();
  const refresh = new Map<string, OAuthRefreshRecord>();
  const access = new Map<string, OAuthAccessRecord>();

  const prune = <T extends { expiresAt: number }>(map: Map<string, T>) => {
    const current = now();
    for (const [key, value] of map) {
      if (value.expiresAt <= current) {
        map.delete(key);
      }
    }
  };

  return {
    async saveCode(code, record) {
      prune(codes);
      codes.set(code, record);
    },
    async consumeCode(code) {
      const record = codes.get(code) ?? null;
      codes.delete(code);
      return record && record.expiresAt > now() ? record : null;
    },
    async saveRefreshToken(hash, record) {
      prune(refresh);
      refresh.set(hash, record);
    },
    async consumeRefreshToken(hash) {
      const record = refresh.get(hash) ?? null;
      refresh.delete(hash);
      return record && record.expiresAt > now() ? record : null;
    },
    async saveAccessToken(hash, record) {
      prune(access);
      access.set(hash, record);
    },
    async getAccessToken(hash) {
      const record = access.get(hash) ?? null;
      return record && record.expiresAt > now() ? record : null;
    },
  };
}

/** Minimal ioredis surface used by the shared OAuth token store. */
export interface OAuthRedisClient {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ...args: unknown[]): Promise<unknown>;
  del(key: string): Promise<number>;
  eval(script: string, numKeys: number, ...args: unknown[]): Promise<unknown>;
  on?(event: string, listener: (...args: unknown[]) => void): unknown;
}

const CONSUME_SCRIPT =
  "local value = redis.call('GET', KEYS[1]); if not value then return nil end; redis.call('DEL', KEYS[1]); return value";

function parseRecord<T>(raw: string | null): T | null {
  if (raw == null) {
    return null;
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

/**
 * Shared Redis-backed OAuth token/code store so authorization codes and tokens
 * work across replicas when `USE_REDIS` is enabled. Codes and refresh tokens are
 * consumed atomically (GET+DEL Lua) to stay single-use under concurrency. Any
 * Redis error falls back to the in-memory store rather than failing the flow.
 */
export function createRedisOAuthTokenStore(
  client: OAuthRedisClient | null | undefined,
  options: { prefix?: string; now?: () => number } = {},
): OAuthTokenStore {
  const now = options.now ?? (() => Date.now());
  const memory = createMemoryOAuthTokenStore(now);
  if (!client) {
    return memory;
  }
  const redis = client;
  const prefix = options.prefix ?? 'publicApi:oauth:';
  const codeKey = (code: string) => `${prefix}code:${code}`;
  const refreshKey = (hash: string) => `${prefix}refresh:${hash}`;
  const accessKey = (hash: string) => `${prefix}access:${hash}`;

  async function saveJson(key: string, record: unknown, ttlMs: number): Promise<void> {
    const ttl = Math.max(1, Math.floor(ttlMs));
    await redis.set(key, JSON.stringify(record), 'PX', ttl);
  }

  async function consumeJson<T>(key: string): Promise<T | null> {
    const raw = await redis.eval(CONSUME_SCRIPT, 1, key);
    if (raw == null) {
      return null;
    }
    return parseRecord<T>(typeof raw === 'string' ? raw : String(raw));
  }

  async function getJson<T>(key: string): Promise<T | null> {
    return parseRecord<T>(await redis.get(key));
  }

  return {
    async saveCode(code, record, ttlMs) {
      try {
        await saveJson(codeKey(code), record, ttlMs);
      } catch (error) {
        logger.warn('[publicApi] OAuth Redis saveCode failed, using memory fallback:', error);
        await memory.saveCode(code, record, ttlMs);
      }
    },
    async consumeCode(code) {
      try {
        const record = await consumeJson<OAuthAuthorizationCode>(codeKey(code));
        return record && record.expiresAt > now() ? record : null;
      } catch (error) {
        logger.warn('[publicApi] OAuth Redis consumeCode failed, using memory fallback:', error);
        return memory.consumeCode(code);
      }
    },
    async saveRefreshToken(hash, record, ttlMs) {
      try {
        await saveJson(refreshKey(hash), record, ttlMs);
      } catch (error) {
        logger.warn(
          '[publicApi] OAuth Redis saveRefreshToken failed, using memory fallback:',
          error,
        );
        await memory.saveRefreshToken(hash, record, ttlMs);
      }
    },
    async consumeRefreshToken(hash) {
      try {
        const record = await consumeJson<OAuthRefreshRecord>(refreshKey(hash));
        return record && record.expiresAt > now() ? record : null;
      } catch (error) {
        logger.warn(
          '[publicApi] OAuth Redis consumeRefreshToken failed, using memory fallback:',
          error,
        );
        return memory.consumeRefreshToken(hash);
      }
    },
    async saveAccessToken(hash, record, ttlMs) {
      try {
        await saveJson(accessKey(hash), record, ttlMs);
      } catch (error) {
        logger.warn(
          '[publicApi] OAuth Redis saveAccessToken failed, using memory fallback:',
          error,
        );
        await memory.saveAccessToken(hash, record, ttlMs);
      }
    },
    async getAccessToken(hash) {
      try {
        const record = await getJson<OAuthAccessRecord>(accessKey(hash));
        return record && record.expiresAt > now() ? record : null;
      } catch (error) {
        logger.warn('[publicApi] OAuth Redis getAccessToken failed, using memory fallback:', error);
        return memory.getAccessToken(hash);
      }
    },
  };
}

export interface OAuthServerDeps {
  /**
   * Looks up a registered client. When `clientSecret` is provided the caller
   * must also verify it (constant-time hash comparison) and return null on
   * mismatch. Must return null for revoked clients.
   */
  verifyClient: (clientId: string, clientSecret?: string) => Promise<OAuthClientRecord | null>;
  store?: OAuthTokenStore;
  now?: () => number;
  codeTtlMs?: number;
  accessTtlMs?: number;
  refreshTtlMs?: number;
}

export interface OAuthServer {
  authorize: (req: Request, res: Response) => Promise<Response | void>;
  token: (req: Request, res: Response) => Promise<Response | void>;
  verifyAccessToken: (token: string) => Promise<PublicApiKeyValidation | null>;
}

const DEFAULT_CODE_TTL_MS = 5 * 60_000;
const DEFAULT_ACCESS_TTL_MS = 60 * 60_000;
const DEFAULT_REFRESH_TTL_MS = 30 * 24 * 60 * 60_000;

function sha256Base64Url(value: string): string {
  return createHash('sha256').update(value).digest('base64url');
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function oauthError(res: Response, status: number, error: string, description: string): Response {
  return res.status(status).json({ error, error_description: description });
}

function parseBasicClientAuth(header: unknown): { clientId: string; clientSecret: string } | null {
  if (typeof header !== 'string' || !/^Basic\s+/i.test(header)) {
    return null;
  }
  try {
    const decoded = Buffer.from(header.replace(/^Basic\s+/i, ''), 'base64').toString('utf8');
    const separator = decoded.indexOf(':');
    if (separator <= 0) {
      return null;
    }
    return {
      clientId: decodeURIComponent(decoded.slice(0, separator)),
      clientSecret: decodeURIComponent(decoded.slice(separator + 1)),
    };
  } catch {
    return null;
  }
}

/**
 * Minimal OAuth 2.0 authorization-code + PKCE server for public API clients.
 * Authorization requires an authenticated developer session and explicit
 * consent; codes are single-use and bound to client, redirect URI and PKCE
 * S256 challenge. Access tokens validate through the same scope checks as API
 * keys. Tokens are opaque and stored hashed in the injected store.
 */
export function createOAuthServer(deps: OAuthServerDeps): OAuthServer {
  const store = deps.store ?? createMemoryOAuthTokenStore(deps.now);
  const now = deps.now ?? (() => Date.now());
  const codeTtlMs = deps.codeTtlMs ?? DEFAULT_CODE_TTL_MS;
  const accessTtlMs = deps.accessTtlMs ?? DEFAULT_ACCESS_TTL_MS;
  const refreshTtlMs = deps.refreshTtlMs ?? DEFAULT_REFRESH_TTL_MS;

  async function issueTokens(input: {
    clientId: string;
    userId: string;
    scopes: string[];
    tenantId?: string;
  }) {
    const accessToken = `bz_oa_${randomBytes(32).toString('base64url')}`;
    const refreshToken = `bz_or_${randomBytes(40).toString('base64url')}`;
    const expiresAt = now() + accessTtlMs;
    await store.saveAccessToken(
      hashToken(accessToken),
      {
        clientId: input.clientId,
        userId: input.userId,
        scopes: input.scopes,
        ...(input.tenantId ? { tenantId: input.tenantId } : {}),
        expiresAt,
      },
      accessTtlMs,
    );
    await store.saveRefreshToken(
      hashToken(refreshToken),
      {
        clientId: input.clientId,
        userId: input.userId,
        scopes: input.scopes,
        ...(input.tenantId ? { tenantId: input.tenantId } : {}),
        expiresAt: now() + refreshTtlMs,
      },
      refreshTtlMs,
    );
    return {
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: Math.floor(accessTtlMs / 1000),
      refresh_token: refreshToken,
      scope: input.scopes.join(' '),
    };
  }

  async function authorize(req: Request, res: Response): Promise<Response | void> {
    const user = (req as PublicApiRequest).user as { id?: string; tenantId?: string } | undefined;
    if (!user?.id) {
      return oauthError(res, 401, 'access_denied', 'Authentication required');
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const source = req.method === 'GET' ? (req.query as Record<string, unknown>) : body;
    const clientId = typeof source.client_id === 'string' ? source.client_id.trim() : '';
    const redirectUri = typeof source.redirect_uri === 'string' ? source.redirect_uri : '';
    const responseType = typeof source.response_type === 'string' ? source.response_type : '';
    const state = typeof source.state === 'string' ? source.state : undefined;
    const codeChallenge = typeof source.code_challenge === 'string' ? source.code_challenge : '';
    const challengeMethod =
      typeof source.code_challenge_method === 'string' ? source.code_challenge_method : '';
    const requestedScopes =
      typeof source.scope === 'string' && source.scope.trim() !== ''
        ? source.scope.trim().split(/\s+/)
        : [];

    if (!clientId) {
      return oauthError(res, 400, 'invalid_request', 'client_id is required');
    }
    if (responseType !== 'code') {
      return oauthError(res, 400, 'unsupported_response_type', 'response_type must be code');
    }
    if (challengeMethod !== 'S256' || !/^[A-Za-z0-9_-]{43,128}$/.test(codeChallenge)) {
      return oauthError(
        res,
        400,
        'invalid_request',
        'PKCE with code_challenge_method=S256 is required',
      );
    }
    let client: OAuthClientRecord | null;
    try {
      client = await deps.verifyClient(clientId);
    } catch (error) {
      logger.error('[publicApi] OAuth verifyClient failed:', error);
      return oauthError(res, 500, 'server_error', 'Failed to verify client');
    }
    if (!client || client.clientId !== clientId) {
      return oauthError(res, 400, 'invalid_client', 'Unknown OAuth client');
    }
    if (client.userId !== user.id) {
      return oauthError(res, 403, 'unauthorized_client', 'Client does not belong to this user');
    }
    if (!Array.isArray(client.redirectUris) || !client.redirectUris.includes(redirectUri)) {
      return oauthError(res, 400, 'invalid_request', 'redirect_uri is not registered');
    }
    const clientScopes = normalizeScopes(client.scopes);
    const scopes = requestedScopes.length > 0 ? requestedScopes : clientScopes;
    if (!scopes.every((scope) => hasScope(clientScopes, scope))) {
      return oauthError(res, 400, 'invalid_scope', 'Requested scope exceeds client scopes');
    }
    if (body.approve !== true) {
      return res.status(200).json({
        consent_required: true,
        client: { client_id: client.clientId, name: client.name ?? client.clientId },
        scopes,
        redirect_uri: redirectUri,
        ...(state != null ? { state } : {}),
      });
    }
    const code = `bz_oc_${randomBytes(32).toString('base64url')}`;
    const record: OAuthAuthorizationCode = {
      code,
      clientId: client.clientId,
      userId: user.id,
      scopes,
      redirectUri,
      codeChallenge,
      ...((client.tenantId ?? user.tenantId) ? { tenantId: client.tenantId ?? user.tenantId } : {}),
      expiresAt: now() + codeTtlMs,
    };
    await store.saveCode(code, record, codeTtlMs);
    const target = new URL(redirectUri);
    target.searchParams.set('code', code);
    if (state != null) {
      target.searchParams.set('state', state);
    }
    return res.redirect(302, target.toString());
  }

  async function token(req: Request, res: Response): Promise<Response | void> {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const basic = parseBasicClientAuth(req.headers?.authorization);
    const clientId =
      basic?.clientId ?? (typeof body.client_id === 'string' ? body.client_id.trim() : '');
    const clientSecret =
      basic?.clientSecret ??
      (typeof body.client_secret === 'string' ? body.client_secret : undefined);
    if (!clientId) {
      return oauthError(res, 401, 'invalid_client', 'Client authentication required');
    }
    let client: OAuthClientRecord | null;
    try {
      client = await deps.verifyClient(clientId, clientSecret);
    } catch (error) {
      logger.error('[publicApi] OAuth verifyClient failed:', error);
      return oauthError(res, 500, 'server_error', 'Failed to verify client');
    }
    if (!client || client.clientId !== clientId) {
      return oauthError(res, 401, 'invalid_client', 'Invalid client credentials');
    }
    const grantType = typeof body.grant_type === 'string' ? body.grant_type : '';

    if (grantType === 'authorization_code') {
      const code = typeof body.code === 'string' ? body.code : '';
      const redirectUri = typeof body.redirect_uri === 'string' ? body.redirect_uri : '';
      const verifier = typeof body.code_verifier === 'string' ? body.code_verifier : '';
      if (!code || !verifier) {
        return oauthError(res, 400, 'invalid_request', 'code and code_verifier are required');
      }
      const record = await store.consumeCode(code);
      if (!record || record.expiresAt <= now() || record.clientId !== clientId) {
        return oauthError(res, 400, 'invalid_grant', 'Authorization code is invalid or expired');
      }
      if (record.redirectUri !== redirectUri) {
        return oauthError(res, 400, 'invalid_grant', 'redirect_uri mismatch');
      }
      if (sha256Base64Url(verifier) !== record.codeChallenge) {
        return oauthError(res, 400, 'invalid_grant', 'PKCE verification failed');
      }
      const tokens = await issueTokens({
        clientId,
        userId: record.userId,
        scopes: record.scopes,
        ...(record.tenantId ? { tenantId: record.tenantId } : {}),
      });
      return res.status(200).json(tokens);
    }

    if (grantType === 'refresh_token') {
      const refreshToken = typeof body.refresh_token === 'string' ? body.refresh_token : '';
      if (!refreshToken) {
        return oauthError(res, 400, 'invalid_request', 'refresh_token is required');
      }
      const record = await store.consumeRefreshToken(hashToken(refreshToken));
      if (!record || record.expiresAt <= now() || record.clientId !== clientId) {
        return oauthError(res, 400, 'invalid_grant', 'Refresh token is invalid or expired');
      }
      const tokens = await issueTokens({
        clientId,
        userId: record.userId,
        scopes: record.scopes,
        ...(record.tenantId ? { tenantId: record.tenantId } : {}),
      });
      return res.status(200).json(tokens);
    }

    return oauthError(res, 400, 'unsupported_grant_type', 'Unsupported grant_type');
  }

  async function verifyAccessToken(token: string): Promise<PublicApiKeyValidation | null> {
    if (typeof token !== 'string' || !token.startsWith('bz_oa_')) {
      return null;
    }
    const record = await store.getAccessToken(hashToken(token));
    if (!record || record.expiresAt <= now()) {
      return null;
    }
    return {
      userId: record.userId,
      keyId: `oauth:${record.clientId}`,
      scopes: record.scopes,
    };
  }

  return { authorize, token, verifyAccessToken };
}
