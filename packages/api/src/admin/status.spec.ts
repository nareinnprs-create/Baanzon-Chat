import type { Response } from 'express';
import type { ServerRequest } from '~/types/http';
import {
  createAdminStatusHandlers,
  summarizeAdminConfigStatus,
  summarizeAdminSsoStatus,
} from './status';

const NOW = new Date('2026-12-26T12:00:00.000Z');

function mockResponse() {
  const state: { statusCode: number; body: Record<string, unknown> | undefined } = {
    statusCode: 200,
    body: undefined,
  };
  const res = {
    status(code: number) {
      state.statusCode = code;
      return res;
    },
    json(value: Record<string, unknown>) {
      state.body = value;
      return res;
    },
  };
  return { res: res as unknown as Response, state };
}

function request(overrides: Record<string, unknown> = {}): ServerRequest {
  return {
    user: { id: 'admin-1', role: 'ADMIN' },
    ...overrides,
  } as unknown as ServerRequest;
}

describe('summarizeAdminConfigStatus', () => {
  it('returns a secret-free whitelisted config summary', () => {
    const summary = summarizeAdminConfigStatus(
      {
        config: {
          registration: { registrationEnabled: true, emailLoginEnabled: false },
          india: { enforcement: { enabled: true } },
          enterprise: {
            scim: { enabled: false, bearerToken: 'super-secret' },
            retention: { defaultAuditDays: 365 },
          },
          langfuse: { secretKey: 'do-not-leak' },
        },
      },
      {
        UPI_VPA: 'shop@upi',
        UPI_PROVIDER: 'razorpay',
        LANGFUSE_PUBLIC_KEY: 'pk',
        LANGFUSE_SECRET_KEY: 'sk',
        MEILI_HOST: 'http://meili:7700',
      } as NodeJS.ProcessEnv,
    );
    expect(summary).toEqual({
      registrationEnabled: true,
      emailLoginEnabled: false,
      upiConfigured: true,
      indiaEnforcementEnabled: true,
      enterpriseScimEnabled: false,
      enterpriseRetentionConfigured: true,
      langfuseConfigured: true,
      searchConfigured: true,
    });
    const serialized = JSON.stringify(summary);
    expect(serialized).not.toContain('super-secret');
    expect(serialized).not.toContain('do-not-leak');
    expect(serialized).not.toContain('shop@upi');
  });

  it('lets the env flag override config and defaults safely when config is absent', () => {
    expect(
      summarizeAdminConfigStatus({ india: { enforcement: { enabled: false } } }, {
        INDIA_ENFORCEMENT_ENABLED: 'false',
      } as NodeJS.ProcessEnv),
    ).toMatchObject({ indiaEnforcementEnabled: false, enterpriseScimEnabled: true });
    expect(summarizeAdminConfigStatus(undefined, {} as NodeJS.ProcessEnv)).toEqual({
      registrationEnabled: null,
      emailLoginEnabled: null,
      upiConfigured: false,
      indiaEnforcementEnabled: false,
      enterpriseScimEnabled: true,
      enterpriseRetentionConfigured: false,
      langfuseConfigured: false,
      searchConfigured: false,
    });
  });
});

describe('summarizeAdminSsoStatus', () => {
  it('derives per-provider availability without leaking secrets or URLs', () => {
    const summary = summarizeAdminSsoStatus({ registration: { registrationEnabled: false } }, {
      GOOGLE_CLIENT_ID: 'google-id',
      GOOGLE_CLIENT_SECRET: 'google-secret',
      GITHUB_CLIENT_ID: 'gh-id',
      GITHUB_CLIENT_SECRET: 'gh-secret',
      OPENID_CLIENT_ID: 'oidc-id',
      OPENID_CLIENT_SECRET: 'oidc-secret',
      OPENID_ISSUER: 'https://issuer.example.com',
      OPENID_SESSION_SECRET: 'session-secret',
      SAML_ENTRY_POINT: 'https://saml.example.com',
      SAML_ISSUER: 'saml-issuer',
      SAML_CERT: 'cert-body',
      SAML_SESSION_SECRET: 'saml-secret',
      LDAP_URL: 'ldap://ldap.example.com',
      LDAP_USER_SEARCH_BASE: 'dc=example,dc=com',
      ALLOW_SOCIAL_LOGIN: 'true',
    } as NodeJS.ProcessEnv);
    expect(summary).toEqual({
      emailLoginEnabled: true,
      socialLoginEnabled: true,
      registrationEnabled: false,
      providers: [
        { id: 'google', enabled: true },
        { id: 'github', enabled: true },
        { id: 'discord', enabled: false },
        { id: 'facebook', enabled: false },
        { id: 'apple', enabled: false },
        { id: 'openid', enabled: true },
        { id: 'saml', enabled: false },
        { id: 'ldap', enabled: true },
      ],
    });
    const serialized = JSON.stringify(summary);
    for (const secret of [
      'google-secret',
      'gh-secret',
      'oidc-secret',
      'session-secret',
      'saml-secret',
      'cert-body',
      'issuer.example.com',
      'ldap.example.com',
    ]) {
      expect(serialized).not.toContain(secret);
    }
  });

  it('enables SAML when OpenID is not configured and Apple only with all credentials', () => {
    const summary = summarizeAdminSsoStatus(undefined, {
      SAML_ENTRY_POINT: 'https://saml',
      SAML_ISSUER: 'issuer',
      SAML_CERT: 'cert',
      SAML_SESSION_SECRET: 'secret',
      APPLE_CLIENT_ID: 'id',
      APPLE_TEAM_ID: 'team',
      APPLE_KEY_ID: 'key',
      APPLE_PRIVATE_KEY_PATH: '/key.p8',
      ALLOW_EMAIL_LOGIN: 'false',
    } as NodeJS.ProcessEnv);
    expect(summary.emailLoginEnabled).toBe(false);
    expect(summary.providers.find((provider) => provider.id === 'saml')?.enabled).toBe(true);
    expect(summary.providers.find((provider) => provider.id === 'apple')?.enabled).toBe(true);
  });
});

describe('createAdminStatusHandlers', () => {
  it('returns 401 without an authenticated admin caller', async () => {
    const handlers = createAdminStatusHandlers({
      pingDatabase: async () => true,
      env: {} as NodeJS.ProcessEnv,
    });
    const { res, state } = mockResponse();
    await handlers.getStatus(request({ user: undefined }), res);
    expect(state.statusCode).toBe(401);
    expect(state.body).toEqual({ error: 'Authentication required' });
  });

  it('returns ok status with database and sanitized config summary', async () => {
    const handlers = createAdminStatusHandlers({
      pingDatabase: async () => true,
      getConfig: async () => ({
        registration: { registrationEnabled: true, emailLoginEnabled: true },
      }),
      env: {
        NODE_ENV: 'production',
        UPI_VPA: 'shop@upi',
        UPI_PROVIDER: 'razorpay',
      } as NodeJS.ProcessEnv,
      now: () => NOW,
      version: '1.2.3',
      uptimeSeconds: () => 42,
    });
    const { res, state } = mockResponse();
    await handlers.getStatus(request(), res);
    expect(state.statusCode).toBe(200);
    expect(state.body).toEqual({
      status: 'ok',
      time: NOW.toISOString(),
      uptimeSeconds: 42,
      version: '1.2.3',
      environment: 'production',
      dependencies: { database: 'ok' },
      config: {
        registrationEnabled: true,
        emailLoginEnabled: true,
        upiConfigured: true,
        indiaEnforcementEnabled: false,
        enterpriseScimEnabled: true,
        enterpriseRetentionConfigured: false,
        langfuseConfigured: false,
        searchConfigured: false,
      },
    });
  });

  it('returns secret-free per-provider SSO status for admins', async () => {
    const handlers = createAdminStatusHandlers({
      pingDatabase: async () => true,
      getConfig: async () => ({ registration: { registrationEnabled: true } }),
      env: {
        GOOGLE_CLIENT_ID: 'id',
        GOOGLE_CLIENT_SECRET: 'do-not-leak',
      } as NodeJS.ProcessEnv,
    });
    const { res, state } = mockResponse();
    await handlers.getSsoStatus(request(), res);
    expect(state.statusCode).toBe(200);
    expect(state.body).toEqual({
      sso: expect.objectContaining({
        registrationEnabled: true,
        providers: expect.arrayContaining([{ id: 'google', enabled: true }]),
      }),
    });
    expect(JSON.stringify(state.body)).not.toContain('do-not-leak');
  });

  it('requires an authenticated admin caller for SSO status', async () => {
    const handlers = createAdminStatusHandlers({
      pingDatabase: async () => true,
      env: {} as NodeJS.ProcessEnv,
    });
    const { res, state } = mockResponse();
    await handlers.getSsoStatus(request({ user: undefined }), res);
    expect(state.statusCode).toBe(401);
  });

  it('degrades cleanly when the database ping or config read fails', async () => {
    const handlers = createAdminStatusHandlers({
      pingDatabase: async () => {
        throw new Error('mongo down');
      },
      getConfig: async () => {
        throw new Error('config down');
      },
      env: {} as NodeJS.ProcessEnv,
      now: () => NOW,
    });
    const { res, state } = mockResponse();
    await handlers.getStatus(request(), res);
    expect(state.statusCode).toBe(200);
    expect(state.body).toMatchObject({
      status: 'degraded',
      dependencies: { database: 'down' },
      config: { registrationEnabled: null },
    });
  });
});
