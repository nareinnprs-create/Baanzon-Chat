const express = require('express');
const mongoose = require('mongoose');
const {
  createScimTokenHandlers,
  createEnterpriseAuditHandlers,
  createRetentionHandlers,
  createDomainHandlers,
  createComplianceHandlers,
  createSystemDnsTxtResolver,
  DEFAULT_DOMAIN_TXT_LABEL,
  DEFAULT_DOMAIN_TXT_PREFIX,
  createIpAllowlistHandlers,
  createDataResidencyHandlers,
  createSsoHandlers,
  resolveResidencyDeployment,
} = require('@librechat/api');
const { SystemCapabilities, logger, buildIndexWithRetry } = require('@librechat/data-schemas');
const { requireCapability } = require('~/server/middleware/roles/capabilities');
const { requireJwtAuth, requireAdminMfa, configMiddleware } = require('~/server/middleware');
const { resetIpAllowlistCache } = require('~/server/middleware/ipAllowlist');
const { deleteMeiliConversations } = require('~/server/services/Retention/scheduler');
const db = require('~/models');

const router = express.Router();

const requireAdminAccess = requireCapability(SystemCapabilities.ACCESS_ADMIN);
const requireReadUsers = requireCapability(SystemCapabilities.READ_USERS);
const requireManageUsers = requireCapability(SystemCapabilities.MANAGE_USERS);
const requireAuditLogRead = requireCapability(SystemCapabilities.READ_AUDIT_LOG);
const requireReadConfigs = requireCapability(SystemCapabilities.READ_CONFIGS);
const requireManageConfigs = requireCapability(SystemCapabilities.MANAGE_CONFIGS);

function auditEntry(entry) {
  return db.recordAuditEntry({
    action: entry.action,
    outcome: entry.outcome ?? 'success',
    severity: entry.severity,
    actor: {
      type: 'user',
      ...(entry.actorId ? { id: entry.actorId } : {}),
      name: entry.actorName || 'admin',
    },
    target: entry.target,
    metadata: entry.metadata,
    context: entry.context,
    tenantId: entry.tenantId,
  });
}

function rawCollection(name) {
  const conn = mongoose.connection;
  if (!conn || !conn.db) return null;
  return conn.db.collection(name);
}

const scimTokenHandlers = createScimTokenHandlers({
  listTokens: db.listScimTokens,
  createToken: (tenantId, input) =>
    db.createScimToken({ ...input, ...(tenantId ? { tenantId } : {}) }),
  revokeToken: db.revokeScimToken,
  audit: auditEntry,
  isEnabled: (req) => req.config?.enterprise?.scim?.enabled !== false,
  isStaticTokenConfigured: (req) =>
    Boolean(process.env.SCIM_BEARER_TOKEN || req.config?.enterprise?.scim?.bearerToken),
  logger,
});

const auditHandlers = createEnterpriseAuditHandlers({
  listAuditLogPage: db.listEnterpriseAuditPage,
  streamAuditLogEntries: db.streamEnterpriseAuditEntries,
  getRetentionMetadata: (tenantId, req) =>
    db.getEnterpriseAuditRetention(tenantId, req?.config?.enterprise?.retention?.defaultAuditDays),
});

function scheduleKey(tenantId, policyId) {
  return `${tenantId || ''}:${policyId}`;
}

const retentionScheduleStore = {
  list: async (tenantId) => {
    const col = rawCollection('retention_schedules');
    if (!col) return {};
    const docs = await col.find(tenantId ? { tenantId } : {}).toArray();
    return Object.fromEntries(
      docs.map((doc) => [
        doc.policyId,
        {
          cadenceDays: doc.cadenceDays ?? null,
          lastRunAt: doc.lastRunAt ?? null,
          nextRunAt: doc.nextRunAt ?? null,
        },
      ]),
    );
  },
  get: async (tenantId, policyId) => {
    const col = rawCollection('retention_schedules');
    if (!col) return null;
    const doc = await col.findOne({ key: scheduleKey(tenantId, policyId) });
    if (!doc) return null;
    return {
      cadenceDays: doc.cadenceDays ?? null,
      lastRunAt: doc.lastRunAt ?? null,
      nextRunAt: doc.nextRunAt ?? null,
    };
  },
  set: async (tenantId, policyId, patch) => {
    const col = rawCollection('retention_schedules');
    if (!col) return;
    await col.updateOne(
      { key: scheduleKey(tenantId, policyId) },
      {
        $set: {
          key: scheduleKey(tenantId, policyId),
          tenantId: tenantId || null,
          policyId,
          ...patch,
          updatedAt: new Date(),
        },
      },
      { upsert: true },
    );
  },
  delete: async (tenantId, policyId) => {
    const col = rawCollection('retention_schedules');
    if (!col) return;
    await col.deleteOne({ key: scheduleKey(tenantId, policyId) });
  },
};

const retentionHandlers = createRetentionHandlers({
  listPolicies: db.listRetentionPolicies,
  getPolicy: db.getRetentionPolicy,
  createPolicy: db.createRetentionPolicy,
  updatePolicy: db.updateRetentionPolicy,
  deletePolicy: db.deleteRetentionPolicy,
  runPurge: db.runRetentionPurge,
  meiliDelete: deleteMeiliConversations,
  scheduleStore: retentionScheduleStore,
  getDefaults: (req) => {
    const retention = req.config?.enterprise?.retention;
    return {
      conversationDays: retention?.defaultConversationDays,
      uploadDays: retention?.defaultUploadDays,
      auditDays: retention?.defaultAuditDays,
      memoryDays: retention?.defaultMemoryDays,
      artifactDays: retention?.defaultArtifactDays,
      workflowDays: retention?.defaultWorkflowDays,
      indiaRecordDays: retention?.defaultIndiaRecordDays,
    };
  },
  audit: auditEntry,
  logger,
});

const domainHandlers = createDomainHandlers({
  listDomains: db.listDomainVerifications,
  getDomain: db.getDomainVerification,
  findDomain: db.findDomainVerificationByDomain,
  createDomain: db.createDomainVerification,
  setDomainResult: db.setDomainVerificationResult,
  deleteDomain: db.deleteDomainVerification,
  resolveTxt: createSystemDnsTxtResolver(Number(process.env.ENTERPRISE_DNS_TIMEOUT_MS) || 5000),
  txtLabel: process.env.ENTERPRISE_DOMAIN_TXT_LABEL || DEFAULT_DOMAIN_TXT_LABEL,
  txtPrefix: process.env.ENTERPRISE_DOMAIN_TXT_PREFIX || DEFAULT_DOMAIN_TXT_PREFIX,
  getOptions: (req) => {
    const verification = req.config?.enterprise?.domainVerification;
    return {
      ...(verification?.txtLabel ? { txtLabel: verification.txtLabel } : {}),
      ...(verification?.txtPrefix ? { txtPrefix: verification.txtPrefix } : {}),
    };
  },
  audit: auditEntry,
  logger,
});

const complianceHandlers = createComplianceHandlers({
  createExport: db.createComplianceExport,
  listExports: db.listComplianceExports,
  getExport: db.getComplianceExport,
  getExportWithData: db.getComplianceExportWithData,
  updateExport: db.updateComplianceExport,
  collectData: db.collectComplianceData,
  listPendingExports: async () => {
    const col = rawCollection('complianceexports');
    if (!col) return [];
    const docs = await col
      .find({ status: { $in: ['pending', 'processing'] } })
      .project({ tenantId: 1, status: 1 })
      .limit(100)
      .toArray();
    return docs.map((doc) => ({
      id: String(doc._id),
      tenantId: doc.tenantId,
      status: doc.status,
    }));
  },
  getDownloadTtlHours: (req) => req.config?.enterprise?.compliance?.downloadTtlHours,
  getMaxAuditRows: (req) => req.config?.enterprise?.compliance?.maxAuditRows,
  audit: auditEntry,
  logger,
});

if (process.env.NODE_ENV !== 'test') {
  setImmediate(() => {
    void complianceHandlers.resumePendingExports?.();
  });
  const dbRef = mongoose.connection?.db;
  if (dbRef) {
    Promise.allSettled([
      buildIndexWithRetry(
        () =>
          dbRef
            .collection('retention_schedules')
            .createIndex({ key: 1 }, { unique: true, name: 'retention_schedule_key_unique' }),
        'retention_schedule_key_unique',
      ),
      buildIndexWithRetry(
        () =>
          dbRef
            .collection('enterprise_sso_settings')
            .createIndex({ key: 1 }, { unique: true, name: 'enterprise_sso_settings_key_unique' }),
        'enterprise_sso_settings_key_unique',
      ),
    ]).catch(() => undefined);
  }
}

const ipAllowlistHandlers = createIpAllowlistHandlers({
  listPolicies: (tenantId) => db.listEnterprisePolicies('ip_allowlist', tenantId),
  upsertPolicy: (tenantId, input) =>
    db.upsertEnterprisePolicy(tenantId, { ...input, kind: 'ip_allowlist' }),
  deletePolicy: (tenantId, id) => db.deleteEnterprisePolicy(tenantId, 'ip_allowlist', id),
  getGlobal: (req) => {
    const configEntries = req.config?.enterprise?.ipAllowlist?.entries;
    return {
      entries: [
        process.env.ENTERPRISE_IP_ALLOWLIST || '',
        Array.isArray(configEntries) ? configEntries.join(',') : '',
      ]
        .filter(Boolean)
        .join(','),
    };
  },
  isEnforcementEnabled: () => process.env.ENTERPRISE_IP_ALLOWLIST_ENABLED === 'true',
  audit: auditEntry,
  logger,
});

const dataResidencyHandlers = createDataResidencyHandlers({
  listPolicies: (tenantId) => db.listEnterprisePolicies('data_residency', tenantId),
  upsertPolicy: (tenantId, input) =>
    db.upsertEnterprisePolicy(tenantId, { ...input, kind: 'data_residency' }),
  deletePolicy: (tenantId, id) => db.deleteEnterprisePolicy(tenantId, 'data_residency', id),
  getDeployment: (req) => resolveResidencyDeployment(req.config, process.env),
  audit: auditEntry,
  logger,
});

const ssoHandlers = createSsoHandlers({
  getRoleMapping: async (tenantId) => {
    const col = rawCollection('enterprise_sso_settings');
    if (!col) return null;
    const doc = await col.findOne({ key: tenantId || 'platform' });
    if (!doc) return null;
    return {
      defaultRole: doc.defaultRole || 'USER',
      mappings: doc.mappings || {},
      updatedBy: doc.updatedBy,
      updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : undefined,
    };
  },
  setRoleMapping: async (tenantId, mapping) => {
    const col = rawCollection('enterprise_sso_settings');
    const saved = {
      ...mapping,
      updatedAt: new Date(),
    };
    if (col) {
      await col.updateOne(
        { key: tenantId || 'platform' },
        { $set: { key: tenantId || 'platform', tenantId: tenantId || null, ...saved } },
        { upsert: true },
      );
    }
    return { ...mapping, updatedAt: saved.updatedAt.toISOString() };
  },
  checkRoleExists: async (name) => (await db.getRoleByName?.(name)) != null,
  audit: auditEntry,
  logger,
});

function resetAllowlistCacheOnFinish(_req, res, next) {
  res.on('finish', () => resetIpAllowlistCache());
  next();
}

router.use(requireJwtAuth, requireAdminMfa, requireAdminAccess, configMiddleware);

/* SCIM tokens & status */
router.get('/scim/status', requireReadUsers, scimTokenHandlers.getStatus);
router.get('/scim/tokens', requireReadUsers, scimTokenHandlers.listTokens);
router.post('/scim/tokens', requireManageUsers, scimTokenHandlers.createToken);
router.delete('/scim/tokens/:id', requireManageUsers, scimTokenHandlers.revokeToken);

/* Audit log viewer, exports & retention metadata */
router.get('/audit', requireAuditLogRead, auditHandlers.listAuditLog);
router.get('/audit/export.csv', requireAuditLogRead, auditHandlers.exportAuditLogCsv);
router.get('/audit/export.json', requireAuditLogRead, auditHandlers.exportAuditLogJson);
router.get('/audit/retention', requireAuditLogRead, auditHandlers.getAuditRetention);

/* Retention policies */
router.get('/retention', requireReadConfigs, retentionHandlers.listPolicies);
router.post('/retention', requireManageConfigs, retentionHandlers.createPolicy);
router.post('/retention/run', requireManageConfigs, retentionHandlers.runAdHoc);
router.get('/retention/:id', requireReadConfigs, retentionHandlers.getPolicy);
router.patch('/retention/:id', requireManageConfigs, retentionHandlers.updatePolicy);
router.delete('/retention/:id', requireManageConfigs, retentionHandlers.deletePolicy);
router.post('/retention/:id/run', requireManageConfigs, retentionHandlers.runPolicyById);

/* Domain verification */
router.get('/domains', requireReadConfigs, domainHandlers.listDomains);
router.post('/domains', requireManageConfigs, domainHandlers.addDomain);
router.post('/domains/:id/verify', requireManageConfigs, domainHandlers.verifyDomain);
router.delete('/domains/:id', requireManageConfigs, domainHandlers.removeDomain);

/* Compliance exports */
router.get(
  '/compliance-exports',
  requireReadUsers,
  requireAuditLogRead,
  complianceHandlers.listComplianceExports,
);
router.post(
  '/compliance-exports',
  requireReadUsers,
  requireAuditLogRead,
  complianceHandlers.createComplianceExport,
);
router.get(
  '/compliance-exports/:id/download',
  requireReadUsers,
  requireAuditLogRead,
  complianceHandlers.downloadComplianceExport,
);
router.get(
  '/compliance-exports/:id',
  requireReadUsers,
  requireAuditLogRead,
  complianceHandlers.getComplianceExport,
);

/* IP allowlist policies */
router.get('/ip-allowlist', requireReadConfigs, ipAllowlistHandlers.listPolicies);
router.post(
  '/ip-allowlist',
  requireManageConfigs,
  resetAllowlistCacheOnFinish,
  ipAllowlistHandlers.upsertPolicy,
);
router.delete(
  '/ip-allowlist/:id',
  requireManageConfigs,
  resetAllowlistCacheOnFinish,
  ipAllowlistHandlers.deletePolicy,
);

/* Data residency policies */
router.get('/data-residency', requireReadConfigs, dataResidencyHandlers.listPolicies);
router.post('/data-residency', requireManageConfigs, dataResidencyHandlers.upsertPolicy);
router.delete('/data-residency/:id', requireManageConfigs, dataResidencyHandlers.deletePolicy);

/* SSO configuration summary & IdP-role mapping */
router.get('/sso', requireReadConfigs, ssoHandlers.getSso);
router.get('/sso/role-mapping', requireReadConfigs, ssoHandlers.getRoleMapping);
router.put('/sso/role-mapping', requireManageConfigs, ssoHandlers.setRoleMapping);

module.exports = router;
