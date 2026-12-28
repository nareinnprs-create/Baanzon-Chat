const express = require('express');
const { generateCheckAccess, createApiKeyHandlers, createRouteAudit } = require('@librechat/api');
const { PermissionTypes, Permissions } = require('librechat-data-provider');
const {
  getAgentApiKeyById,
  createAgentApiKey,
  deleteAgentApiKey,
  revokeAgentApiKey,
  listAgentApiKeys,
  getRoleByName,
  recordAuditEntry,
} = require('~/models');
const { requireJwtAuth } = require('~/server/middleware');

const router = express.Router();
const auditApiKey = (action) =>
  createRouteAudit({
    recordAuditEntry,
    action,
    target: (req, _res, body) => ({
      type: 'api_key',
      id: req.params.id ?? body?.id ?? body?.key?.id,
      name:
        body?.name ??
        body?.key?.name ??
        (typeof req.body?.name === 'string' ? req.body.name : undefined),
    }),
    metadata: (req) => ({
      name:
        typeof req.body?.name === 'string' && req.body.name.trim() !== ''
          ? req.body.name.trim().slice(0, 100)
          : null,
    }),
  });

const handlers = createApiKeyHandlers({
  createAgentApiKey,
  listAgentApiKeys,
  deleteAgentApiKey,
  revokeAgentApiKey,
  getAgentApiKeyById,
});

const checkRemoteAgentsUse = generateCheckAccess({
  permissionType: PermissionTypes.REMOTE_AGENTS,
  permissions: [Permissions.USE],
  getRoleByName,
});

router.post(
  '/',
  requireJwtAuth,
  checkRemoteAgentsUse,
  auditApiKey('apikey.created'),
  handlers.createApiKey,
);

router.get('/', requireJwtAuth, checkRemoteAgentsUse, handlers.listApiKeys);

router.get('/:id', requireJwtAuth, checkRemoteAgentsUse, handlers.getApiKey);

router.post(
  '/:id/revoke',
  requireJwtAuth,
  checkRemoteAgentsUse,
  auditApiKey('apikey.revoked'),
  handlers.revokeApiKey,
);

router.delete(
  '/:id',
  requireJwtAuth,
  checkRemoteAgentsUse,
  auditApiKey('apikey.deleted'),
  handlers.deleteApiKey,
);

module.exports = router;
