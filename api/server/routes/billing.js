const express = require('express');
const { createEntitlementHandlers, createEntitlementService } = require('@librechat/api');
const { SystemCapabilities } = require('@librechat/data-schemas');
const requireJwtAuth = require('~/server/middleware/requireJwtAuth');
const { hasCapability } = require('~/server/middleware/roles/capabilities');
const { billingLimiter } = require('~/server/middleware/limiters/billingLimiter');
const db = require('~/models');

const router = express.Router();

const handlers = createEntitlementHandlers({
  service: createEntitlementService({
    store: {
      listPlanEntitlements: db.listPlanEntitlements,
      upsertPlanEntitlement: db.upsertPlanEntitlement,
    },
  }),
  access: {
    getOrganization: db.getOrganization,
    getMembership: db.getMembership,
  },
  isDeploymentAdmin: async (req) => {
    if (!req.user) return false;
    try {
      return await hasCapability(req.user, SystemCapabilities.ACCESS_ADMIN);
    } catch {
      return false;
    }
  },
});

router.use(requireJwtAuth);
router.use(billingLimiter);

router.get('/entitlements', handlers.getEntitlements);
router.put('/entitlements/:plan/:resource', handlers.setEntitlement);

module.exports = router;
