import type { Response } from 'express';
import type { ServerRequest } from '~/types/http';
import { createSsoHandlers, DEFAULT_SSO_ROLE_MAPPING } from './sso';

function createReq(overrides: Partial<ServerRequest> = {}): ServerRequest {
  return {
    query: {},
    params: {},
    body: {},
    headers: {},
    user: {
      _id: { toString: () => '507f1f77bcf86cd799439099' },
      id: '507f1f77bcf86cd799439099',
      role: 'ADMIN',
      tenantId: 'tenant-a',
      name: 'Admin',
    },
    ...overrides,
  } as unknown as ServerRequest;
}

function createRes() {
  const json = jest.fn();
  const status = jest.fn().mockReturnValue({ json });
  const res = { status, json } as unknown as Response;
  return { res, status, json };
}

describe('SSO config and role mapping handlers', () => {
  it('returns sanitized provider status and default role mapping', async () => {
    const deps = {
      getRoleMapping: jest.fn().mockResolvedValue(null),
      setRoleMapping: jest.fn(),
      env: {
        GOOGLE_CLIENT_ID: 'id',
        GOOGLE_CLIENT_SECRET: 'secret',
        OPENID_CLIENT_ID: 'oid',
        OPENID_CLIENT_SECRET: 'osecret',
        OPENID_ISSUER: 'https://idp.example',
        OPENID_SESSION_SECRET: 'sess',
      } as NodeJS.ProcessEnv,
    };
    const handlers = createSsoHandlers(deps);
    const { res, status, json } = createRes();
    await handlers.getSso(createReq(), res);
    expect(status).toHaveBeenCalledWith(200);
    const body = json.mock.calls[0][0];
    expect(body.roleMapping).toEqual(DEFAULT_SSO_ROLE_MAPPING);
    expect(body.providers).toEqual(
      expect.arrayContaining([
        { id: 'google', enabled: true },
        { id: 'openid', enabled: true },
        { id: 'saml', enabled: false },
      ]),
    );
    expect(JSON.stringify(body)).not.toContain('osecret');
    expect(JSON.stringify(body)).not.toContain('"secret"');
  });

  it('validates and persists role mapping, auditing changes', async () => {
    const setRoleMapping = jest.fn(async (_tenant, mapping) => mapping);
    const audit = jest.fn();
    const deps = {
      getRoleMapping: jest.fn(),
      setRoleMapping,
      checkRoleExists: jest.fn(async (role) => role === 'USER' || role === 'ADMIN'),
      audit,
    };
    const handlers = createSsoHandlers(deps);

    const bad = createRes();
    await handlers.setRoleMapping(
      createReq({ body: { defaultRole: 'GHOST', mappings: {} } }),
      bad.res,
    );
    expect(bad.status).toHaveBeenCalledWith(400);
    expect(setRoleMapping).not.toHaveBeenCalled();

    const good = createRes();
    await handlers.setRoleMapping(
      createReq({ body: { defaultRole: 'USER', mappings: { 'idp-admins': 'ADMIN' } } }),
      good.res,
    );
    expect(good.status).toHaveBeenCalledWith(200);
    expect(setRoleMapping).toHaveBeenCalledWith('tenant-a', {
      defaultRole: 'USER',
      mappings: { 'idp-admins': 'ADMIN' },
    });
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'enterprise.sso_role_mapping_updated',
        metadata: { defaultRole: 'USER', mappingCount: 1 },
      }),
    );
  });
});
