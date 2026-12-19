/**
 * Wiring for the plan-limit enforcer: the entitlement store, usage-record
 * meter and request config levers all come from the app, not the module.
 */
const { createEntitlementEnforcer, resolveBillingLimitsConfig } = require('@librechat/api');
const db = require('~/models');

const enforcer = createEntitlementEnforcer({
  listPlanEntitlements: db.listPlanEntitlements,
  sumUsage: db.sumUsageRecords,
  createUsageRecord: db.createUsageRecord,
});

function configForRequest(req) {
  return resolveBillingLimitsConfig(req?.config?.config?.billing);
}

module.exports = { enforcer, configForRequest };
