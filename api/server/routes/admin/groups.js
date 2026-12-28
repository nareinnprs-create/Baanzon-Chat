const express = require('express');
const { createAdminGroupsHandlers, createRouteAudit } = require('@librechat/api');
const { SystemCapabilities } = require('@librechat/data-schemas');
const { requireCapability } = require('~/server/middleware/roles/capabilities');
const { requireJwtAuth, requireAdminMfa } = require('~/server/middleware');
const db = require('~/models');

const router = express.Router();

const requireAdminAccess = requireCapability(SystemCapabilities.ACCESS_ADMIN);
const auditGroup = (action) =>
  createRouteAudit({
    recordAuditEntry: db.recordAuditEntry,
    action,
    target: (req, _res, body) => ({
      type: 'group',
      id: req.params.id ?? (body?.group?.id ?? body?.id ?? undefined),
      name: body?.group?.name ?? body?.name ?? undefined,
    }),
    metadata: (req) => ({
      ...(req.params.userId ? { userId: req.params.userId } : {}),
      ...(typeof req.body?.userId === 'string' ? { userId: req.body.userId } : {}),
    }),
  });
const requireReadGroups = requireCapability(SystemCapabilities.READ_GROUPS);
const requireManageGroups = requireCapability(SystemCapabilities.MANAGE_GROUPS);

const handlers = createAdminGroupsHandlers({
  listGroups: db.listGroups,
  countGroups: db.countGroups,
  findGroupById: db.findGroupById,
  createGroup: db.createGroup,
  updateGroupById: db.updateGroupById,
  deleteGroup: db.deleteGroup,
  addUserToGroup: db.addUserToGroup,
  removeUserFromGroup: db.removeUserFromGroup,
  removeMemberById: db.removeMemberById,
  findUsers: db.findUsers,
  deleteConfig: db.deleteConfig,
  deleteAclEntries: db.deleteAclEntries,
});

router.use(requireJwtAuth, requireAdminAccess, requireAdminMfa);

router.get('/', requireReadGroups, handlers.listGroups);
router.post(
  '/',
  requireManageGroups,
  auditGroup('admin.group_created'),
  handlers.createGroup,
);
router.get('/:id', requireReadGroups, handlers.getGroup);
router.patch(
  '/:id',
  requireManageGroups,
  auditGroup('admin.group_updated'),
  handlers.updateGroup,
);
router.delete(
  '/:id',
  requireManageGroups,
  auditGroup('admin.group_deleted'),
  handlers.deleteGroup,
);
router.get('/:id/members', requireReadGroups, handlers.getGroupMembers);
router.post(
  '/:id/members',
  requireManageGroups,
  auditGroup('admin.group_member_added'),
  handlers.addGroupMember,
);
router.delete(
  '/:id/members/:userId',
  requireManageGroups,
  auditGroup('admin.group_member_removed'),
  handlers.removeGroupMember,
);

module.exports = router;
