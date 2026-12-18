const express = require('express');
const { runRewrite } = require('@librechat/api');
const { requireJwtAuth } = require('~/server/middleware');
const { rewriteLimiter } = require('~/server/middleware/limiters/rewriteLimiter');
const configMiddleware = require('~/server/middleware/config/app');
const db = require('~/models');

const router = express.Router();

router.post('/', requireJwtAuth, configMiddleware, rewriteLimiter, async (req, res) => {
  const { status, body } = await runRewrite({
    req,
    db: {
      getUserKey: db.getUserKey,
      getUserKeyValues: db.getUserKeyValues,
      getRecentConversations: (userId, options) => db.getConvosByCursor(userId, options),
      getAgent: db.getAgent,
    },
  });
  return res.status(status).json(body);
});

module.exports = router;
