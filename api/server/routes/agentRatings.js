const express = require('express');
const mongoose = require('mongoose');
const requireJwtAuth = require('~/server/middleware/requireJwtAuth');

/**
 * Agent ratings: one thumbs up (+1) or down (-1) per user per agent. Sending
 * 0 removes the caller's rating. Aggregates are computed on read; the volume
 * (one row per user per agent) is small enough that this stays cheap.
 */
const router = express.Router();
router.use(requireJwtAuth);

const ratings = () => mongoose.connection.db.collection('agent_ratings');

router.get('/:agentId', async (req, res) => {
  try {
    const agentId = String(req.params.agentId);
    const rows = await ratings()
      .find({ agentId }, { projection: { userId: 1, rating: 1 } })
      .toArray();
    const up = rows.filter((row) => row.rating === 1).length;
    const down = rows.filter((row) => row.rating === -1).length;
    const mine = rows.find((row) => row.userId === req.user.id)?.rating ?? 0;
    return res.json({ agentId, up, down, average: up + down === 0 ? 0 : up / (up + down), mine });
  } catch {
    return res.status(500).json({ error: 'Failed to read ratings' });
  }
});

router.post('/', async (req, res) => {
  const agentId = typeof req.body?.agentId === 'string' ? req.body.agentId.trim() : '';
  const rating = req.body?.rating;
  if (agentId === '' || ![1, -1, 0].includes(rating)) {
    return res.status(400).json({ error: 'agentId and rating (1, -1 or 0) are required' });
  }
  try {
    if (rating === 0) {
      await ratings().deleteOne({ agentId, userId: req.user.id });
    } else {
      await ratings().updateOne(
        { agentId, userId: req.user.id },
        {
          $set: { agentId, userId: req.user.id, rating, updatedAt: new Date() },
          $setOnInsert: { createdAt: new Date() },
        },
        { upsert: true },
      );
    }
    const rows = await ratings()
      .find({ agentId }, { projection: { rating: 1 } })
      .toArray();
    const up = rows.filter((row) => row.rating === 1).length;
    const down = rows.filter((row) => row.rating === -1).length;
    return res.json({
      agentId,
      up,
      down,
      average: up + down === 0 ? 0 : up / (up + down),
      mine: rating,
    });
  } catch {
    return res.status(500).json({ error: 'Failed to save rating' });
  }
});

module.exports = router;
