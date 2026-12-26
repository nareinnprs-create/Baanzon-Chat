import type { Response } from 'express';
import type { ServerRequest } from '~/types/http';
import { createAdminStatusHandlers, summarizeAdminConfigStatus } from './status';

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
