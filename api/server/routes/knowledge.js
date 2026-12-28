const express = require('express');
const mongoose = require('mongoose');
const {
  createRagRoutes,
  createRagIntegration,
  createConnectorService,
  createKnowledgeConnectorSync,
  InMemoryVectorStore,
  MongoVectorStore,
  DEFAULT_MONGO_VECTOR_COLLECTION,
  RAG_DEFAULTS,
} = require('@librechat/api');
const {
  requireJwtAuth,
  configMiddleware,
  createKnowledgeLimiters,
} = require('~/server/middleware');

const router = express.Router();
const { knowledgeIpLimiter, knowledgeUserLimiter } = createKnowledgeLimiters();

/**
 * Knowledge bases and retrieval (blueprint §24, §45).
 *
 * Durable collection metadata comes from the `KnowledgeCollection` model; the
 * RAG service, its validation and its status mapping live in `@librechat/api`,
 * so this file only builds the runtime and registers routes. Retrieval tuning is
 * read from `req.config.rag` per request, set in `baanzon.yaml`.
 */
const knowledgeMethods = require('~/models');

/**
 * The index is built once here rather than per request — a per-request store
 * would give every user a private copy of the vectors. It is MongoDB-backed so
 * a restart does not drop the vectors a collection's ledger still counts; the
 * connection is resolved lazily because it is not open at module load.
 * `RAG_VECTOR_STORE=memory` falls back to the process-scoped store.
 */
const useMemoryStore = (process.env.RAG_VECTOR_STORE || '').toLowerCase() === 'memory';
const memoryStore = new InMemoryVectorStore({
  maxCollections: RAG_DEFAULTS.inMemoryMaxCollections,
  maxChunks: RAG_DEFAULTS.inMemoryMaxChunks,
});
const mongoStore = useMemoryStore
  ? null
  : new MongoVectorStore({
      collection: () => mongoose.connection.db.collection(DEFAULT_MONGO_VECTOR_COLLECTION),
      maxCollections: RAG_DEFAULTS.inMemoryMaxCollections,
      maxChunks: RAG_DEFAULTS.inMemoryMaxChunks,
    });

/** MongoDB when a connection is open; the process-scoped store otherwise (tests, early boot). */
const activeStore = () =>
  mongoStore != null && mongoose.connection?.db != null ? mongoStore : memoryStore;

const vectorStore = {
  upsertChunk: (collectionId, chunk) => activeStore().upsertChunk(collectionId, chunk),
  upsertChunks: (collectionId, chunks) => activeStore().upsertChunks(collectionId, chunks),
  semanticSearch: (collectionId, query, limit) =>
    activeStore().semanticSearch(collectionId, query, limit),
  deleteDocument: (collectionId, documentId) =>
    activeStore().deleteDocument(collectionId, documentId),
  deleteCollection: (collectionId) => activeStore().deleteCollection(collectionId),
  countChunks: (collectionId) => activeStore().countChunks(collectionId),
  applyLimits: (options) => activeStore().applyLimits?.(options),
};

/**
 * The semantic half is a boot-time integration, resolved from the environment
 * once — the route factory takes its collaborators at construction, so a
 * provider cannot be rebuilt per request. Unset, the domain ingests and
 * retrieves keyword-only, which is the guaranteed fallback.
 */
const { embedder, semantic, reranker } = createRagIntegration({ vectorStore });

/**
 * Connector sync seam: reuses the connected-provider service from the
 * Connectors workspace so a collection can ingest Drive/Slack/Notion items.
 * Built lazily so the route module stays loadable when connectors are unused.
 */
let connectorSync;
try {
  const connectorService = createConnectorService({ store: knowledgeMethods, env: process.env });
  connectorSync = createKnowledgeConnectorSync({
    executeTool: (userId, provider, operation, params) =>
      connectorService.executeTool(userId, provider, operation, params),
  });
} catch (_error) {
  connectorSync = undefined;
}

const routes = createRagRoutes({
  knowledgeMethods,
  vectorStore,
  ...(semantic ? { semantic } : {}),
  ...(embedder ? { embedder } : {}),
  ...(reranker ? { reranker } : {}),
  ...(connectorSync ? { connectorSync } : {}),
});

/** Auth first (the user limiter keys on the resolved user), then both windows. */
router.use(requireJwtAuth, knowledgeIpLimiter, knowledgeUserLimiter);

router.get('/', configMiddleware, routes.listCollections);
router.post('/', configMiddleware, routes.createCollection);

router.get('/:collectionId', configMiddleware, routes.getCollection);
router.patch('/:collectionId', configMiddleware, routes.updateCollection);
router.delete('/:collectionId', configMiddleware, routes.deleteCollection);

router.post('/:collectionId/documents', configMiddleware, routes.addDocument);
router.delete('/:collectionId/documents/:documentId', configMiddleware, routes.deleteDocument);

router.post('/:collectionId/retrieve', configMiddleware, routes.retrieve);
router.post('/:collectionId/reindex', configMiddleware, routes.reindexCollection);
router.post('/:collectionId/sync', configMiddleware, routes.syncConnector);

module.exports = router;
