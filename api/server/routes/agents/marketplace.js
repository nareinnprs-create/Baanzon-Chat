/* eslint-disable no-nested-ternary */
const express = require('express');
const mongoose = require('mongoose');
const { SystemRoles } = require('librechat-data-provider');
const { SystemCapabilities } = require('@librechat/data-schemas');
const { createMarketplaceHandlers, ioredisClient, cacheConfig } = require('@librechat/api');
const { requireJwtAuth, requireAdminMfa, checkBan } = require('~/server/middleware');
const { requireCapability } = require('~/server/middleware/roles/capabilities');
const db = require('~/models');

/**
 * Agent marketplace: publish/unpublish, install/enable, reviews, moderation,
 * verification and analytics. Mounted at `/api/agents/marketplace` before the
 * execution router so it cannot be caught by the chat catch-all.
 */
const router = express.Router();
router.use(requireJwtAuth, checkBan);
const requireAdminAccess = requireCapability(SystemCapabilities.ACCESS_ADMIN);
const requireMarketplaceAdmin = [requireAdminMfa, requireAdminAccess];

const marketplace = createMarketplaceHandlers({
  kind: 'agent',
  collections: () => ({
    listings: mongoose.connection.db.collection('agent_marketplace_listings'),
    installs: mongoose.connection.db.collection('agent_marketplace_installs'),
    reviews: mongoose.connection.db.collection('agent_marketplace_reviews'),
  }),
  redis: cacheConfig?.USE_REDIS ? ioredisClient : null,
});

function tenantOf(req) {
  return typeof req.user?.tenantId === 'string' && req.user.tenantId.length > 0
    ? req.user.tenantId
    : null;
}

async function loadAgentSource(req, res, next) {
  try {
    const agentId =
      typeof req.body?.agentId === 'string'
        ? req.body.agentId.trim()
        : typeof req.params?.agentId === 'string'
          ? req.params.agentId.trim()
          : '';
    if (!agentId) {
      return res.status(400).json({ error: 'agentId is required' });
    }
    const agent = (await db.getAgent({ id: agentId })) ?? (await db.getAgent({ _id: agentId }));
    if (!agent) {
      return res.status(404).json({ error: 'Agent not found' });
    }
    const authorId = agent.author?.toString?.() ?? String(agent.author ?? '');
    const isAdmin = req.user?.role === SystemRoles.ADMIN;
    if (authorId !== req.user.id && !isAdmin) {
      return res.status(403).json({ error: 'Only the agent owner can publish it' });
    }
    const agentTenant =
      typeof agent.tenantId === 'string' && agent.tenantId ? agent.tenantId : null;
    if (agentTenant != null && agentTenant !== tenantOf(req)) {
      return res.status(404).json({ error: 'Agent not found' });
    }
    req.marketplaceSource = {
      resourceId: String(agent._id ?? agent.id ?? agentId),
      name: agent.name ?? 'agent',
      displayTitle: agent.name,
      description: agent.description ?? '',
      category: agent.category ?? '',
      authorId,
      authorName: agent.authorName ?? req.user.name ?? req.user.username ?? '',
      tenantId: agentTenant,
      version: typeof agent.version === 'number' ? agent.version : 1,
    };
    return next();
  } catch (_error) {
    return res.status(500).json({ error: 'Failed to load agent' });
  }
}

router.get('/', marketplace.list);
router.get('/installed', marketplace.installed);
router.get('/analytics', marketplace.analytics);
router.get('/moderation', ...requireMarketplaceAdmin, marketplace.moderationQueue);
router.post('/moderation/:listingId', ...requireMarketplaceAdmin, marketplace.moderate);
router.post('/moderation/:listingId/verify', ...requireMarketplaceAdmin, marketplace.verify);
router.get('/listings/:listingId', marketplace.get);
router.post('/listings/:listingId/install', marketplace.install);
router.patch('/listings/:listingId/install', marketplace.setInstallEnabled);
router.get('/listings/:listingId/reviews', marketplace.listReviews);
router.post('/listings/:listingId/reviews', marketplace.submitReview);
router.get('/listings/:listingId/analytics', marketplace.analytics);
router.post('/publish', loadAgentSource, marketplace.publish);
router.post('/unpublish', loadAgentSource, marketplace.unpublish);

module.exports = router;
