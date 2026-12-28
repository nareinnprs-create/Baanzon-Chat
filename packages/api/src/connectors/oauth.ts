import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type {
  ConnectorFetch,
  ConnectorOAuthConfig,
  ConnectorProviderDefinition,
  ConnectorProviderId,
  OAuthStatePayload,
} from './types';
import { ConnectorError } from './types';

const STATE_TTL_MS = 10 * 60 * 1000;
const MAX_RETURN_TO_LENGTH = 512;

export interface OAuthTokenSet {
  accessToken: string;
  refreshToken: string | null;
  tokenType: string;
  scopes: string[];
  expiresAt: Date | null;
}

export interface ConnectorAccountProfile {
  accountId?: string;
  accountLabel?: string;
  accountEmail?: string;
  metadata?: Record<string, string>;
}

export interface OAuthTokenExchangeInput {
  definition: ConnectorProviderDefinition;
  config: ConnectorOAuthConfig;
  code: string;
  redirectUri: string;
  fetchImpl: ConnectorFetch;
  now?: () => Date;
}

export interface OAuthTokenRefreshInput {
  definition: ConnectorProviderDefinition;
  config: ConnectorOAuthConfig;
  refreshToken: string;
  fetchImpl: ConnectorFetch;
  now?: () => Date;
}

function base64UrlEncode(value: string): string {
  return Buffer.from(value, 'utf8').toString('base64url');
}

function base64UrlDecode(value: string): string {
  return Buffer.from(value, 'base64url').toString('utf8');
}

function signStateBody(body: string, secret: string): string {
  return createHmac('sha256', secret).update(body).digest('base64url');
}

function safeEqual(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left, 'utf8');
  const rightBuffer = Buffer.from(right, 'utf8');
  if (leftBuffer.length !== rightBuffer.length) {
    return false;
  }
  return timingSafeEqual(leftBuffer, rightBuffer);
}

export function sanitizeReturnTo(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  if (
    trimmed.length === 0 ||
    trimmed.length > MAX_RETURN_TO_LENGTH ||
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.includes('\\') ||
    /[\r\n]/.test(trimmed)
  ) {
    return null;
  }
  return trimmed;
}

export function createOAuthState(
  input: { userId: string; provider: ConnectorProviderId; returnTo?: string | null },
  secret: string,
  now: number = Date.now(),
  ttlMs: number = STATE_TTL_MS,
): string {
  if (!secret) {
    throw new ConnectorError('unavailable', 'OAuth state secret is missing', 503);
  }
  const payload: OAuthStatePayload = {
    userId: input.userId,
    provider: input.provider,
    returnTo: sanitizeReturnTo(input.returnTo),
    nonce: randomBytes(16).toString('hex'),
    issuedAt: now,
    expiresAt: now + ttlMs,
  };
  const body = base64UrlEncode(JSON.stringify(payload));
  return `${body}.${signStateBody(body, secret)}`;
}

export function verifyOAuthState(
  token: string,
  secret: string,
  options: { expectedProvider?: ConnectorProviderId; now?: number } = {},
): OAuthStatePayload {
  const invalid = (reason: string): never => {
    throw new ConnectorError('oauth_state_invalid', `Invalid OAuth state: ${reason}`, 400);
  };
  if (!secret) {
    throw new ConnectorError('unavailable', 'OAuth state secret is missing', 503);
  }
  if (typeof token !== 'string' || token.length === 0 || token.length > 4096) {
    invalid('malformed token');
  }
  const [body, signature, extra] = token.split('.');
  if (!body || !signature || extra !== undefined) {
    invalid('malformed token');
  }
  const expectedSignature = signStateBody(body!, secret);
  if (!safeEqual(signature!, expectedSignature)) {
    invalid('signature mismatch');
  }

  let parsed: Partial<OAuthStatePayload>;
  try {
    parsed = JSON.parse(base64UrlDecode(body!)) as Partial<OAuthStatePayload>;
  } catch {
    return invalid('payload is not readable');
  }
  if (
    typeof parsed.userId !== 'string' ||
    parsed.userId.length === 0 ||
    typeof parsed.provider !== 'string' ||
    typeof parsed.nonce !== 'string' ||
    typeof parsed.issuedAt !== 'number' ||
    typeof parsed.expiresAt !== 'number'
  ) {
    return invalid('payload is incomplete');
  }
  const now = options.now ?? Date.now();
  if (parsed.expiresAt <= now) {
    return invalid('state expired');
  }
  if (options.expectedProvider != null && parsed.provider !== options.expectedProvider) {
    return invalid('provider mismatch');
  }
  return {
    userId: parsed.userId,
    provider: parsed.provider as ConnectorProviderId,
    returnTo: sanitizeReturnTo(parsed.returnTo),
    nonce: parsed.nonce,
    issuedAt: parsed.issuedAt,
    expiresAt: parsed.expiresAt,
  };
}

export function buildAuthorizeUrl(
  definition: ConnectorProviderDefinition,
  input: { clientId: string; redirectUri: string; state: string },
): string {
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: input.clientId,
    redirect_uri: input.redirectUri,
    state: input.state,
  });
  if (definition.scopes.length > 0) {
    params.set('scope', definition.scopes.join(definition.scopeSeparator));
  }
  for (const [key, value] of Object.entries(definition.extraAuthParams ?? {})) {
    if (!params.has(key)) {
      params.set(key, value);
    }
  }
  return `${definition.authUrl}?${params.toString()}`;
}

interface TokenEndpointPayload {
  access_token?: unknown;
  refresh_token?: unknown;
  expires_in?: unknown;
  token_type?: unknown;
  scope?: unknown;
  error?: unknown;
  error_description?: unknown;
  ok?: unknown;
}

function parseScopes(scope: unknown): string[] {
  if (typeof scope !== 'string' || scope.trim() === '') {
    return [];
  }
  return [...new Set(scope.split(/[\s,]+/).filter(Boolean))];
}

function tokenErrorMessage(payload: TokenEndpointPayload, status: number): string {
  if (typeof payload.error_description === 'string' && payload.error_description) {
    return payload.error_description;
  }
  if (typeof payload.error === 'string' && payload.error) {
    return payload.error;
  }
  return `OAuth token request failed (${status})`;
}

function parseExpiresIn(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'string' && Number.isFinite(Number(value))) {
    return Number(value);
  }
  return null;
}

async function requestToken(
  definition: ConnectorProviderDefinition,
  config: ConnectorOAuthConfig,
  bodyParams: Record<string, string>,
  fetchImpl: ConnectorFetch,
  now: () => Date,
): Promise<OAuthTokenSet> {
  if (!config.clientId || !config.clientSecret) {
    throw new ConnectorError('unavailable', 'Connector OAuth credentials are not configured', 503);
  }
  const headers: Record<string, string> = { Accept: 'application/json' };
  let body: string;
  if (definition.tokenAuthStyle === 'basic') {
    headers['Content-Type'] = 'application/json';
    headers.Authorization = `Basic ${Buffer.from(
      `${config.clientId}:${config.clientSecret}`,
    ).toString('base64')}`;
    body = JSON.stringify(bodyParams);
  } else {
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
    const form = new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      ...bodyParams,
    });
    body = form.toString();
  }

  let response: Response;
  try {
    response = await fetchImpl(definition.tokenUrl, { method: 'POST', headers, body });
  } catch (error) {
    throw new ConnectorError(
      'oauth_failed',
      error instanceof Error
        ? `OAuth token request failed: ${error.message}`
        : 'OAuth token request failed',
      502,
    );
  }
  const text = await response.text();
  let payload: TokenEndpointPayload = {};
  try {
    payload = text ? (JSON.parse(text) as TokenEndpointPayload) : {};
  } catch {
    payload = {};
  }
  if (!response.ok || payload.error != null || payload.ok === false) {
    const message = tokenErrorMessage(payload, response.status);
    throw new ConnectorError('oauth_failed', message, 502, { providerStatus: response.status });
  }
  if (typeof payload.access_token !== 'string' || payload.access_token.length === 0) {
    throw new ConnectorError(
      'oauth_failed',
      'OAuth token response did not include an access token',
      502,
    );
  }
  const expiresIn = parseExpiresIn(payload.expires_in);
  return {
    accessToken: payload.access_token,
    refreshToken:
      typeof payload.refresh_token === 'string' && payload.refresh_token.length > 0
        ? payload.refresh_token
        : null,
    tokenType:
      typeof payload.token_type === 'string' && payload.token_type ? payload.token_type : 'Bearer',
    scopes: parseScopes(payload.scope),
    expiresAt: expiresIn != null ? new Date(now().getTime() + expiresIn * 1000) : null,
  };
}

export async function exchangeAuthorizationCode(
  input: OAuthTokenExchangeInput,
): Promise<OAuthTokenSet> {
  return requestToken(
    input.definition,
    input.config,
    {
      grant_type: 'authorization_code',
      code: input.code,
      redirect_uri: input.redirectUri,
    },
    input.fetchImpl,
    input.now ?? (() => new Date()),
  );
}

export async function refreshOAuthToken(input: OAuthTokenRefreshInput): Promise<OAuthTokenSet> {
  return requestToken(
    input.definition,
    input.config,
    {
      grant_type: 'refresh_token',
      refresh_token: input.refreshToken,
    },
    input.fetchImpl,
    input.now ?? (() => new Date()),
  );
}

function bearerHeaders(accessToken: string): Record<string, string> {
  return { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' };
}

async function readJson(response: Response): Promise<Record<string, unknown> | null> {
  try {
    const text = await response.text();
    if (!text) {
      return null;
    }
    const parsed: unknown = JSON.parse(text);
    return parsed != null && typeof parsed === 'object'
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value != null && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

export async function fetchAccountProfile(
  definition: ConnectorProviderDefinition,
  accessToken: string,
  fetchImpl: ConnectorFetch,
): Promise<ConnectorAccountProfile | null> {
  if (!definition.userInfoUrl) {
    return null;
  }
  try {
    let response: Response;
    switch (definition.id) {
      case 'google-drive':
      case 'gmail':
      case 'google-calendar':
        response = await fetchImpl(definition.userInfoUrl, {
          method: 'GET',
          headers: bearerHeaders(accessToken),
        });
        break;
      case 'github':
        response = await fetchImpl(definition.userInfoUrl, {
          method: 'GET',
          headers: {
            ...bearerHeaders(accessToken),
            'User-Agent': 'BaanzonChat',
            'X-GitHub-Api-Version': '2022-11-28',
          },
        });
        break;
      case 'slack':
        response = await fetchImpl(definition.userInfoUrl, {
          method: 'POST',
          headers: bearerHeaders(accessToken),
        });
        break;
      case 'notion':
        response = await fetchImpl(definition.userInfoUrl, {
          method: 'GET',
          headers: { ...bearerHeaders(accessToken), 'Notion-Version': '2022-06-28' },
        });
        break;
      case 'dropbox':
        response = await fetchImpl(definition.userInfoUrl, {
          method: 'POST',
          headers: { ...bearerHeaders(accessToken), 'Content-Type': 'application/json' },
          body: 'null',
        });
        break;
      case 'linear':
        response = await fetchImpl(definition.userInfoUrl, {
          method: 'POST',
          headers: { ...bearerHeaders(accessToken), 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: 'query Viewer { viewer { id name email } }' }),
        });
        break;
      default:
        response = await fetchImpl(definition.userInfoUrl, {
          method: 'GET',
          headers: bearerHeaders(accessToken),
        });
        break;
    }
    if (!response.ok) {
      return null;
    }
    const payload = await readJson(response);
    if (!payload) {
      return null;
    }
    switch (definition.id) {
      case 'google-drive':
      case 'gmail':
      case 'google-calendar': {
        const email = asString(payload.email);
        return {
          accountId: asString(payload.sub),
          accountLabel: asString(payload.name) ?? email,
          accountEmail: email,
        };
      }
      case 'github': {
        const login = asString(payload.login);
        return {
          accountId: payload.id != null ? String(payload.id) : undefined,
          accountLabel: asString(payload.name) ?? login,
          accountEmail: asString(payload.email),
          metadata: login ? { login } : undefined,
        };
      }
      case 'slack': {
        if (payload.ok !== true) {
          return null;
        }
        const user = asString(payload.user);
        const team = asString(payload.team);
        const metadata: Record<string, string> = {};
        const teamId = asString(payload.team_id);
        if (teamId) {
          metadata.teamId = teamId;
        }
        if (team) {
          metadata.teamName = team;
        }
        return {
          accountId: asString(payload.user_id),
          accountLabel: user && team ? `${user} (${team})` : (user ?? team),
          metadata: Object.keys(metadata).length > 0 ? metadata : undefined,
        };
      }
      case 'notion': {
        const bot = asRecord(payload.bot);
        const workspaceName = bot ? asString(bot.workspace_name) : undefined;
        return {
          accountId: asString(payload.id),
          accountLabel: workspaceName ?? asString(payload.name),
          metadata: workspaceName ? { workspaceName } : undefined,
        };
      }
      case 'dropbox': {
        const name = asRecord(payload.name);
        return {
          accountId: asString(payload.account_id),
          accountLabel: name ? asString(name.display_name) : undefined,
          accountEmail: asString(payload.email),
        };
      }
      case 'linear': {
        const data = asRecord(payload.data);
        const viewer = data ? asRecord(data.viewer) : null;
        if (!viewer) {
          return null;
        }
        return {
          accountId: asString(viewer.id),
          accountLabel: asString(viewer.name),
          accountEmail: asString(viewer.email),
        };
      }
      default: {
        const root = asRecord(payload.data) ?? payload;
        const email = asString(root.email) ?? asString(payload.email);
        const label =
          asString(root.name) ??
          asString(root.display_name) ??
          asString(root.login) ??
          asString(root.username) ??
          email;
        const id = root.id != null ? String(root.id) : asString(root.sub);
        if (!label && !email && !id) {
          return null;
        }
        return {
          accountId: id,
          accountLabel: label,
          accountEmail: email,
        };
      }
    }
  } catch {
    return null;
  }
}

export async function revokeConnectorToken(
  definition: ConnectorProviderDefinition,
  config: ConnectorOAuthConfig,
  accessToken: string,
  fetchImpl: ConnectorFetch,
): Promise<void> {
  try {
    switch (definition.id) {
      case 'google-drive':
      case 'gmail':
      case 'google-calendar':
        if (definition.revokeUrl) {
          await fetchImpl(`${definition.revokeUrl}?token=${encodeURIComponent(accessToken)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          });
        }
        break;
      case 'slack':
        await fetchImpl('https://slack.com/api/auth.revoke', {
          method: 'POST',
          headers: bearerHeaders(accessToken),
        });
        break;
      case 'dropbox':
        await fetchImpl('https://api.dropboxapi.com/2/auth/token/revoke', {
          method: 'POST',
          headers: bearerHeaders(accessToken),
        });
        break;
      case 'github':
        if (config.clientId && config.clientSecret) {
          await fetchImpl(
            `https://api.github.com/applications/${encodeURIComponent(config.clientId)}/token`,
            {
              method: 'DELETE',
              headers: {
                Accept: 'application/vnd.github+json',
                Authorization: `Basic ${Buffer.from(
                  `${config.clientId}:${config.clientSecret}`,
                ).toString('base64')}`,
                'Content-Type': 'application/json',
                'User-Agent': 'BaanzonChat',
              },
              body: JSON.stringify({ access_token: accessToken }),
            },
          );
        }
        break;
      case 'linear':
        await fetchImpl('https://api.linear.app/oauth/revoke', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            token: accessToken,
            ...(config.clientId ? { client_id: config.clientId } : {}),
            ...(config.clientSecret ? { client_secret: config.clientSecret } : {}),
          }).toString(),
        });
        break;
      case 'notion':
        break;
      default:
        if (definition.revokeUrl) {
          await fetchImpl(definition.revokeUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
              token: accessToken,
              ...(config.clientId ? { client_id: config.clientId } : {}),
              ...(config.clientSecret ? { client_secret: config.clientSecret } : {}),
            }).toString(),
          });
        }
        break;
    }
  } catch {
    // Best-effort revocation: local disconnect must still succeed.
  }
}
