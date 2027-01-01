const express = require('express');
const request = require('supertest');

const middlewareCalls = [];
const mockRequireJwtAuth = jest.fn((req, _res, next) => {
  middlewareCalls.push('jwt');
  req.user = { id: 'admin-1', role: 'ADMIN', tenantId: 'tenant-a', name: 'Admin' };
  next();
});
const mockConfigMiddleware = jest.fn((req, _res, next) => {
  middlewareCalls.push('config');
  req.config = { enterprise: { scim: { enabled: true } } };
  next();
});
const mockRequireCapability = jest.fn((capability) => (req, res, next) => {
  middlewareCalls.push(capability);
  if (Array.isArray(req.user?.capabilities) && !req.user.capabilities.includes(capability)) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  next();
});

const handlerNames = [
  'getStatus',
  'listTokens',
  'createToken',
  'revokeToken',
  'listAuditLog',
  'exportAuditLogCsv',
  'exportAuditLogJson',
  'getAuditRetention',
  'listPolicies',
  'getPolicy',
  'createPolicy',
  'updatePolicy',
  'deletePolicy',
  'runPolicyById',
  'runAdHoc',
  'listDomains',
  'addDomain',
  'verifyDomain',
  'removeDomain',
  'createComplianceExport',
  'listComplianceExports',
  'getComplianceExport',
  'downloadComplianceExport',
  'ipListPolicies',
  'ipUpsertPolicy',
  'ipDeletePolicy',
  'residencyListPolicies',
  'residencyUpsertPolicy',
  'residencyDeletePolicy',
  'getSso',
  'getSsoRoleMapping',
  'setSsoRoleMapping',
];
const mockHandlers = Object.fromEntries(
  handlerNames.map((name) => [
    name,
    jest.fn((req, res) => res.status(200).json({ handler: name, id: req.params?.id ?? null })),
  ]),
);

const mockDb = new Proxy(
  {
    recordAuditEntry: jest.fn(),
  },
  {
    get(target, prop) {
      if (prop in target) return target[prop];
      if (typeof prop === 'string' && prop.startsWith('__')) return undefined;
      target[prop] = jest.fn();
      return target[prop];
    },
  },
);

jest.mock('@librechat/data-schemas', () => ({
  SystemCapabilities: {
    ACCESS_ADMIN: 'access:admin',
    READ_USERS: 'read:users',
    MANAGE_USERS: 'manage:users',
    READ_AUDIT_LOG: 'read:audit_log',
    READ_CONFIGS: 'read:configs',
    MANAGE_CONFIGS: 'manage:configs',
  },
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

jest.mock('@librechat/api', () => ({
  createScimTokenHandlers: jest.fn(() => ({
    getStatus: mockHandlers.getStatus,
    listTokens: mockHandlers.listTokens,
    createToken: mockHandlers.createToken,
    revokeToken: mockHandlers.revokeToken,
  })),
  createEnterpriseAuditHandlers: jest.fn(() => ({
    listAuditLog: mockHandlers.listAuditLog,
    exportAuditLogCsv: mockHandlers.exportAuditLogCsv,
    exportAuditLogJson: mockHandlers.exportAuditLogJson,
    getAuditRetention: mockHandlers.getAuditRetention,
  })),
  createRetentionHandlers: jest.fn(() => ({
    listPolicies: mockHandlers.listPolicies,
    getPolicy: mockHandlers.getPolicy,
    createPolicy: mockHandlers.createPolicy,
    updatePolicy: mockHandlers.updatePolicy,
    deletePolicy: mockHandlers.deletePolicy,
    runPolicyById: mockHandlers.runPolicyById,
    runAdHoc: mockHandlers.runAdHoc,
  })),
  createDomainHandlers: jest.fn(() => ({
    listDomains: mockHandlers.listDomains,
    addDomain: mockHandlers.addDomain,
    verifyDomain: mockHandlers.verifyDomain,
    removeDomain: mockHandlers.removeDomain,
  })),
  createComplianceHandlers: jest.fn(() => ({
    createComplianceExport: mockHandlers.createComplianceExport,
    listComplianceExports: mockHandlers.listComplianceExports,
    getComplianceExport: mockHandlers.getComplianceExport,
    downloadComplianceExport: mockHandlers.downloadComplianceExport,
  })),
  createIpAllowlistHandlers: jest.fn(() => ({
    listPolicies: mockHandlers.ipListPolicies,
    upsertPolicy: mockHandlers.ipUpsertPolicy,
    deletePolicy: mockHandlers.ipDeletePolicy,
  })),
  createDataResidencyHandlers: jest.fn(() => ({
    listPolicies: mockHandlers.residencyListPolicies,
    upsertPolicy: mockHandlers.residencyUpsertPolicy,
    deletePolicy: mockHandlers.residencyDeletePolicy,
  })),
  createSsoHandlers: jest.fn(() => ({
    getSso: mockHandlers.getSso,
    getRoleMapping: mockHandlers.getSsoRoleMapping,
    setRoleMapping: mockHandlers.setSsoRoleMapping,
  })),
  resolveResidencyDeployment: jest.fn(() => ({ region: 'IN', storageRegion: null })),
  createSystemDnsTxtResolver: jest.fn(() => jest.fn()),
  DEFAULT_DOMAIN_TXT_LABEL: '_baanzon-challenge',
  DEFAULT_DOMAIN_TXT_PREFIX: 'baanzon-verification=',
}));

jest.mock('~/server/middleware/roles/capabilities', () => ({
  requireCapability: mockRequireCapability,
}));

jest.mock('~/server/middleware', () => ({
  requireAdminMfa: (req, res, next) => next(),
  requireJwtAuth: mockRequireJwtAuth,
  configMiddleware: mockConfigMiddleware,
}));

jest.mock('~/models', () => mockDb);

function createApp() {
  const router = require('./enterprise');
  const app = express();
  app.use(express.json());
  app.use('/api/admin/enterprise', router);
  return app;
}

describe('admin enterprise routes', () => {
  beforeEach(() => {
    middlewareCalls.length = 0;
    Object.values(mockHandlers).forEach((handler) => handler.mockClear());
  });

  it('wires handlers to database methods and audit emitter', async () => {
    createApp();
    const api = require('@librechat/api');
    expect(api.createScimTokenHandlers).toHaveBeenCalledWith(
      expect.objectContaining({
        listTokens: mockDb.listScimTokens,
        createToken: expect.any(Function),
        revokeToken: mockDb.revokeScimToken,
        audit: expect.any(Function),
      }),
    );
    const scimDeps = api.createScimTokenHandlers.mock.calls[0][0];
    await scimDeps.createToken('tenant-a', {
      name: 'okta',
      tokenHash: 'h',
      tokenPrefix: 'scim_',
      createdBy: 'admin-1',
    });
    expect(mockDb.createScimToken).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'okta', tokenHash: 'h', tenantId: 'tenant-a' }),
    );
    expect(api.createRetentionHandlers).toHaveBeenCalledWith(
      expect.objectContaining({
        listPolicies: mockDb.listRetentionPolicies,
        runPurge: mockDb.runRetentionPurge,
      }),
    );
    expect(api.createComplianceHandlers).toHaveBeenCalledWith(
      expect.objectContaining({
        createExport: mockDb.createComplianceExport,
        collectData: mockDb.collectComplianceData,
      }),
    );
    expect(api.createIpAllowlistHandlers).toHaveBeenCalledWith(
      expect.objectContaining({
        upsertPolicy: expect.any(Function),
        deletePolicy: expect.any(Function),
        audit: expect.any(Function),
      }),
    );
    expect(api.createDataResidencyHandlers).toHaveBeenCalledWith(
      expect.objectContaining({
        upsertPolicy: expect.any(Function),
        deletePolicy: expect.any(Function),
        getDeployment: expect.any(Function),
      }),
    );
  });

  it.each([
    ['get', '/api/admin/enterprise/scim/status', 'getStatus', 'read:users'],
    ['get', '/api/admin/enterprise/scim/tokens', 'listTokens', 'read:users'],
    ['post', '/api/admin/enterprise/scim/tokens', 'createToken', 'manage:users'],
    ['delete', '/api/admin/enterprise/scim/tokens/t1', 'revokeToken', 'manage:users'],
    ['get', '/api/admin/enterprise/audit', 'listAuditLog', 'read:audit_log'],
    ['get', '/api/admin/enterprise/audit/export.csv', 'exportAuditLogCsv', 'read:audit_log'],
    ['get', '/api/admin/enterprise/audit/export.json', 'exportAuditLogJson', 'read:audit_log'],
    ['get', '/api/admin/enterprise/audit/retention', 'getAuditRetention', 'read:audit_log'],
    ['get', '/api/admin/enterprise/retention', 'listPolicies', 'read:configs'],
    ['post', '/api/admin/enterprise/retention', 'createPolicy', 'manage:configs'],
    ['post', '/api/admin/enterprise/retention/run', 'runAdHoc', 'manage:configs'],
    ['get', '/api/admin/enterprise/retention/p1', 'getPolicy', 'read:configs'],
    ['patch', '/api/admin/enterprise/retention/p1', 'updatePolicy', 'manage:configs'],
    ['delete', '/api/admin/enterprise/retention/p1', 'deletePolicy', 'manage:configs'],
    ['post', '/api/admin/enterprise/retention/p1/run', 'runPolicyById', 'manage:configs'],
    ['get', '/api/admin/enterprise/domains', 'listDomains', 'read:configs'],
    ['post', '/api/admin/enterprise/domains', 'addDomain', 'manage:configs'],
    ['post', '/api/admin/enterprise/domains/d1/verify', 'verifyDomain', 'manage:configs'],
    ['delete', '/api/admin/enterprise/domains/d1', 'removeDomain', 'manage:configs'],
    ['get', '/api/admin/enterprise/compliance-exports', 'listComplianceExports', 'read:users'],
    ['post', '/api/admin/enterprise/compliance-exports', 'createComplianceExport', 'read:users'],
    ['get', '/api/admin/enterprise/compliance-exports/e1', 'getComplianceExport', 'read:users'],
    [
      'get',
      '/api/admin/enterprise/compliance-exports/e1/download',
      'downloadComplianceExport',
      'read:users',
    ],
    ['get', '/api/admin/enterprise/ip-allowlist', 'ipListPolicies', 'read:configs'],
    ['post', '/api/admin/enterprise/ip-allowlist', 'ipUpsertPolicy', 'manage:configs'],
    ['delete', '/api/admin/enterprise/ip-allowlist/p1', 'ipDeletePolicy', 'manage:configs'],
    ['get', '/api/admin/enterprise/data-residency', 'residencyListPolicies', 'read:configs'],
    ['post', '/api/admin/enterprise/data-residency', 'residencyUpsertPolicy', 'manage:configs'],
    [
      'delete',
      '/api/admin/enterprise/data-residency/p1',
      'residencyDeletePolicy',
      'manage:configs',
    ],
    ['get', '/api/admin/enterprise/sso', 'getSso', 'read:configs'],
    ['get', '/api/admin/enterprise/sso/role-mapping', 'getSsoRoleMapping', 'read:configs'],
    ['put', '/api/admin/enterprise/sso/role-mapping', 'setSsoRoleMapping', 'manage:configs'],
  ])('protects and delegates %s %s to %s', async (method, path, handler, capability) => {
    const app = createApp();
    const response = await request(app)[method](path).expect(200);
    expect(response.body.handler).toBe(handler);
    expect(middlewareCalls.slice(0, 4)).toEqual(['jwt', 'access:admin', 'config', capability]);
    expect(mockHandlers[handler]).toHaveBeenCalledTimes(1);
  });

  it('requires both READ_USERS and READ_AUDIT_LOG for compliance exports', async () => {
    const app = createApp();
    await request(app).get('/api/admin/enterprise/compliance-exports').expect(200);
    expect(middlewareCalls).toContain('read:users');
    expect(middlewareCalls).toContain('read:audit_log');
  });

  const allCapabilities = [
    'access:admin',
    'read:users',
    'manage:users',
    'read:audit_log',
    'read:configs',
    'manage:configs',
  ];

  it.each([
    ['get', '/api/admin/enterprise/retention', 'read:configs'],
    ['post', '/api/admin/enterprise/retention/p1/run', 'manage:configs'],
    ['get', '/api/admin/enterprise/audit', 'read:audit_log'],
    ['get', '/api/admin/enterprise/compliance-exports', 'read:users'],
    ['post', '/api/admin/enterprise/scim/tokens', 'manage:users'],
    ['post', '/api/admin/enterprise/domains', 'manage:configs'],
  ])('returns 403 for %s %s without %s', async (method, path, missingCapability) => {
    mockRequireJwtAuth.mockImplementationOnce((req, _res, next) => {
      middlewareCalls.push('jwt');
      req.user = {
        id: 'admin-2',
        role: 'DELEGATED_ADMIN',
        tenantId: 'tenant-a',
        capabilities: allCapabilities.filter((capability) => capability !== missingCapability),
      };
      next();
    });
    const app = createApp();
    const response = await request(app)[method](path).expect(403);
    expect(response.body).toEqual({ error: 'Forbidden' });
    expect(middlewareCalls).toContain(missingCapability);
  });

  it('denies compliance export download when the caller lacks READ_AUDIT_LOG', async () => {
    mockRequireJwtAuth.mockImplementationOnce((req, _res, next) => {
      middlewareCalls.push('jwt');
      req.user = {
        id: 'admin-3',
        role: 'DELEGATED_ADMIN',
        tenantId: 'tenant-a',
        capabilities: ['access:admin', 'read:users'],
      };
      next();
    });
    const app = createApp();
    const response = await request(app)
      .get('/api/admin/enterprise/compliance-exports/e1/download')
      .expect(403);
    expect(response.body).toEqual({ error: 'Forbidden' });
    expect(middlewareCalls).toEqual([
      'jwt',
      'access:admin',
      'config',
      'read:users',
      'read:audit_log',
    ]);
    expect(mockHandlers.downloadComplianceExport).not.toHaveBeenCalled();
  });
});
