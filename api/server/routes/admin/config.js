const express = require('express');
const { createAdminConfigHandlers, createRouteAudit } = require('@librechat/api');
const { SystemCapabilities } = require('@librechat/data-schemas');
const {
  hasCapability,
  requireCapability,
  hasConfigCapability,
  hasAnyConfigReadAccess,
  getReadableConfigSections,
} = require('~/server/middleware/roles/capabilities');
const { getAppConfig, invalidateConfigCaches } = require('~/server/services/Config');
const { requireJwtAuth, requireAdminMfa } = require('~/server/middleware');
const db = require('~/models');

const router = express.Router();

const requireAdminAccess = requireCapability(SystemCapabilities.ACCESS_ADMIN);
const auditConfig = (action) =>
  createRouteAudit({
    recordAuditEntry: db.recordAuditEntry,
    action,
    target: (req) => ({
      type: 'config',
      id: `${req.params.principalType}:${req.params.principalId}`,
      name: `${req.params.principalType}:${req.params.principalId}`,
    }),
    metadata: (req) => ({
      principalType: req.params.principalType,
      principalId: req.params.principalId,
      ...(Array.isArray(req.body?.fields)
        ? { fields: req.body.fields.join(',').slice(0, 500) }
        : {}),
    }),
  });

const handlers = createAdminConfigHandlers({
  listAllConfigs: db.listAllConfigs,
  findConfigByPrincipal: db.findConfigByPrincipal,
  upsertConfig: db.upsertConfig,
  patchConfigFields: db.patchConfigFields,
  tombstoneConfigField: db.tombstoneConfigField,
  unsetConfigField: db.unsetConfigField,
  deleteConfig: db.deleteConfig,
  toggleConfigActive: db.toggleConfigActive,
  hasAnyConfigReadAccess,
  getReadableConfigSections,
  hasConfigCapability,
  hasCapability,
  getAppConfig,
  invalidateConfigCaches,
});

router.use(requireJwtAuth, requireAdminAccess, requireAdminMfa);

router.get('/', handlers.listConfigs);
router.get('/base', handlers.getBaseConfig);
router.get('/:principalType/:principalId', handlers.getConfig);
router.put(
  '/:principalType/:principalId',
  auditConfig('admin.config_updated'),
  handlers.upsertConfigOverrides,
);
router.patch(
  '/:principalType/:principalId/fields',
  auditConfig('admin.config_updated'),
  handlers.patchConfigField,
);
router.post(
  '/:principalType/:principalId/fields/tombstone',
  auditConfig('admin.config_updated'),
  handlers.tombstoneConfigField,
);
router.delete(
  '/:principalType/:principalId/fields',
  auditConfig('admin.config_updated'),
  handlers.deleteConfigField,
);
router.delete(
  '/:principalType/:principalId',
  auditConfig('admin.config_deleted'),
  handlers.deleteConfigOverrides,
);
router.patch(
  '/:principalType/:principalId/active',
  auditConfig('admin.config_updated'),
  handlers.toggleConfig,
);

module.exports = router;
