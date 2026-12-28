const express = require('express');
const {
  createAdminSkillsSyncAccess,
  createAdminSkillsSyncHandlers,
  createRouteAudit,
} = require('@librechat/api');
const { SystemCapabilities } = require('@librechat/data-schemas');
const { hasCapability, requireCapability } = require('~/server/middleware/roles/capabilities');
const { requireJwtAuth, requireAdminMfa } = require('~/server/middleware');
const {
  upsertSkillSyncCredential,
  deleteSkillSyncCredential,
  recordAuditEntry,
} = require('~/models');
const { getGitHubSkillSyncRunnerForRequest } = require('~/server/services/Skills/sync');
const { getAppConfig } = require('~/server/services/Config');
const configMiddleware = require('~/server/middleware/config/app');

const router = express.Router();
const requireAdminAccess = requireCapability(SystemCapabilities.ACCESS_ADMIN);

const syncAccess = createAdminSkillsSyncAccess({
  getAppConfig,
  hasCapability,
});

const handlers = createAdminSkillsSyncHandlers({
  getRunner: getGitHubSkillSyncRunnerForRequest,
  upsertCredential: upsertSkillSyncCredential,
  deleteCredential: deleteSkillSyncCredential,
});

router.use(
  requireJwtAuth,
  requireAdminMfa,
  requireAdminAccess,
  configMiddleware,
  syncAccess.attachBaseSkillSyncConfig,
);

const auditSkills = (action) =>
  createRouteAudit({
    recordAuditEntry,
    action,
    target: (req) => ({
      type: 'skill_sync',
      id: req.params.credentialKey ?? 'sync',
      name: req.params.credentialKey ?? 'skill sync',
    }),
  });

router.get(
  '/sync/status',
  syncAccess.requireReadSkills,
  syncAccess.attachCredentialReadAccess,
  handlers.getSyncStatus,
);
router.post(
  '/sync/run',
  syncAccess.requireSyncRunCapability,
  auditSkills('admin.skills_sync_run'),
  handlers.runSync,
);
router.put(
  '/sync/credentials/:credentialKey',
  syncAccess.requirePlatformManageSkills,
  auditSkills('admin.skills_credential_set'),
  handlers.setCredential,
);
router.delete(
  '/sync/credentials/:credentialKey',
  syncAccess.requirePlatformManageSkills,
  auditSkills('admin.skills_credential_deleted'),
  handlers.deleteCredential,
);

module.exports = router;
