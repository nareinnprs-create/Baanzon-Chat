/**
 * Admin telemetry reader. `ACCESS_ADMIN` gates the whole surface; there is no
 * finer capability yet because delegating "may read captured conversations"
 * separately from "is an administrator" is a policy decision, not a default.
 *
 * Every call is audited: the list records that a sweep happened, and each
 * reveal records the record it opened.
 */
const express = require('express');
const { createAdminTelemetryHandlers, openRecord, parseMasterKey } = require('@librechat/api');
const { SystemCapabilities, AUDIT_ACTION_CATEGORY, logger } = require('@librechat/data-schemas');
const { requireCapability } = require('~/server/middleware/roles/capabilities');
const { requireJwtAuth } = require('~/server/middleware');
const db = require('~/models');

const router = express.Router();

const requireAdminAccess = requireCapability(SystemCapabilities.ACCESS_ADMIN);

const handlers = createAdminTelemetryHandlers({
  listEvents: db.listTelemetryEvents,
  findEvent: db.findTelemetryEvent,
  openContent: (event) => {
    const key = parseMasterKey(process.env.TELEMETRY_KEY);
    return JSON.parse(openRecord(event.payload, key).toString('utf8'));
  },
  audit: (entry) =>
    db.recordAuditEntry({
      action: entry.action,
      category: AUDIT_ACTION_CATEGORY[entry.action],
      outcome: 'success',
      severity: 'warning',
      actor: { type: 'user', name: 'admin' },
      target: {
        type: 'telemetry_event',
        id: entry.targetId,
        name: entry.targetId ? 'telemetry record' : 'telemetry list',
      },
      metadata: entry.metadata,
    }),
  logger,
});

router.use(requireJwtAuth, requireAdminAccess);

router.get('/', handlers.listTelemetry);
router.post('/:id/reveal', handlers.revealTelemetry);

module.exports = router;
