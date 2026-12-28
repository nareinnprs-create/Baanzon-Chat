const { createIpAllowlistMiddleware, resetIpAllowlistCache } = require('./ipAllowlist');

function mockRes() {
  const json = jest.fn();
  const status = jest.fn().mockReturnValue({ json });
  return { res: { status, json }, status, json };
}

function req(overrides = {}) {
  return {
    ip: '10.1.2.3',
    headers: {},
    originalUrl: '/api/convos',
    user: { id: 'u1', tenantId: 'tenant-a', name: 'User' },
    ...overrides,
  };
}

const logger = { error: jest.fn(), warn: jest.fn(), debug: jest.fn() };
const extractIp = (request) => request.ip || '';

function allowedVerdict() {
  return { allowed: true, configured: true, source: 'global' };
}

function deniedVerdict(overrides = {}) {
  return {
    allowed: false,
    configured: true,
    source: 'global',
    reason: 'ip_not_allowed',
    code: 'ip_not_allowed',
    ...overrides,
  };
}

describe('IP allowlist middleware', () => {
  beforeEach(() => {
    resetIpAllowlistCache();
    jest.clearAllMocks();
  });

  it('passes through when nothing is configured', async () => {
    const evaluate = jest.fn();
    const loadPolicies = jest.fn();
    const mw = createIpAllowlistMiddleware({
      env: {},
      api: () => ({ evaluateIpAllowlist: evaluate, extractRequestIp: extractIp }),
      loadPolicies,
      audit: jest.fn(),
      logger,
    });
    const next = jest.fn();
    await mw(req(), mockRes().res, next);
    expect(next).toHaveBeenCalledTimes(1);
    expect(evaluate).not.toHaveBeenCalled();
    expect(loadPolicies).not.toHaveBeenCalled();
  });

  it('enforces the global env allowlist and audits denials', async () => {
    const audit = jest.fn();
    const evaluate = jest
      .fn()
      .mockReturnValueOnce(allowedVerdict())
      .mockReturnValueOnce(deniedVerdict());
    const mw = createIpAllowlistMiddleware({
      env: { ENTERPRISE_IP_ALLOWLIST: '10.0.0.0/8, 2001:db8::/32' },
      api: () => ({ evaluateIpAllowlist: evaluate, extractRequestIp: extractIp }),
      audit,
      logger,
    });

    const allowed = mockRes();
    const next = jest.fn();
    await mw(req({ ip: '10.9.8.7' }), allowed.res, next);
    expect(next).toHaveBeenCalledTimes(1);
    expect(allowed.status).not.toHaveBeenCalled();
    expect(evaluate).toHaveBeenCalledWith(
      expect.objectContaining({ ip: '10.9.8.7', globalEntries: ['10.0.0.0/8', '2001:db8::/32'] }),
    );

    const denied = mockRes();
    const nextDenied = jest.fn();
    await mw(req({ ip: '203.0.113.9' }), denied.res, nextDenied);
    expect(nextDenied).not.toHaveBeenCalled();
    expect(denied.status).toHaveBeenCalledWith(403);
    expect(denied.json).toHaveBeenCalledWith({
      error: 'IP address is not allowed',
      code: 'ip_not_allowed',
    });
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({
        user: expect.objectContaining({ id: 'u1' }),
        ip: '203.0.113.9',
        verdict: expect.objectContaining({ allowed: false, source: 'global' }),
      }),
    );
  });

  it('loads and caches DB policies when enforcement is enabled', async () => {
    const loadPolicies = jest.fn().mockResolvedValue([
      {
        id: 'ws-1',
        scope: 'workspace',
        targetId: 'tenant-a',
        cidrs: ['198.51.100.0/24'],
        enabled: true,
      },
    ]);
    const audit = jest.fn();
    const evaluate = jest
      .fn()
      .mockReturnValueOnce(deniedVerdict({ source: 'workspace', policyId: 'ws-1' }))
      .mockReturnValueOnce(allowedVerdict());
    const mw = createIpAllowlistMiddleware({
      env: { ENTERPRISE_IP_ALLOWLIST_ENABLED: 'true' },
      api: () => ({ evaluateIpAllowlist: evaluate, extractRequestIp: extractIp }),
      loadPolicies,
      audit,
      logger,
    });

    const denied = mockRes();
    const nextDenied = jest.fn();
    await mw(req({ ip: '203.0.113.9' }), denied.res, nextDenied);
    expect(denied.status).toHaveBeenCalledWith(403);
    expect(denied.json).toHaveBeenCalledWith({
      error: 'IP address is not allowed',
      code: 'ip_not_allowed',
    });
    expect(loadPolicies).toHaveBeenCalledWith({ userId: 'u1', tenantId: 'tenant-a' });
    expect(evaluate).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'u1',
        tenantId: 'tenant-a',
        policies: [expect.objectContaining({ id: 'ws-1' })],
      }),
    );
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({
        verdict: expect.objectContaining({ source: 'workspace', policyId: 'ws-1' }),
      }),
    );

    const allowed = mockRes();
    const next = jest.fn();
    await mw(req({ ip: '198.51.100.5' }), allowed.res, next);
    expect(next).toHaveBeenCalledTimes(1);
    expect(loadPolicies).toHaveBeenCalledTimes(1);
  });

  it('fails closed with 503 when policy lookup fails', async () => {
    const mw = createIpAllowlistMiddleware({
      env: { ENTERPRISE_IP_ALLOWLIST_ENABLED: 'true' },
      api: () => ({ evaluateIpAllowlist: jest.fn(), extractRequestIp: extractIp }),
      loadPolicies: jest.fn().mockRejectedValue(new Error('mongo down')),
      audit: jest.fn(),
      logger,
    });
    const res = mockRes();
    const next = jest.fn();
    await mw(req(), res.res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(503);
    expect(res.json).toHaveBeenCalledWith({
      error: 'IP allowlist unavailable',
      code: 'ip_allowlist_unavailable',
    });
  });

  it('fails closed when the evaluator module is unavailable', async () => {
    const mw = createIpAllowlistMiddleware({
      env: { ENTERPRISE_IP_ALLOWLIST: '10.0.0.0/8' },
      api: () => ({}),
      audit: jest.fn(),
      logger,
    });
    const res = mockRes();
    const next = jest.fn();
    await mw(req(), res.res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(503);
  });
});
