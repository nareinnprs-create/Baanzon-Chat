import type { ConnectorFetch } from './types';
import {
  buildAuthorizeUrl,
  createOAuthState,
  exchangeAuthorizationCode,
  refreshOAuthToken,
  sanitizeReturnTo,
  verifyOAuthState,
} from './oauth';
import { getConnectorOAuthConfig, getConnectorProviderDefinition } from './providers';

const SECRET = 'test-oauth-state-secret';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('connector OAuth state', () => {
  it('round-trips a signed state payload', () => {
    const now = 1_700_000_000_000;
    const token = createOAuthState(
      { userId: 'user-1', provider: 'slack', returnTo: '/connectors?tab=browse' },
      SECRET,
      now,
      60_000,
    );
    const payload = verifyOAuthState(token, SECRET, {
      expectedProvider: 'slack',
      now: now + 1_000,
    });
    expect(payload).toMatchObject({
      userId: 'user-1',
      provider: 'slack',
      returnTo: '/connectors?tab=browse',
      issuedAt: now,
      expiresAt: now + 60_000,
    });
    expect(payload.nonce).toHaveLength(32);
  });

  it('rejects tampered, expired and wrong-provider states', () => {
    const now = 1_700_000_000_000;
    const token = createOAuthState({ userId: 'user-1', provider: 'github' }, SECRET, now, 60_000);

    expect(() => verifyOAuthState(`${token}x`, SECRET, { now })).toThrow('signature mismatch');
    expect(() => verifyOAuthState(token, 'other-secret', { now })).toThrow('signature mismatch');
    expect(() => verifyOAuthState(token, SECRET, { now: now + 60_001 })).toThrow('state expired');
    expect(() => verifyOAuthState(token, SECRET, { expectedProvider: 'slack', now })).toThrow(
      'provider mismatch',
    );
    expect(() => verifyOAuthState('', SECRET, { now })).toThrow('malformed token');
  });

  it('fails closed when the signing secret is missing', () => {
    expect(() => createOAuthState({ userId: 'user-1', provider: 'slack' }, '')).toThrow(
      expect.objectContaining({ code: 'unavailable', status: 503 }),
    );
    expect(() => verifyOAuthState('token.signature', '')).toThrow(
      expect.objectContaining({ code: 'unavailable', status: 503 }),
    );
  });

  it('sanitizes return paths to relative in-app paths', () => {
    expect(sanitizeReturnTo('/connectors?tab=browse')).toBe('/connectors?tab=browse');
    expect(sanitizeReturnTo('https://evil.example')).toBeNull();
    expect(sanitizeReturnTo('//evil.example')).toBeNull();
    expect(sanitizeReturnTo('/\\evil.example')).toBeNull();
    expect(sanitizeReturnTo('/path\r\nSet-Cookie: x=1')).toBeNull();
    expect(sanitizeReturnTo(123)).toBeNull();
  });
});

describe('authorize URL and token exchange', () => {
  it('builds provider authorize URLs with scopes and extra params', () => {
    const google = getConnectorProviderDefinition('google-drive');
    const url = new URL(
      buildAuthorizeUrl(google, {
        clientId: 'client-id',
        redirectUri: 'https://app.example/api/connectors/google-drive/oauth/callback',
        state: 'state-token',
      }),
    );
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('client_id')).toBe('client-id');
    expect(url.searchParams.get('state')).toBe('state-token');
    expect(url.searchParams.get('access_type')).toBe('offline');
    expect(url.searchParams.get('scope')).toContain('drive.readonly');

    const notion = getConnectorProviderDefinition('notion');
    const notionUrl = new URL(
      buildAuthorizeUrl(notion, {
        clientId: 'notion-id',
        redirectUri: 'https://app.example/callback',
        state: 's',
      }),
    );
    expect(notionUrl.searchParams.get('owner')).toBe('user');
    expect(notionUrl.searchParams.get('scope')).toBeNull();
  });

  it('exchanges an authorization code and parses token expiry', async () => {
    const definition = getConnectorProviderDefinition('github');
    const config = getConnectorOAuthConfig('github', {
      CONNECTORS_GITHUB_CLIENT_ID: 'gh-id',
      CONNECTORS_GITHUB_CLIENT_SECRET: 'gh-secret',
    } as NodeJS.ProcessEnv);
    const fetchImpl = jest.fn(async () =>
      jsonResponse({
        access_token: 'gho_access',
        refresh_token: 'ghr_refresh',
        token_type: 'bearer',
        scope: 'repo,read:user',
        expires_in: 3600,
      }),
    ) as unknown as ConnectorFetch;

    const now = new Date('2026-01-01T00:00:00.000Z');
    const tokens = await exchangeAuthorizationCode({
      definition,
      config,
      code: 'auth-code',
      redirectUri: 'https://app.example/api/connectors/github/oauth/callback',
      fetchImpl,
      now: () => now,
    });

    expect(tokens).toEqual({
      accessToken: 'gho_access',
      refreshToken: 'ghr_refresh',
      tokenType: 'bearer',
      scopes: ['repo', 'read:user'],
      expiresAt: new Date('2026-01-01T01:00:00.000Z'),
    });
    const [url, init] = (fetchImpl as unknown as jest.Mock).mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://github.com/login/oauth/access_token');
    expect(init.method).toBe('POST');
    expect(String(init.body)).toContain('grant_type=authorization_code');
    expect(String(init.body)).toContain('code=auth-code');
  });

  it('uses HTTP Basic auth for Notion token exchange', async () => {
    const definition = getConnectorProviderDefinition('notion');
    const config = getConnectorOAuthConfig('notion', {
      CONNECTORS_NOTION_CLIENT_ID: 'notion-id',
      CONNECTORS_NOTION_CLIENT_SECRET: 'notion-secret',
    } as NodeJS.ProcessEnv);
    const fetchImpl = jest.fn(async () =>
      jsonResponse({ access_token: 'notion-token', token_type: 'bearer' }),
    ) as unknown as ConnectorFetch;

    const tokens = await exchangeAuthorizationCode({
      definition,
      config,
      code: 'code-1',
      redirectUri: 'https://app.example/callback',
      fetchImpl,
    });
    expect(tokens.accessToken).toBe('notion-token');
    expect(tokens.expiresAt).toBeNull();

    const [, init] = (fetchImpl as unknown as jest.Mock).mock.calls[0] as [string, RequestInit];
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe(
      `Basic ${Buffer.from('notion-id:notion-secret').toString('base64')}`,
    );
    expect(JSON.parse(String(init.body))).toMatchObject({
      grant_type: 'authorization_code',
      code: 'code-1',
    });
  });

  it('refreshes an access token and surfaces provider errors', async () => {
    const definition = getConnectorProviderDefinition('slack');
    const config = getConnectorOAuthConfig('slack', {
      CONNECTORS_SLACK_CLIENT_ID: 'slack-id',
      CONNECTORS_SLACK_CLIENT_SECRET: 'slack-secret',
    } as NodeJS.ProcessEnv);
    const fetchImpl = jest.fn(async () =>
      jsonResponse({
        ok: true,
        access_token: 'xoxb-new',
        refresh_token: 'xoxe-new',
        expires_in: 7200,
      }),
    ) as unknown as ConnectorFetch;
    const tokens = await refreshOAuthToken({
      definition,
      config,
      refreshToken: 'xoxe-old',
      fetchImpl,
      now: () => new Date('2026-01-01T00:00:00.000Z'),
    });
    expect(tokens.accessToken).toBe('xoxb-new');
    expect(tokens.refreshToken).toBe('xoxe-new');

    const failing = jest.fn(async () =>
      jsonResponse({ ok: false, error: 'invalid_refresh_token' }),
    ) as unknown as ConnectorFetch;
    await expect(
      refreshOAuthToken({
        definition,
        config,
        refreshToken: 'xoxe-old',
        fetchImpl: failing,
      }),
    ).rejects.toMatchObject({ code: 'oauth_failed', message: 'invalid_refresh_token' });
  });
});
