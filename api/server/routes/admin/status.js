const express = require('express');
const mongoose = require('mongoose');
const { createAdminStatusHandlers } = require('@librechat/api');
const { SystemCapabilities } = require('@librechat/data-schemas');
const { requireCapability } = require('~/server/middleware/roles/capabilities');
const { requireJwtAuth, requireAdminMfa } = require('~/server/middleware');
const { getAppConfig } = require('~/server/services/Config');

const router = express.Router();

const requireAdminAccess = requireCapability(SystemCapabilities.ACCESS_ADMIN);
const requireReadConfigs = requireCapability(SystemCapabilities.READ_CONFIGS);

const handlers = createAdminStatusHandlers({
  pingDatabase: async () => {
    const db = mongoose.connection.db;
    if (!db) {
      return false;
    }
    await db.admin().ping();
    return true;
  },
  getConfig: async () => getAppConfig({ baseOnly: true }),
});

router.use(requireJwtAuth, requireAdminMfa, requireAdminAccess, requireReadConfigs);

router.get('/', handlers.getStatus);
router.get('/sso', handlers.getSsoStatus);

module.exports = router;
