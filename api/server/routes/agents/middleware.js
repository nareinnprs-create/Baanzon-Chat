const { PermissionTypes, Permissions } = require('librechat-data-provider');
const {
  generateCheckAccess,
  preAuthTenantMiddleware,
  createRequireApiKeyAuth,
  createRemoteAgentAuth,
  createAgentManagementAuth,
  createCheckAgentTriggerAccess,
  createCheckRemoteAgentAccess,
} = require('@librechat/api');
const { getEffectivePermissions } = require('~/server/services/PermissionService');
const { getAppConfig } = require('~/server/services/Config');
const checkIpAllowlist = require('~/server/middleware/ipAllowlist');
const db = require('~/models');

/** API-key/agent auth paths bypass requireJwtAuth, so chain the IP allowlist after auth. */
function withIpAllowlist(authMiddleware) {
  return (req, res, next) =>
    authMiddleware(req, res, (err) => {
      if (err) return next(err);
      return checkIpAllowlist(req, res, next);
    });
}

const apiKeyMiddleware = createRequireApiKeyAuth({
  validateAgentApiKey: db.validateAgentApiKey,
  findUser: db.findUser,
  isPrincipalActive: db.isAgentTriggerPrincipalActive,
});

const requireRemoteAgentAuth = withIpAllowlist(
  createRemoteAgentAuth({
    apiKeyMiddleware,
    findUser: db.findUser,
    getRolesByNames: db.findRolesByNames,
    updateUser: db.updateUser,
    isPrincipalActive: db.isAgentTriggerPrincipalActive,
    getAppConfig,
  }),
);

const requireAgentManagementAuth = withIpAllowlist(
  createAgentManagementAuth({
    findUser: db.findUser,
    isPrincipalActive: db.isAgentTriggerPrincipalActive,
    getAppConfig,
  }),
);

const checkRemoteAgentsFeature = generateCheckAccess({
  permissionType: PermissionTypes.REMOTE_AGENTS,
  permissions: [Permissions.USE],
  getRoleByName: db.getRoleByName,
});

const agentAccessDependencies = {
  getAgent: db.getAgent,
  getEffectivePermissions,
};

const checkAgentPermission = createCheckRemoteAgentAccess(agentAccessDependencies);
const checkAgentTriggerPermission = createCheckAgentTriggerAccess(agentAccessDependencies);

module.exports = {
  checkAgentPermission,
  checkAgentTriggerPermission,
  preAuthTenantMiddleware,
  requireRemoteAgentAuth,
  requireAgentManagementAuth,
  checkRemoteAgentsFeature,
};
