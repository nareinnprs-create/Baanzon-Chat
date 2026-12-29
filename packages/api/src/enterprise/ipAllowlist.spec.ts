import type { Response } from 'express';
import type { ServerRequest } from '~/types/http';
import {
  createIpAllowlistHandlers,
  evaluateIpAllowlist,
  extractRequestIp,
  ipMatchesCidr,
  isIpAllowed,
  normalizeAllowlistEntries,
  parseCidr,
  parseIp,
} from './ipAllowlist';

describe('IP / CIDR parsing', () => {
  it('parses IPv4 and IPv6 including mapped and bracketed forms', () => {
    expect(parseIp('203.0.113.7')).toEqual({ family: 4, value: 0xcb007107 });
    expect(parseIp('::1')).toEqual({ family: 6, groups: [0, 0, 0, 0, 0, 0, 0, 1] });
    expect(parseIp('::ffff:203.0.113.7')).toEqual({ family: 4, value: 0xcb007107 });
    expect(parseIp('::ffff:cb00:7107')).toEqual({ family: 4, value: 0xcb007107 });
    expect(parseIp('2001:db8::1')).toEqual({
      family: 6,
      groups: [0x2001, 0x0db8, 0, 0, 0, 0, 0, 1],
    });
    expect(parseIp('[2001:db8::1]')).toEqual({
      family: 6,
      groups: [0x2001, 0x0db8, 0, 0, 0, 0, 0, 1],
    });
  });

  it('rejects malformed addresses and CIDRs', () => {
    for (const bad of [
      '',
      '999.1.1.1',
      '01.2.3.4',
      '1.2.3',
      '1.2.3.4.5',
      '::1::2',
      'fe80::1%eth0',
    ]) {
      expect(parseIp(bad)).toBeNull();
    }
    for (const bad of [
      '10.0.0.0/33',
      '10.0.0.0/-1',
      '10.0.0.0/abc',
      '2001:db8::/129',
      '10.0.0.1/24/1',
      '10.0.0.1 10.0.0.2',
      '',
    ]) {
      expect(parseCidr(bad)).toBeNull();
    }
  });

  it('matches IPv4, IPv6 and IPv4-mapped addresses against CIDRs', () => {
    expect(isIpAllowed('10.1.2.3', ['10.0.0.0/8'])).toBe(true);
    expect(isIpAllowed('11.1.2.3', ['10.0.0.0/8'])).toBe(false);
    expect(isIpAllowed('10.1.2.3', ['10.1.2.3'])).toBe(true);
    expect(isIpAllowed('10.1.2.4', ['10.1.2.3'])).toBe(false);
    expect(isIpAllowed('203.0.113.7', ['0.0.0.0/0'])).toBe(true);
    expect(isIpAllowed('203.0.113.7', ['10.0.0.0/8'])).toBe(false);
    expect(isIpAllowed('2001:db8::1', ['2001:db8::/32'])).toBe(true);
    expect(isIpAllowed('2001:db9::1', ['2001:db8::/32'])).toBe(false);
    expect(isIpAllowed('::ffff:10.1.2.3', ['10.0.0.0/8'])).toBe(true);
    expect(isIpAllowed('10.1.2.3', ['::ffff:10.0.0.0/104'])).toBe(true);
    expect(isIpAllowed('2001:db8:abcd:12ff::1', ['2001:db8:abcd:1200::/56'])).toBe(true);
    expect(isIpAllowed('2001:db8:abcd:1300::1', ['2001:db8:abcd:1200::/56'])).toBe(false);
    const ip = parseIp('10.1.2.3')!;
    expect(ipMatchesCidr(ip, parseCidr('10.1.2.0/24')!)).toBe(true);
  });

  it('normalizes comma/space separated entries and rejects empty lists', () => {
    expect(normalizeAllowlistEntries('10.0.0.0/8, 10.0.0.0/8  192.168.0.0/16')).toEqual([
      '10.0.0.0/8',
      '192.168.0.0/16',
    ]);
    expect(isIpAllowed('10.1.2.3', [])).toBe(false);
    expect(isIpAllowed('not-an-ip', ['0.0.0.0/0'])).toBe(false);
    expect(isIpAllowed('10.1.2.3', ['bogus'])).toBe(false);
  });
});

describe('evaluateIpAllowlist', () => {
  const userPolicy = {
    id: 'p-user',
    scope: 'user' as const,
    targetId: 'u1',
    cidrs: ['198.51.100.0/24'],
    enabled: true,
  };
  const workspacePolicy = {
    id: 'p-ws',
    scope: 'workspace' as const,
    targetId: 'tenant-a',
    cidrs: ['10.0.0.0/8'],
    enabled: true,
  };

  it('allows everything when no rule applies', () => {
    expect(evaluateIpAllowlist({ ip: '203.0.113.9', userId: 'u1', tenantId: 'tenant-a' })).toEqual({
      allowed: true,
      configured: false,
    });
  });

  it('prefers user over workspace over global', () => {
    expect(
      evaluateIpAllowlist({
        ip: '198.51.100.5',
        userId: 'u1',
        tenantId: 'tenant-a',
        globalEntries: ['192.0.2.0/24'],
        policies: [workspacePolicy, userPolicy],
      }),
    ).toMatchObject({ allowed: true, configured: true, source: 'user', policyId: 'p-user' });

    expect(
      evaluateIpAllowlist({
        ip: '198.51.100.5',
        userId: 'u1',
        tenantId: 'tenant-a',
        globalEntries: ['192.0.2.0/24'],
        policies: [workspacePolicy],
      }),
    ).toMatchObject({
      allowed: false,
      configured: true,
      source: 'workspace',
      code: 'ip_not_allowed',
    });

    expect(
      evaluateIpAllowlist({
        ip: '192.0.2.8',
        userId: 'u2',
        tenantId: 'tenant-b',
        globalEntries: ['192.0.2.0/24'],
        policies: [workspacePolicy, userPolicy],
      }),
    ).toMatchObject({ allowed: true, source: 'global' });
  });

  it('fails closed for empty, invalid and disabled rules', () => {
    expect(
      evaluateIpAllowlist({
        ip: '10.0.0.1',
        userId: 'u1',
        policies: [{ ...userPolicy, cidrs: [] }],
      }),
    ).toMatchObject({ allowed: false, reason: 'empty_allowlist' });
    expect(
      evaluateIpAllowlist({
        ip: '10.0.0.1',
        userId: 'u1',
        policies: [{ ...userPolicy, cidrs: ['not-a-cidr'] }],
      }),
    ).toMatchObject({ allowed: false, code: 'ip_allowlist_invalid' });
    expect(
      evaluateIpAllowlist({
        ip: 'garbage',
        userId: 'u1',
        policies: [userPolicy],
      }),
    ).toMatchObject({ allowed: false, code: 'ip_unparseable' });
    expect(
      evaluateIpAllowlist({
        ip: '203.0.113.9',
        userId: 'u1',
        policies: [{ ...userPolicy, enabled: false }],
      }),
    ).toEqual({ allowed: true, configured: false });
  });

  it('extracts client IP from req.ip, socket or forwarded header', () => {
    expect(extractRequestIp({ ip: '10.0.0.1' })).toBe('10.0.0.1');
    expect(extractRequestIp({ socket: { remoteAddress: '::1' } })).toBe('::1');
    expect(extractRequestIp({ headers: { 'x-forwarded-for': '203.0.113.1, 10.0.0.1' } })).toBe(
      '203.0.113.1',
    );
    expect(extractRequestIp({ headers: {} })).toBe('');
  });
});

describe('createIpAllowlistHandlers', () => {
  const policy = {
    id: '507f1f77bcf86cd799439011',
    scope: 'user' as const,
    targetId: 'u1',
    cidrs: ['10.0.0.0/8'],
    enabled: true,
  };

  function req(overrides: Record<string, unknown> = {}): ServerRequest {
    return {
      params: {},
      body: {},
      headers: {},
      user: { id: 'admin-1', role: 'ADMIN', tenantId: 'tenant-a', name: 'Admin' },
      ...overrides,
    } as unknown as ServerRequest;
  }

  function res() {
    const json = jest.fn();
    const status = jest.fn().mockReturnValue({ json });
    return { res: { status, json } as unknown as Response, status, json };
  }

  function deps(overrides: Record<string, unknown> = {}) {
    return {
      listPolicies: jest.fn().mockResolvedValue([policy]),
      upsertPolicy: jest.fn().mockResolvedValue(policy),
      deletePolicy: jest.fn().mockResolvedValue(policy),
      getGlobal: jest.fn().mockReturnValue({ entries: ['192.0.2.0/24'] }),
      isEnforcementEnabled: jest.fn().mockReturnValue(true),
      audit: jest.fn(),
      ...overrides,
    };
  }

  it('lists policies with global config and enforcement flag', async () => {
    const d = deps();
    const handlers = createIpAllowlistHandlers(d);
    const { res: r, status, json } = res();
    await handlers.listPolicies(req(), r);
    expect(status).toHaveBeenCalledWith(200);
    expect(json).toHaveBeenCalledWith({
      policies: [policy],
      global: { enabled: true, entries: ['192.0.2.0/24'] },
      enforcementEnabled: true,
    });
  });

  it('upserts normalized CIDRs and audits', async () => {
    const d = deps();
    const handlers = createIpAllowlistHandlers(d);
    const { res: r, status } = res();
    await handlers.upsertPolicy(
      req({ body: { scope: 'user', targetId: ' u1 ', cidrs: '10.0.0.0/8, 10.0.0.0/8' } }),
      r,
    );
    expect(d.upsertPolicy).toHaveBeenCalledWith('tenant-a', {
      scope: 'user',
      targetId: 'u1',
      cidrs: ['10.0.0.0/8'],
      enabled: true,
      updatedBy: 'admin-1',
    });
    expect(d.audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'enterprise.ip_allowlist_updated',
        metadata: expect.objectContaining({ cidrCount: 1, enabled: true }),
      }),
    );
    expect(status).toHaveBeenCalledWith(200);
  });

  it('blocks an admin from locking their own session out and audits it', async () => {
    const d = deps();
    const handlers = createIpAllowlistHandlers(d);
    const blocked = res();
    await handlers.upsertPolicy(
      req({
        ip: '203.0.113.9',
        body: {
          scope: 'user',
          targetId: 'admin-1',
          cidrs: ['198.51.100.0/24'],
          enabled: true,
        },
      }),
      blocked.res,
    );
    expect(d.upsertPolicy).not.toHaveBeenCalled();
    expect(blocked.status).toHaveBeenCalledWith(409);
    expect(blocked.json).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'ip_allowlist_lockout' }),
    );
    expect(d.audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'enterprise.ip_allowlist_lockout_blocked',
        outcome: 'failure',
      }),
    );

    const allowed = res();
    await handlers.upsertPolicy(
      req({
        ip: '203.0.113.9',
        body: {
          scope: 'user',
          targetId: 'admin-1',
          cidrs: ['203.0.113.0/24'],
          enabled: true,
        },
      }),
      allowed.res,
    );
    expect(d.upsertPolicy).toHaveBeenCalledTimes(1);
    expect(allowed.status).toHaveBeenCalledWith(200);
  });

  it('rejects invalid CIDRs, empty enabled lists and bad scopes', async () => {
    const d = deps();
    const handlers = createIpAllowlistHandlers(d);
    for (const body of [
      { scope: 'user', targetId: 'u1', cidrs: ['10.0.0.0/33'] },
      { scope: 'user', targetId: 'u1', cidrs: [] },
      { scope: 'org', targetId: 'u1', cidrs: ['10.0.0.0/8'] },
      { scope: 'user', targetId: '', cidrs: ['10.0.0.0/8'] },
      { scope: 'user', targetId: 'u1', cidrs: ['10.0.0.0/8'], enabled: 'yes' },
    ]) {
      const { res: r, status } = res();
      await handlers.upsertPolicy(req({ body }), r);
      expect(status).toHaveBeenCalledWith(400);
    }
    expect(d.upsertPolicy).not.toHaveBeenCalled();
  });

  it('deletes a policy and returns 404 when missing', async () => {
    const d = deps();
    const handlers = createIpAllowlistHandlers(d);
    const ok = res();
    await handlers.deletePolicy(req({ params: { id: 'p1' } }), ok.res);
    expect(d.deletePolicy).toHaveBeenCalledWith('tenant-a', 'p1');
    expect(ok.status).toHaveBeenCalledWith(200);
    expect(d.audit).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'enterprise.ip_allowlist_deleted' }),
    );

    d.deletePolicy.mockResolvedValueOnce(null);
    const missing = res();
    await handlers.deletePolicy(req({ params: { id: 'p2' } }), missing.res);
    expect(missing.status).toHaveBeenCalledWith(404);
  });
});
