const express = require('express');
const { logger } = require('@librechat/data-schemas');
const { createScimAuthMiddleware, createScimHandlers } = require('@librechat/api');
const { configMiddleware } = require('~/server/middleware');
const db = require('~/models');

const router = express.Router();
const scimRouter = express.Router();

function parseStaticTokens(value) {
  if (typeof value !== 'string') return [];
  return value
    .split(',')
    .map((token) => token.trim())
    .filter(Boolean);
}

const scimAuth = createScimAuthMiddleware({
  findScimTokenByHash: db.findScimTokenByHash,
  touchScimToken: db.touchScimToken,
  getStaticTokens: (req) => [
    ...parseStaticTokens(process.env.SCIM_BEARER_TOKEN),
    ...parseStaticTokens(req.config?.enterprise?.scim?.bearerToken),
  ],
  getDefaultTenantId: (req) =>
    process.env.SCIM_TENANT_ID || req.config?.enterprise?.scim?.defaultTenantId || undefined,
  isEnabled: (req) => req.config?.enterprise?.scim?.enabled !== false,
  logger,
});

const scimHandlers = createScimHandlers({
  listUsers: db.scimListUsers,
  getUser: db.scimGetUser,
  createUser: db.scimCreateUser,
  updateUser: db.scimUpdateUser,
  deleteUser: db.scimDeleteUser,
  listGroups: db.scimListGroups,
  getGroup: db.scimGetGroup,
  createGroup: db.scimCreateGroup,
  updateGroup: db.scimUpdateGroup,
  deleteGroup: db.scimDeleteGroup,
  resolveGroupMembers: db.scimResolveGroupMembers,
  getDefaultRole: (req) =>
    req.config?.enterprise?.scim?.defaultRole || process.env.SCIM_DEFAULT_ROLE || undefined,
  audit: (event) =>
    db.recordAuditEntry({
      action: event.action,
      outcome: event.outcome ?? 'success',
      actor: {
        type: 'api',
        ...(event.actorId ? { id: event.actorId } : {}),
        name: event.actorName ?? 'SCIM',
      },
      target: event.target,
      metadata: event.metadata,
      context: event.context,
      tenantId: event.tenantId,
    }),
  logger,
});

scimRouter.use(configMiddleware);
scimRouter.use(scimAuth);

scimRouter.get('/ServiceProviderConfig', scimHandlers.serviceProviderConfig);
scimRouter.get('/Users', scimHandlers.listUsers);
scimRouter.post('/Users', scimHandlers.createUser);
scimRouter.get('/Users/:id', scimHandlers.getUser);
scimRouter.patch('/Users/:id', scimHandlers.patchUser);
scimRouter.put('/Users/:id', scimHandlers.replaceUser);
scimRouter.delete('/Users/:id', scimHandlers.deleteUser);
scimRouter.get('/Groups', scimHandlers.listGroups);
scimRouter.post('/Groups', scimHandlers.createGroup);
scimRouter.get('/Groups/:id', scimHandlers.getGroup);
scimRouter.patch('/Groups/:id', scimHandlers.patchGroup);
scimRouter.delete('/Groups/:id', scimHandlers.deleteGroup);

router.use('/scim/v2', scimRouter);

module.exports = router;
module.exports.scimRouter = scimRouter;
