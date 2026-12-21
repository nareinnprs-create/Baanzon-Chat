/**
 * Audio Overviews (two-voice podcast generation).
 *
 * Thin wiring: all behavior lives in @librechat/api's audioOverview module.
 * This file resolves sources through existing models, builds the LLM caller
 * from the shared gateway env, and speaks segments through the same TTS
 * ladder Voice Mode uses.
 */
const express = require('express');
const mongoose = require('mongoose');
const { createAudioOverviewHandlers, createAudioOverviewLlm } = require('@librechat/api');
const { logger } = require('@librechat/data-schemas');
const requireJwtAuth = require('~/server/middleware/requireJwtAuth');
const { ttsLimiter } = require('~/server/middleware/limiters/ttsLimiter');
const { resolveModelChain } = require('~/server/services/billing/modelRouter');
const { synthesize, cfRun } = require('~/server/services/Voice/ttsLadder');
const db = require('~/models');

const router = express.Router();

const llmBaseUrl = process.env.OPRAIZ_BASEURL;
const llmApiKey = process.env.OPRAIZ_API_KEY;
const llm =
  llmBaseUrl && llmApiKey
    ? createAudioOverviewLlm({
        baseUrl: llmBaseUrl,
        apiKey: llmApiKey,
        model:
          process.env.AUDIO_OVERVIEWS_MODEL || resolveModelChain('lite', 'baanzon-intelligence')[0],
      })
    : undefined;

const SPEAKERS = { host: 'asteria', guest: 'orion' };

/**
 * Two voices where the provider supports speaker selection (English aura-1),
 * otherwise the shared ladder's fixed voice for the language. Any provider
 * failure propagates to the handler's silent-fallback policy.
 */
async function synthesizeSegment({ text, language, speaker }) {
  if (language === 'en') {
    try {
      const response = await cfRun('@cf/deepgram/aura-1', {
        text,
        speaker: SPEAKERS[speaker] || SPEAKERS.host,
      });
      const buffer = Buffer.from(await response.arrayBuffer());
      if (buffer.length > 0) {
        return { buffer, mime: 'audio/mpeg', engine: `aura-1:${speaker}` };
      }
    } catch (error) {
      logger.debug(`[audioOverviews] aura speaker call failed: ${error.message}`);
    }
  }
  if (language === 'es') {
    try {
      const response = await cfRun('@cf/deepgram/aura-2-es', { text });
      const buffer = Buffer.from(await response.arrayBuffer());
      if (buffer.length > 0) {
        return { buffer, mime: 'audio/mpeg', engine: 'aura-2-es' };
      }
    } catch (error) {
      logger.debug(`[audioOverviews] aura-2-es call failed: ${error.message}`);
    }
  }
  const result = await synthesize(text, language);
  return { buffer: result.buffer, mime: result.mime, engine: result.engine || 'tts' };
}

function messageTitle(message) {
  return message?.isCreatedByUser ? 'User' : message?.sender || 'Assistant';
}

async function resolveConversation(userId, conversationId) {
  const convo = await db.getConvo(userId, conversationId);
  if (!convo) {
    return null;
  }
  const messages = await db.getMessages(
    { conversationId, user: userId },
    'text sender isCreatedByUser createdAt',
    { sort: { createdAt: 1 }, limit: 160 },
  );
  const documents = (messages || [])
    .filter((message) => typeof message?.text === 'string' && message.text.trim())
    .map((message) => ({ title: messageTitle(message), text: message.text }));
  return { title: convo.title || 'Conversation', documents };
}

async function loadKnowledgeDocuments(userId, collectionId) {
  const collection = await db.getKnowledgeCollection(userId, collectionId);
  if (!collection) {
    return null;
  }
  const documents = [];
  if (collection.description) {
    documents.push({ title: 'Description', text: collection.description });
  }
  const dbConn = mongoose.connection?.db;
  if (dbConn) {
    const chunks = await dbConn
      .collection('rag_chunks')
      .find({ collectionId })
      .sort({ documentId: 1, chunkIndex: 1 })
      .limit(300)
      .project({ text: 1, documentId: 1, metadata: 1 })
      .toArray();
    const grouped = new Map();
    for (const chunk of chunks) {
      if (typeof chunk?.text !== 'string' || !chunk.text.trim()) {
        continue;
      }
      const key = String(chunk.documentId || 'document');
      const entry = grouped.get(key) || {
        title: (chunk.metadata && (chunk.metadata.filename || chunk.metadata.title)) || key,
        parts: [],
      };
      entry.parts.push(chunk.text);
      grouped.set(key, entry);
    }
    for (const entry of grouped.values()) {
      documents.push({ title: entry.title, text: entry.parts.join('\n\n') });
    }
  }
  return { title: collection.name, documents };
}

const resolveKnowledge = loadKnowledgeDocuments;

async function resolveProject(userId, projectId) {
  const project = await db.getChatProject(userId, projectId);
  if (!project) {
    return null;
  }
  const documents = [];
  if (project.description) {
    documents.push({ title: 'Project brief', text: project.description });
  }
  if (project.instructions) {
    documents.push({ title: 'Project instructions', text: project.instructions });
  }
  for (const decision of project.decisions || []) {
    if (decision?.text) {
      documents.push({ title: 'Project decision', text: decision.text });
    }
  }
  for (const collectionId of (project.knowledgeCollectionIds || []).slice(0, 3)) {
    try {
      const knowledge = await loadKnowledgeDocuments(userId, collectionId);
      if (!knowledge) {
        continue;
      }
      for (const doc of knowledge.documents) {
        documents.push({ title: `${knowledge.title} — ${doc.title}`, text: doc.text });
      }
    } catch (error) {
      logger.warn(`[audioOverviews] project knowledge ${collectionId} skipped: ${error.message}`);
    }
  }
  try {
    const page = await db.getConvosByCursor(userId, { projectId, limit: 5 });
    for (const convo of page?.conversations || []) {
      if (!convo?.conversationId) {
        continue;
      }
      const messages = await db.getMessages(
        { conversationId: convo.conversationId, user: convo.user || userId },
        'text sender isCreatedByUser createdAt',
        { sort: { createdAt: 1 }, limit: 40 },
      );
      for (const message of messages || []) {
        if (typeof message?.text === 'string' && message.text.trim()) {
          documents.push({
            title: convo.title || 'Project chat',
            text: message.text,
          });
        }
      }
    }
  } catch (error) {
    logger.warn(`[audioOverviews] project chats skipped: ${error.message}`);
  }
  if (documents.length === 0 && project.name) {
    documents.push({ title: 'Project', text: project.name });
  }
  return { title: project.name || 'Project', documents };
}

const silentFallback =
  process.env.NODE_ENV !== 'production' ||
  process.env.AUDIO_OVERVIEWS_SILENT_FALLBACK === 'true' ||
  process.env.AUDIO_OVERVIEWS_MOCK_TTS === 'true';

const handlers = createAudioOverviewHandlers({
  listAudioOverviews: db.listAudioOverviews,
  getAudioOverview: db.getAudioOverview,
  getAudioOverviewAudio: db.getAudioOverviewAudio,
  createAudioOverview: db.createAudioOverview,
  updateAudioOverview: db.updateAudioOverview,
  deleteAudioOverview: db.deleteAudioOverview,
  resolveConversation,
  resolveProject,
  resolveKnowledge,
  llm,
  synthesize: synthesizeSegment,
  silentFallback,
});

router.use(requireJwtAuth);

router.get('/', handlers.list);
router.post('/', ttsLimiter, handlers.create);
router.get('/:overviewId/stream', handlers.stream);
router.get('/:overviewId/download', handlers.download);
router.post('/:overviewId/regenerate', ttsLimiter, handlers.regenerate);
router.get('/:overviewId', handlers.get);
router.delete('/:overviewId', handlers.remove);

module.exports = router;
