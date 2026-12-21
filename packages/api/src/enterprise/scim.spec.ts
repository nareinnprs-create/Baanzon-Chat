import { EventEmitter } from 'events';
import type { ScimGroupRecord, ScimUserRecord } from '@librechat/data-schemas';
import type { Response } from 'express';
import type { ScimRequest } from './scim';
import {
  applyGroupPatch,
  applyUserPatch,
  createScimAuthMiddleware,
  createScimHandlers,
  generateScimToken,
  hashScimToken,
  parseScimFilter,
  SCIM_CONTENT_TYPE,
  SCIM_LIST_SCHEMA,
  SCIM_USER_SCHEMA,
} from './scim';

function createRes() {
  const emitter = new EventEmitter();
  const json = jest.fn();
  const send = jest.fn();
  const end = jest.fn();
  const status = jest.fn().mockReturnValue({ json, send, end });
  const res = Object.assign(emitter, {
    locals: {},
    status,
    json,
    send,
    end,
    setHeader: jest.fn(),
    removeListener: emitter.removeListener.bind(emitter),
    headersSent: false,
  }) as unknown as Response & { locals: Record<string, unknown> };
  return { res, status, json, send, end };
}

function createReq(overrides: Partial<ScimRequest> = {}): ScimRequest {
  const req = {
    headers: {},
    params: {},
    query: {},
    body: {},
    baseUrl: '/scim/v2',
    protocol: 'https',
    get: (name: string) => (name.toLowerCase() === 'host' ? 'scim.example.test' : undefined),
    once: jest.fn(),
    removeListener: jest.fn(),
    ...overrides,
  };
  return req as unknown as ScimRequest;
}

const user: ScimUserRecord = {
  id: '507f1f77bcf86cd799439011',
  userName: 'ada@example.com',
  email: 'ada@example.com',
  name: 'Ada Lovelace',
  role: 'USER',
  active: true,
  externalId: 'ext-1',
  createdAt: '2025-01-01T00:00:00.000Z',
  updatedAt: '2025-01-02T00:00:00.000Z',
};

const group: ScimGroupRecord = {
  id: '507f1f77bcf86cd799439012',
  displayName: 'Engineering',
  memberIds: [user.id],
};

function createDeps(overrides: Record<string, unknown> = {}) {
  return {
    listUsers: jest.fn().mockResolvedValue({ users: [user], total: 1 }),
    getUser: jest.fn().mockResolvedValue(user),
    createUser: jest.fn().mockResolvedValue(user),
    updateUser: jest.fn().mockResolvedValue(user),
    deleteUser: jest.fn().mockResolvedValue(true),
    listGroups: jest.fn().mockResolvedValue({ groups: [group], total: 1 }),
    getGroup: jest.fn().mockResolvedValue(group),
    createGroup: jest.fn().mockResolvedValue(group),
    updateGroup: jest.fn().mockResolvedValue(group),
    deleteGroup: jest.fn().mockResolvedValue(true),
    resolveGroupMembers: jest.fn().mockResolvedValue([user]),
    defaultRole: 'USER',
    audit: jest.fn(),
    ...overrides,
  };
}

describe('SCIM token helpers', () => {
  it('generates a hashed token with a display prefix', () => {
    const generated = generateScimToken();
    expect(generated.token).toMatch(/^scim_[a-f0-9]{64}$/);
    expect(generated.tokenHash).toBe(hashScimToken(generated.token));
    expect(generated.tokenPrefix).toBe(generated.token.slice(0, 12));
    expect(generated.tokenHash).not.toContain(generated.token);
  });
});

describe('SCIM auth middleware', () => {
  const run = async (deps: Parameters<typeof createScimAuthMiddleware>[0], req: ScimRequest) => {
    const { res, status, json } = createRes();
    const next = jest.fn();
    await createScimAuthMiddleware(deps)(req, res, next);
    return { res, status, json, next };
  };

  it('rejects a missing bearer token', async () => {
    const { status, json, next } = await run({ findScimTokenByHash: jest.fn() }, createReq());
    expect(status).toHaveBeenCalledWith(401);
    expect(json.mock.calls[0][0].detail).toMatch(/bearer/i);
    expect(next).not.toHaveBeenCalled();
  });

  it('accepts a static bearer token and scopes it to the default tenant', async () => {
    const req = createReq({ headers: { authorization: 'Bearer static-secret' } });
    const { next, status } = await run(
      { findScimTokenByHash: jest.fn(), staticTokens: ['static-secret'], defaultTenantId: 't1' },
      req,
    );
    expect(status).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledTimes(1);
    expect(req.scimTenantId).toBe('t1');
    expect(req.scimAuthType).toBe('static');
  });

  it('accepts a stored token, applies its tenant and touches lastUsedAt', async () => {
    const token = generateScimToken();
    const findScimTokenByHash = jest.fn().mockResolvedValue({
      id: 'tok-1',
      tenantId: 'tenant-a',
    });
    const touchScimToken = jest.fn().mockResolvedValue(undefined);
    const req = createReq({ headers: { authorization: `Bearer ${token.token}` } });
    const { next } = await run({ findScimTokenByHash, touchScimToken }, req);
    expect(findScimTokenByHash).toHaveBeenCalledWith(token.tokenHash);
    expect(req.scimTenantId).toBe('tenant-a');
    expect(req.scimAuthType).toBe('token');
    expect(touchScimToken).toHaveBeenCalledWith('tok-1');
    expect(next).toHaveBeenCalled();
  });

  it('rejects revoked and expired tokens', async () => {
    const token = generateScimToken();
    const req = createReq({ headers: { authorization: `Bearer ${token.token}` } });
    const revoked = await run(
      {
        findScimTokenByHash: jest.fn().mockResolvedValue({
          id: 'tok-1',
          revokedAt: new Date(),
        }),
      },
      req,
    );
    expect(revoked.status).toHaveBeenCalledWith(401);
    const expired = await run(
      {
        findScimTokenByHash: jest.fn().mockResolvedValue({
          id: 'tok-1',
          expiresAt: new Date(Date.now() - 1000),
        }),
      },
      createReq({ headers: { authorization: `Bearer ${token.token}` } }),
    );
    expect(expired.status).toHaveBeenCalledWith(401);
  });

  it('returns 403 when SCIM is disabled', async () => {
    const { status, next } = await run(
      { findScimTokenByHash: jest.fn(), isEnabled: () => false },
      createReq({ headers: { authorization: 'Bearer x' } }),
    );
    expect(status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });
});

describe('SCIM filter and patch helpers', () => {
  it('parses eq and co filters and rejects unsupported syntax', () => {
    expect(parseScimFilter('userName eq "ada@example.com"')).toEqual({
      ok: true,
      filter: { attribute: 'userName', operator: 'eq', value: 'ada@example.com' },
    });
    expect(parseScimFilter('displayName co "Eng"')).toEqual({
      ok: true,
      filter: { attribute: 'displayName', operator: 'co', value: 'Eng' },
    });
    expect(parseScimFilter('userName sw "a"').ok).toBe(false);
    expect(parseScimFilter('').ok).toBe(true);
  });

  it('applies user patch operations for active, name and emails', () => {
    const result = applyUserPatch(user, {
      schemas: ['urn:ietf:params:scim:api:messages:2.0:PatchOp'],
      Operations: [
        { op: 'replace', path: 'active', value: false },
        { op: 'replace', path: 'name.givenName', value: 'Augusta' },
        { op: 'replace', path: 'name.familyName', value: 'King' },
        { op: 'replace', path: 'emails[type eq "work"].value', value: 'augusta@example.com' },
      ],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.input.active).toBe(false);
    expect(result.input.email).toBe('augusta@example.com');
    expect(result.input.name).toBe('Augusta King');
  });

  it('applies group member add/remove patch operations', () => {
    const added = applyGroupPatch(group, {
      Operations: [
        { op: 'add', path: 'members', value: [{ value: 'u2' }] },
        { op: 'replace', path: 'displayName', value: 'Platform' },
      ],
    });
    expect(added.ok).toBe(true);
    if (added.ok) {
      expect(added.input.displayName).toBe('Platform');
      expect(added.input.memberIds).toEqual([user.id, 'u2']);
    }
    const removed = applyGroupPatch(group, {
      Operations: [{ op: 'remove', path: 'members[value eq "507f1f77bcf86cd799439011"]' }],
    });
    expect(removed.ok).toBe(true);
    if (removed.ok) expect(removed.input.memberIds).toEqual([]);
  });
});

describe('SCIM handlers', () => {
  it('serves ServiceProviderConfig', async () => {
    const handlers = createScimHandlers(createDeps());
    const { res, status, json } = createRes();
    await handlers.serviceProviderConfig(createReq(), res);
    expect(res.setHeader).toHaveBeenCalledWith('Content-Type', SCIM_CONTENT_TYPE);
    expect(status).toHaveBeenCalledWith(200);
    expect(json.mock.calls[0][0]).toMatchObject({
      patch: { supported: true },
      filter: { supported: true, maxResults: 200 },
    });
  });

  it('lists users with pagination and SCIM list envelope', async () => {
    const deps = createDeps();
    const handlers = createScimHandlers(deps);
    const { res, status, json } = createRes();
    const req = createReq({
      scimTenantId: 'tenant-a',
      query: { filter: 'userName eq "ada@example.com"', startIndex: '1', count: '10' },
    });
    await handlers.listUsers(req, res);
    expect(deps.listUsers).toHaveBeenCalledWith('tenant-a', {
      filter: { attribute: 'userName', operator: 'eq', value: 'ada@example.com' },
      startIndex: 1,
      count: 10,
    });
    expect(status).toHaveBeenCalledWith(200);
    expect(json.mock.calls[0][0]).toMatchObject({
      schemas: [SCIM_LIST_SCHEMA],
      totalResults: 1,
      startIndex: 1,
      itemsPerPage: 1,
      Resources: [
        expect.objectContaining({
          schemas: [SCIM_USER_SCHEMA],
          id: user.id,
          userName: user.userName,
          active: true,
        }),
      ],
    });
  });

  it('rejects an invalid filter with 400', async () => {
    const handlers = createScimHandlers(createDeps());
    const { res, status } = createRes();
    await handlers.listUsers(createReq({ query: { filter: 'bad filter' } }), res);
    expect(status).toHaveBeenCalledWith(400);
  });

  it('creates a user, applies default role and emits an audit event', async () => {
    const deps = createDeps();
    const handlers = createScimHandlers(deps);
    const { res, status, json } = createRes();
    const req = createReq({
      scimTenantId: 'tenant-a',
      body: {
        userName: 'new@example.com',
        name: { givenName: 'New', familyName: 'User' },
        emails: [{ value: 'new@example.com', primary: true }],
        active: true,
      },
    });
    await handlers.createUser(req, res);
    expect(deps.createUser).toHaveBeenCalledWith('tenant-a', {
      userName: 'new@example.com',
      email: 'new@example.com',
      name: 'New User',
      active: true,
      role: 'USER',
    });
    expect(status).toHaveBeenCalledWith(201);
    expect(res.setHeader).toHaveBeenCalledWith(
      'Location',
      `https://scim.example.test/scim/v2/Users/${user.id}`,
    );
    expect(json.mock.calls[0][0].id).toBe(user.id);
    expect(deps.audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'enterprise.scim_user_provisioned',
        tenantId: 'tenant-a',
      }),
    );
  });

  it('maps duplicate key errors to 409', async () => {
    const deps = createDeps({
      createUser: jest.fn().mockRejectedValue(Object.assign(new Error('dup'), { code: 11000 })),
    });
    const handlers = createScimHandlers(deps);
    const { res, status } = createRes();
    await handlers.createUser(
      createReq({
        scimTenantId: 'tenant-a',
        body: { userName: 'dup@example.com', emails: [{ value: 'dup@example.com' }] },
      }),
      res,
    );
    expect(status).toHaveBeenCalledWith(409);
  });

  it('patches a user and returns 404 when missing', async () => {
    const deps = createDeps();
    const handlers = createScimHandlers(deps);
    const { res, status } = createRes();
    await handlers.patchUser(
      createReq({
        scimTenantId: 'tenant-a',
        params: { id: user.id },
        body: { Operations: [{ op: 'replace', path: 'active', value: false }] },
      }),
      res,
    );
    expect(deps.updateUser).toHaveBeenCalledWith('tenant-a', user.id, {
      userName: user.userName,
      email: user.email,
      name: user.name,
      active: false,
      role: 'USER',
      externalId: 'ext-1',
    });
    expect(status).toHaveBeenCalledWith(200);

    deps.getUser.mockResolvedValueOnce(null);
    const missing = createRes();
    await handlers.patchUser(createReq({ params: { id: user.id } }), missing.res);
    expect(missing.status).toHaveBeenCalledWith(404);
  });

  it('deletes a user with 204', async () => {
    const deps = createDeps();
    const handlers = createScimHandlers(deps);
    const { res, status, end } = createRes();
    await handlers.deleteUser(
      createReq({ scimTenantId: 'tenant-a', params: { id: user.id } }),
      res,
    );
    expect(deps.deleteUser).toHaveBeenCalledWith('tenant-a', user.id);
    expect(status).toHaveBeenCalledWith(204);
    expect(end).toHaveBeenCalled();
  });

  it('lists, creates, patches and deletes groups', async () => {
    const deps = createDeps();
    const handlers = createScimHandlers(deps);

    const list = createRes();
    await handlers.listGroups(createReq({ scimTenantId: 'tenant-a' }), list.res);
    expect(deps.listGroups).toHaveBeenCalled();
    expect(deps.resolveGroupMembers).toHaveBeenCalledWith('tenant-a', group.memberIds);
    expect(list.json.mock.calls[0][0].Resources[0]).toMatchObject({
      displayName: 'Engineering',
      members: [expect.objectContaining({ value: user.id })],
    });

    const created = createRes();
    await handlers.createGroup(
      createReq({
        scimTenantId: 'tenant-a',
        body: {
          displayName: 'Ops',
          members: [{ value: user.id }],
        },
      }),
      created.res,
    );
    expect(deps.createGroup).toHaveBeenCalledWith('tenant-a', {
      displayName: 'Ops',
      memberIds: [user.id],
    });
    expect(created.status).toHaveBeenCalledWith(201);

    const patched = createRes();
    await handlers.patchGroup(
      createReq({
        scimTenantId: 'tenant-a',
        params: { id: group.id },
        body: { Operations: [{ op: 'replace', path: 'displayName', value: 'Platform' }] },
      }),
      patched.res,
    );
    expect(deps.updateGroup).toHaveBeenCalledWith('tenant-a', group.id, {
      displayName: 'Platform',
      memberIds: [user.id],
    });

    const deleted = createRes();
    await handlers.deleteGroup(
      createReq({ scimTenantId: 'tenant-a', params: { id: group.id } }),
      deleted.res,
    );
    expect(deps.deleteGroup).toHaveBeenCalledWith('tenant-a', group.id);
    expect(deleted.status).toHaveBeenCalledWith(204);
  });
});
