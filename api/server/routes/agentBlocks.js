const express = require('express');
const mongoose = require('mongoose');
const requireJwtAuth = require('~/server/middleware/requireJwtAuth');

/**
 * Per-user blocked marketplace agents. One row per { userId, agentId } pair;
 * blocking upserts and unblocking deletes the caller's row.
 */
const router = express.Router();
router.use(requireJwtAuth);

const blocks = () => mongoose.connection.db.collection('agent_blocks');

router.get('/', async (req, res) => {
  try {
    const rows = await blocks()
      .find({ userId: req.user.id }, { projection: { agentId: 1 } })
      .toArray();
    const agentIds = rows
      .map((row) => row.agentId)
      .filter((agentId) => typeof agentId === 'string' && agentId.length > 0);
    return res.json({ agentIds });
  } catch {
    return res.status(500).json({ error: 'Failed to read blocked agents' });
  }
});

router.post('/', async (req, res) => {
  const agentId = typeof req.body?.agentId === 'string' ? req.body.agentId.trim() : '';
  const blocked = req.body?.blocked;
  if (agentId === '' || agentId.length > 200 || typeof blocked !== 'boolean') {
    return res.status(400).json({ error: 'agentId and blocked (boolean) are required' });
  }
  try {
    if (blocked) {
      await blocks().updateOne(
        { agentId, userId: req.user.id },
        {
          $set: { agentId, userId: req.user.id, updatedAt: new Date() },
          $setOnInsert: { createdAt: new Date() },
        },
        { upsert: true },
      );
    } else {
      await blocks().deleteOne({ agentId, userId: req.user.id });
    }
    return res.json({ agentId, blocked });
  } catch {
    return res.status(500).json({ error: 'Failed to save blocked agent' });
  }
});

module.exports = router;
