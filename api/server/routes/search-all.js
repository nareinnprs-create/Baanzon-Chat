const express = require('express');
const { MeiliSearch } = require('meilisearch');
const { createSearchHandlers, isEnabled, runRecall } = require('@librechat/api');
const requireJwtAuth = require('~/server/middleware/requireJwtAuth');
const { searchLimiter } = require('~/server/middleware/limiters/searchLimiter');
const db = require('~/models');

const router = express.Router();

/**
 * Optional Meilisearch conversation search: rides the same `convos`/`messages`
 * indexes and user-scoped hydration as `/api/recall` when SEARCH + Meili are
 * configured. Without it (or for 1-char queries / failures) the handler keeps
 * the bounded regex store path.
 */
function createFullTextConversationSearch() {
  if (!isEnabled(process.env.SEARCH) || !process.env.MEILI_HOST || !process.env.MEILI_MASTER_KEY) {
    return null;
  }
  const client = new MeiliSearch({
    host: process.env.MEILI_HOST,
    apiKey: process.env.MEILI_MASTER_KEY,
  });
  const search = (index, q, params) => client.index(index).search(q, params);
  const getConvoMap = async (userId, conversationIds) => {
    const { convoMap } = await db.getConvosQueried(
      userId,
      conversationIds.map((conversationId) => ({ conversationId })),
      null,
      conversationIds.length,
    );
    return convoMap;
  };
  return async (user, query, limit) => {
    if (query.length < 2) {
      return null;
    }
    const { status, body } = await runRecall({
      query,
      userId: user,
      search,
      getConvoMap,
      limit,
    });
    if (status !== 200) {
      throw new Error(body?.message || `Recall search returned ${status}`);
    }
    return body.hits.map((hit) => ({
      conversationId: hit.conversationId,
      title: hit.title,
      updatedAt: hit.updatedAt,
    }));
  };
}

const handlers = createSearchHandlers({
  store: {
    searchConversationsByTitle: db.searchConversationsByTitle,
    searchChatProjectsByTitle: db.searchChatProjectsByTitle,
    searchMemoriesByKeyOrValue: db.searchMemoriesByKeyOrValue,
    searchFilesByFilename: db.searchFilesByFilename,
    searchArtifactsByTitle: db.searchArtifactsByTitle,
  },
  searchConversationsFullText: createFullTextConversationSearch(),
});

router.use(requireJwtAuth);
router.use(searchLimiter);

router.get('/', handlers.searchAll);

module.exports = router;
