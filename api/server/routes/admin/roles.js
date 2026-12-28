const express = require('express');
const { createAdminRolesHandlers, createRouteAudit } = require('@librechat/api');
const { SystemCapabilities } = require('@librechat/data-schemas');
const { requireCapability } = require('~/server/middleware/roles/capabilities');
const { requireJwtAuth, requireAdminMfa } = require('~/server/middleware');
const db = require('~/models');

const router = express.Router();

const requireAdminAccess = requireCapability(SystemCapabilities.ACCESS_ADMIN);
const auditRole = (action) =>
  createRouteAudit({
    recordAuditEntry: db.recordAuditEntry,
    action,
    target: (req, _res, body) => ({
      type: 'role',
      id: req.params.name,
      name: body?.role?.name ?? req.params.name,
    }),
    metadata: (req) => ({
      ...(req.params.userId ? { userId: req.params.userId } : {}),
      ...(typeof req.body?.userId === 'string' ? { userId: req.body.userId } : {}),
    }),
  });
const requireReadRoles = requireCapability(SystemCapabilities.READ_ROLES);
const requireManageRoles = requireCapability(SystemCapabilities.MANAGE_ROLES);

const handlers = createAdminRolesHandlers({
  listRoles: db.listRoles,
  countRoles: db.countRoles,
  getRoleByName: db.getRoleByName,
  createRoleByName: db.createRoleByName,
  updateRoleByName: db.updateRoleByName,
  updateAccessPermissions: db.updateAccessPermissions,
  deleteRoleByName: db.deleteRoleByName,
  findUser: db.findUser,
  updateUser: db.updateUser,
  updateUsersByRole: db.updateUsersByRole,
  findUserIdsByRole: db.findUserIdsByRole,
  updateUsersRoleByIds: db.updateUsersRoleByIds,
  listUsersByRole: db.listUsersByRole,
  countUsersByRole: db.countUsersByRole,
  deleteConfig: db.deleteConfig,
  deleteAclEntries: db.deleteAclEntries,
  deleteGrantsForPrincipal: db.deleteGrantsForPrincipal,
  recordAuditEntry: db.recordAuditEntry,
  invalidatePromptGroupAccessContext: db.invalidatePromptGroupAccessContext,
});

router.use(requireJwtAuth, requireAdminAccess, requireAdminMfa);

router.get('/', requireReadRoles, handlers.listRoles);
router.post('/', requireManageRoles, auditRole('admin.role_created'), handlers.createRole);
router.get('/:name', requireReadRoles, handlers.getRole);
router.patch('/:name', requireManageRoles, auditRole('admin.role_updated'), handlers.updateRole);
router.delete('/:name', requireManageRoles, auditRole('admin.role_deleted'), handlers.deleteRole);
router.patch(
  '/:name/permissions',
  requireManageRoles,
  auditRole('admin.role_permissions_updated'),
  handlers.updateRolePermissions,
);
router.get('/:name/members', requireReadRoles, handlers.getRoleMembers);
router.post(
  '/:name/members',
  requireManageRoles,
  auditRole('admin.role_member_added'),
  handlers.addRoleMember,
);
router.delete(
  '/:name/members/:userId',
  requireManageRoles,
  auditRole('admin.role_member_removed'),
  handlers.removeRoleMember,
);

module.exports = router;
