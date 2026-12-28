const express = require('express');
const { createRouteAudit } = require('@librechat/api');
const { requireJwtAuth } = require('~/server/middleware');
const { handlers } = require('~/server/services/Devices/handlers');
const { recordAuditEntry } = require('~/models');

/**
 * Device registry: the clients a user has signed in from. The behaviour lives in
 * `packages/api/src/devices`; this file only wires the routes, the same shape as
 * `MCPRequestContext.js`.
 */
const router = express.Router();
const auditDeviceRevoke = createRouteAudit({
  recordAuditEntry,
  action: 'auth.device_revoked',
  target: (req) => ({ type: 'device', id: req.params.id }),
});

router.use(requireJwtAuth);
router.get('/', handlers.list);
router.post('/', handlers.create);
router.get('/:id', handlers.get);
router.patch('/:id', handlers.update);
router.post('/:id/revoke', auditDeviceRevoke, handlers.revoke);
router.delete('/:id', handlers.delete);

module.exports = router;
