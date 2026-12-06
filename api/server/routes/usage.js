const express = require('express');
const mongoose = require('mongoose');
const { createUsageMetersHandler, VOICE_TIER_MINUTES } = require('@librechat/api');
const { logger } = require('@librechat/data-schemas');
const { requireJwtAuth } = require('~/server/middleware');
const { getMessageUsageSummary } = require('~/models');
const { imageCapFor } = require('~/server/config/planCaps');

const router = express.Router();

/** All-time usage totals for the current user (messages + token sums). */
router.get('/summary', requireJwtAuth, async (req, res) => {
  try {
    const userId = req.user?.id ?? req.user?._id?.toString();
    res.status(200).send(await getMessageUsageSummary(userId));
  } catch (error) {
    logger.error('[usage] Error getting usage summary', error);
    res.status(500).json({ error: 'Error getting usage summary' });
  }
});

async function userTier(userId) {
  const user = await mongoose.connection.db
    .collection('users')
    .findOne(
      { _id: new mongoose.Types.ObjectId(String(userId)) },
      { projection: { subscriptionTier: 1 } },
    );
  return String(user?.subscriptionTier || 'free').toLowerCase();
}

/** Reads one `usage_counters` bucket by the exact key the route meters into. */
async function countForKey(key) {
  const row = await mongoose.connection.db.collection('usage_counters').findOne({ key });
  return row?.count || 0;
}

const usageMeters = createUsageMetersHandler({
  planFor: userTier,
  countFor: countForKey,
  imageCap: imageCapFor,
  voiceMinutes: (plan) => VOICE_TIER_MINUTES[plan] ?? VOICE_TIER_MINUTES.free,
});

/** Today's messages, images and voice against the caps the routes enforce. */
router.get('/meters', requireJwtAuth, usageMeters.getUsageMeters);

module.exports = router;
