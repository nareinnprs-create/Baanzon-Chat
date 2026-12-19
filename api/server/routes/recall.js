const express = require('express');
const { MeiliSearch } = require('meilisearch');
const {
  isEnabled,
  runRecall,
  runRecallAnswer,
  RECALL_ANSWER_MODEL_DEFAULT,
} = require('@librechat/api');
const { requireJwtAuth } = require('~/server/middleware');
const { recallLimiter } = require('~/server/middleware/limiters/recallLimiter');
const db = require('~/models');

const router = express.Router();

/** Same gates as the mongoMeili plugin: search on, Meili reachable. */
const search =
  isEnabled(process.env.SEARCH) && process.env.MEILI_HOST && process.env.MEILI_MASTER_KEY
    ? (() => {
        const client = new MeiliSearch({
          host: process.env.MEILI_HOST,
          apiKey: process.env.MEILI_MASTER_KEY,
        });
        return (index, q, params) => client.index(index).search(q, params);
      })()
    : null;

/** Batched, user-scoped hydration of title/updatedAt from Mongo. */
const getConvoMap = async (userId, conversationIds) => {
  const { convoMap } = await db.getConvosQueried(
    userId,
    conversationIds.map((conversationId) => ({ conversationId })),
    null,
    conversationIds.length,
  );
  return convoMap;
};

/** Cloudflare Workers AI text model wiring; null when env is missing. */
const createRecallAnswerFn = () => {
  const account = process.env.CF_ACCOUNT_ID;
  const token = process.env.CF_API_TOKEN;
  if (!account || !token) {
    return null;
  }
  return async ({ system, user }) => {
    const response = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${account}/ai/v1/chat/completions`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(20000),
        body: JSON.stringify({
          model: process.env.RECALL_ANSWER_MODEL || RECALL_ANSWER_MODEL_DEFAULT,
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: user },
          ],
          max_tokens: 512,
          temperature: 0.2,
        }),
      },
    );
    if (!response.ok) {
      throw new Error(`Recall answer model returned ${response.status}`);
    }
    const payload = await response.json();
    const content = payload?.choices?.[0]?.message?.content ?? payload?.response ?? '';
    return typeof content === 'string' ? content : '';
  };
};

router.get('/', requireJwtAuth, recallLimiter, async (req, res) => {
  const { status, body } = await runRecall({
    query: req.query.q,
    userId: req.user?.id,
    search,
    getConvoMap,
  });
  return res.status(status).json(body);
});

router.post('/answer', requireJwtAuth, recallLimiter, async (req, res) => {
  const { status, body } = await runRecallAnswer({
    query: req.body?.query,
    userId: req.user?.id,
    search,
    getConvoMap,
    askModel: createRecallAnswerFn(),
  });
  return res.status(status).json(body);
});

module.exports = router;
