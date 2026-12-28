const express = require('express');
const { createAdminProvidersHandlers, createRouteAudit } = require('@librechat/api');
const { SystemCapabilities } = require('@librechat/data-schemas');
const { requireCapability } = require('~/server/middleware/roles/capabilities');
const { getAppConfig } = require('~/server/services/Config');
const { requireJwtAuth, requireAdminMfa } = require('~/server/middleware');
const db = require('~/models');

const router = express.Router();

const requireAdminAccess = requireCapability(SystemCapabilities.ACCESS_ADMIN);

const handlers = createAdminProvidersHandlers({ getAppConfig });
const auditProviderTest = createRouteAudit({
  recordAuditEntry: db.recordAuditEntry,
  action: 'admin.provider_tested',
  target: (req) => ({
    type: 'provider',
    name:
      typeof req.body?.name === 'string' && req.body.name.trim() !== ''
        ? req.body.name.trim().slice(0, 100)
        : 'custom',
  }),
  metadata: (req) => ({
    provider:
      typeof req.body?.provider === 'string' ? req.body.provider.slice(0, 100) : 'custom',
  }),
});

router.use(requireJwtAuth, requireAdminMfa, requireAdminAccess);

router.get('/', handlers.listProviders);
router.post('/test', auditProviderTest, handlers.testProvider);

module.exports = router;
