const express = require('express');
const { isValidMemoryKey, logger } = require('@librechat/data-schemas');
const {
  Tokenizer,
  generateCheckAccess,
  getMemoryAgentIdParam,
  createAgentMemoryPartitionMiddleware,
  blockFilteredMemoryContent,
  projectStoredMemories,
  createMemoryManagementHandlers,
  normalizeMemoryMetadataInput,
  rankMemoriesForQuery,
  findExpiringMemories,
  recallMemories,
  createMemoryRecallEmbeddingProvider,
  createMemoryVectorRecall,
  backfillMemoryEmbeddings,
} = require('@librechat/api');
const {
  PermissionTypes,
  PermissionBits,
  ResourceType,
  Permissions,
} = require('librechat-data-provider');
const { checkPermission, findAccessibleResources } = require('~/server/services/PermissionService');
const { hasCapability } = require('~/server/middleware/roles/capabilities');
const {
  getAllUserMemories,
  getUserMemories,
  toggleUserMemories,
  getRoleByName,
  createMemory,
  deleteMemory,
  setMemory,
  setMemoryById,
  deleteMemoryById,
  getAgent,
  getAgents,
  getMemoriesWithVectors,
  getMemoriesMissingEmbeddings,
  setMemoryEmbedding,
  createIndiaRecord,
  listIndiaRecords,
  updateIndiaRecord,
} = require('~/models');
const { requireJwtAuth, configMiddleware } = require('~/server/middleware');

const router = express.Router();

const memoryPayloadLimit = express.json({ limit: '100kb' });

const checkMemoryRead = generateCheckAccess({
  permissionType: PermissionTypes.MEMORIES,
  permissions: [Permissions.USE, Permissions.READ],
  getRoleByName,
});
const checkMemoryCreate = generateCheckAccess({
  permissionType: PermissionTypes.MEMORIES,
  permissions: [Permissions.USE, Permissions.CREATE],
  getRoleByName,
});
const checkMemoryUpdate = generateCheckAccess({
  permissionType: PermissionTypes.MEMORIES,
  permissions: [Permissions.USE, Permissions.UPDATE],
  getRoleByName,
});
const checkMemoryDelete = generateCheckAccess({
  permissionType: PermissionTypes.MEMORIES,
  permissions: [Permissions.USE, Permissions.UPDATE],
  getRoleByName,
});
const checkMemoryOptOut = generateCheckAccess({
  permissionType: PermissionTypes.MEMORIES,
  permissions: [Permissions.USE, Permissions.OPT_OUT],
  getRoleByName,
});
const opaqueMemoryHandlers = createMemoryManagementHandlers({
  setMemoryById,
  deleteMemoryById,
  projectStoredMemories,
  countTokens: (value) => Tokenizer.getTokenCount(value, 'o200k_base'),
});
/** Configured from RAG_EMBEDDING_* env; null keeps deterministic recall. */
const memoryRecallEmbeddings = createMemoryRecallEmbeddingProvider();

const MEMORY_PREFS_KIND = 'memory_preferences';

/** Per-user memory preferences kept alongside the opt-out flag on the user. */
async function readMemoryPrefs(userId) {
  const fallback = { excludeTemporaryChats: true };
  if (typeof listIndiaRecords !== 'function') {
    return fallback;
  }
  try {
    const rows = await listIndiaRecords(userId, MEMORY_PREFS_KIND, { limit: 1, sort: 'desc' });
    const data = rows?.[0]?.data ?? {};
    return {
      excludeTemporaryChats:
        typeof data.excludeTemporaryChats === 'boolean' ? data.excludeTemporaryChats : true,
    };
  } catch (_error) {
    return fallback;
  }
}

async function writeMemoryPrefs(userId, patch) {
  const current = await readMemoryPrefs(userId);
  const next = { ...current, ...patch };
  if (typeof listIndiaRecords !== 'function' || typeof createIndiaRecord !== 'function') {
    return next;
  }
  try {
    const rows = await listIndiaRecords(userId, MEMORY_PREFS_KIND, { limit: 1, sort: 'desc' });
    const existing = rows?.[0];
    if (existing && typeof updateIndiaRecord === 'function') {
      await updateIndiaRecord(userId, MEMORY_PREFS_KIND, existing.id, next);
    } else {
      await createIndiaRecord(userId, MEMORY_PREFS_KIND, next);
    }
  } catch (_error) {
    // Preference persistence is best-effort; the in-memory answer still applies.
  }
  return next;
}

router.use(requireJwtAuth);

/** Ten years is long enough to mean "keep it" without allowing a typo to overflow the date. */
const MAX_MEMORY_EXPIRY_DAYS = 3650;

/**
 * Parses `expiresInDays` from a request body into a Date (future), null (clear)
 * or undefined (not sent).
 */
function parseMemoryExpiry(value) {
  if (value === undefined) {
    return { valid: true, expiresAt: undefined };
  }
  if (value === null) {
    return { valid: true, expiresAt: null };
  }
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    value <= 0 ||
    value > MAX_MEMORY_EXPIRY_DAYS
  ) {
    return { valid: false };
  }
  return { valid: true, expiresAt: new Date(Date.now() + value * 86400000) };
}

const agentPartitionDependencies = {
  getAgent,
  getRoleByName,
  hasCapability,
  checkPermission,
};
const validateBodyAgentPartition = createAgentMemoryPartitionMiddleware({
  source: 'body',
  ...agentPartitionDependencies,
});
const validateQueryAgentPartition = createAgentMemoryPartitionMiddleware({
  source: 'query',
  ...agentPartitionDependencies,
});
const validateDeletedAgentPartition = createAgentMemoryPartitionMiddleware({
  source: 'query',
  allowMissingAgent: true,
  ...agentPartitionDependencies,
});
const createMemoryMiddleware = [
  memoryPayloadLimit,
  checkMemoryCreate,
  validateBodyAgentPartition,
  configMiddleware,
];
const updateMemoryMiddleware = [
  memoryPayloadLimit,
  checkMemoryUpdate,
  validateQueryAgentPartition,
  configMiddleware,
];

/** Resolves agent display names for agent-partitioned memories, restricted
 *  to agents the requester can VIEW — `agentId` is caller-supplied on write,
 *  so an unrestricted lookup would leak private agents' names. */
const withAgentNames = async (memories, user) => {
  const agentIds = [...new Set(memories.map((m) => m.agentId).filter(Boolean))];
  if (agentIds.length === 0) {
    return memories;
  }
  try {
    const accessibleIds = await findAccessibleResources({
      userId: user.id,
      role: user.role,
      resourceType: ResourceType.AGENT,
      requiredPermissions: PermissionBits.VIEW,
    });
    const agents = await getAgents({ id: { $in: agentIds }, _id: { $in: accessibleIds } });
    const namesById = new Map(agents.map((agent) => [agent.id, agent.name]));
    return memories.map((memory) =>
      memory.agentId
        ? { ...memory, agentName: namesById.get(memory.agentId) ?? undefined }
        : memory,
    );
  } catch (_error) {
    return memories;
  }
};

/**
 * GET /memories
 * Returns all memories for the authenticated user, sorted by updated_at (newest first).
 * Also includes memory usage percentage based on token limit.
 */
router.get('/', checkMemoryRead, configMiddleware, async (req, res) => {
  try {
    const memories = await getAllUserMemories(req.user.id);
    const projectedMemories = projectStoredMemories(memories, req.config?.filters);
    const namedMemories = await withAgentNames(projectedMemories, req.user);
    const rawQuery = typeof req.query?.q === 'string' ? req.query.q.trim().slice(0, 200) : '';

    const sortedMemories = rawQuery
      ? rankMemoriesForQuery(namedMemories, rawQuery)
      : namedMemories.sort(
          (a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime(),
        );
    const expiringSoon = findExpiringMemories(projectedMemories, 7).map((memory) => ({
      key: memory.key,
      expiresAt: new Date(memory.expiresAt).toISOString(),
      ...(memory._id ? { id: String(memory._id) } : {}),
      ...(memory.agentId ? { agentId: memory.agentId } : {}),
    }));

    /** Usage totals reflect the shared personal pool only — `tokenLimit`
     *  applies per partition, matching the inline tools' enforcement. */
    const totalTokens = memories.reduce((sum, memory) => {
      return sum + (memory.agentId ? 0 : memory.tokenCount || 0);
    }, 0);

    const appConfig = req.config;
    const memoryConfig = appConfig?.memory;
    const tokenLimit = memoryConfig?.tokenLimit;
    const charLimit = memoryConfig?.charLimit || 10000;

    let usagePercentage = null;
    if (tokenLimit && tokenLimit > 0) {
      usagePercentage = Math.min(100, Math.round((totalTokens / tokenLimit) * 100));
    }

    const memoryPrefs = await readMemoryPrefs(req.user.id);

    res.json({
      memories: sortedMemories,
      totalTokens,
      tokenLimit: tokenLimit || null,
      charLimit,
      usagePercentage,
      expiringSoon,
      excludeTemporaryChats: memoryPrefs.excludeTemporaryChats,
    });
  } catch (_error) {
    res.status(500).json({ error: 'Failed to retrieve memories.' });
  }
});

/**
 * GET /memories/recall
 * Semantic similarity rerank over bounded candidates when RAG_EMBEDDING_API_URL
 * is configured, otherwise deterministic relevance recall. `mode`/`fallback`/
 * `fallbackReason` tell the caller which path ran instead of pretending
 * semantic recall happened.
 */
router.get('/recall', checkMemoryRead, configMiddleware, async (req, res) => {
  try {
    const memories = await getAllUserMemories(req.user.id);
    const projected = projectStoredMemories(memories, req.config?.filters);
    const named = await withAgentNames(projected, req.user);
    const rawQuery = typeof req.query?.q === 'string' ? req.query.q : '';
    const rawLimit = parseInt(String(req.query?.limit ?? ''), 10);
    const limitInput = Number.isFinite(rawLimit) ? { limit: rawLimit } : {};
    const temporary =
      String(req.query?.temporary ?? req.query?.isTemporary ?? '').toLowerCase() === '1' ||
      String(req.query?.temporary ?? req.query?.isTemporary ?? '').toLowerCase() === 'true';
    if (temporary) {
      const prefs = await readMemoryPrefs(req.user.id);
      if (prefs.excludeTemporaryChats) {
        return res.json({
          memories: [],
          mode: 'deterministic',
          fallback: false,
          excluded: 'temporary_chat',
          query: rawQuery,
          limit: Math.min(Math.max(rawLimit || 5, 1), 20),
        });
      }
    }

    /**
     * Persistent index path: embed only the query and score vectors stored on
     * the memory rows. When the store has no vectors yet, fall through to the
     * bounded embedding rerank (or deterministic ranking).
     */
    if (
      memoryRecallEmbeddings != null &&
      typeof getMemoriesWithVectors === 'function'
    ) {
      const persistentRecall = createMemoryVectorRecall({
        userId: req.user.id,
        embedder: memoryRecallEmbeddings,
        store: {
          listWithVectors: ({ limit }) => getMemoriesWithVectors({ userId: req.user.id, limit }),
        },
      });
      const result = await recallMemories({
        memories: named,
        query: rawQuery,
        ...limitInput,
        vectorSearch: async (params) => {
          const hits = await persistentRecall(params);
          if (hits == null) {
            return null;
          }
          const projected = projectStoredMemories(hits, req.config?.filters);
          return withAgentNames(projected, req.user);
        },
      });
      if (result.mode === 'vector') {
        return res.json(result);
      }
      const fallbackResult = await recallMemories({
        memories: named,
        query: rawQuery,
        ...limitInput,
        embeddings: memoryRecallEmbeddings,
      });
      return res.json(fallbackResult);
    }

    const result = await recallMemories({
      memories: named,
      query: rawQuery,
      ...limitInput,
      embeddings: memoryRecallEmbeddings,
    });
    res.json(result);
  } catch (_error) {
    res.status(500).json({ error: 'Failed to recall memories.' });
  }
});

/**
 * GET /memories/export
 * Everything the assistant remembers about this user, as a JSON download.
 * Data portability: a user can take their memory out without deleting it, and
 * the file is the same shape `POST /memories` accepts back.
 */
router.get('/export', checkMemoryRead, async (req, res) => {
  try {
    const memories = await getAllUserMemories(req.user.id);
    const exported = memories.map((memory) => ({
      key: memory.key,
      value: memory.value,
      agentId: memory.agentId ? String(memory.agentId) : null,
      tokenCount: memory.tokenCount ?? null,
      updated_at: memory.updated_at ?? null,
      ...(memory.source ? { source: memory.source } : {}),
      ...(memory.confidence !== undefined ? { confidence: memory.confidence } : {}),
      ...(memory.metadata !== undefined ? { metadata: memory.metadata } : {}),
    }));
    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="baanzon-memory-${stamp}.json"`);
    res.send(JSON.stringify({ exportedAt: new Date().toISOString(), memories: exported }, null, 2));
  } catch (error) {
    logger.error('[memories] export failed', error);
    res.status(500).json({ error: 'Failed to export memories.' });
  }
});

/**
 * POST /memories
 * Creates a new memory entry for the authenticated user.
 * Body: { key: string, value: string }
 * Returns 201 and { created: true, memory: <createdDoc> } when successful.
 */
router.post('/', createMemoryMiddleware, async (req, res) => {
  const { key, value } = req.body;
  const agentId = getMemoryAgentIdParam(req.body.agentId);
  const expiry = parseMemoryExpiry(req.body.expiresInDays);
  if (!expiry.valid) {
    return res.status(400).json({ error: 'expiresInDays must be a positive number of days.' });
  }
  const expiresAt = expiry.expiresAt ?? undefined;
  const metadata = normalizeMemoryMetadataInput(req.body);
  if (!metadata.valid) {
    return res.status(400).json({ error: metadata.error });
  }

  if (typeof key !== 'string' || key.trim() === '') {
    return res.status(400).json({ error: 'Key is required and must be a non-empty string.' });
  }

  if (typeof value !== 'string' || value.trim() === '') {
    return res.status(400).json({ error: 'Value is required and must be a non-empty string.' });
  }

  if (!isValidMemoryKey(key.trim())) {
    return res.status(400).json({
      error: 'Key must only contain lowercase letters and underscores.',
    });
  }

  const appConfig = req.config;
  const memoryConfig = appConfig?.memory;
  const charLimit = memoryConfig?.charLimit || 10000;

  if (key.length > 1000) {
    return res.status(400).json({
      error: `Key exceeds maximum length of 1000 characters. Current length: ${key.length} characters.`,
    });
  }

  if (value.length > charLimit) {
    return res.status(400).json({
      error: `Value exceeds maximum length of ${charLimit} characters. Current length: ${value.length} characters.`,
    });
  }

  const normalizedMemory = { key: key.trim(), value: value.trim() };
  if (blockFilteredMemoryContent(req, res, normalizedMemory)) {
    return;
  }

  try {
    const tokenCount = Tokenizer.getTokenCount(value, 'o200k_base');

    const memories = await getUserMemories({ userId: req.user.id, agentId });

    const appConfig = req.config;
    const memoryConfig = appConfig?.memory;
    const tokenLimit = memoryConfig?.tokenLimit;

    if (tokenLimit) {
      const currentTotalTokens = memories.reduce(
        (sum, memory) => sum + (memory.tokenCount || 0),
        0,
      );
      if (currentTotalTokens + tokenCount > tokenLimit) {
        return res.status(400).json({
          error: `Adding this memory would exceed the token limit of ${tokenLimit}. Current usage: ${currentTotalTokens} tokens.`,
        });
      }
    }

    const result = await createMemory({
      userId: req.user.id,
      key: key.trim(),
      value: value.trim(),
      tokenCount,
      agentId,
      expiresAt,
      ...metadata.patch,
    });

    if (!result.ok) {
      return res.status(500).json({ error: 'Failed to create memory.' });
    }

    const updatedMemories = await getUserMemories({ userId: req.user.id, agentId });
    const newMemory = updatedMemories.find((m) => m.key === key.trim());

    res.status(201).json({ created: true, memory: newMemory });
  } catch (error) {
    if (error.message && error.message.includes('already exists')) {
      return res.status(409).json({ error: 'Memory with this key already exists.' });
    }
    res.status(500).json({ error: error.message });
  }
});

/**
 * PATCH /memories/preferences
 * Updates the user's memory preferences (e.g., enabling/disabling memories).
 * Body: { memories: boolean }
 * Returns 200 and { updated: true, preferences: { memories: boolean } } when successful.
 */
router.patch('/preferences', checkMemoryOptOut, async (req, res) => {
  const { memories, excludeTemporaryChats } = req.body ?? {};
  const hasMemories = memories !== undefined;
  const hasTempExclusion = excludeTemporaryChats !== undefined;

  if (!hasMemories && !hasTempExclusion) {
    return res.status(400).json({ error: 'memories or excludeTemporaryChats must be provided.' });
  }
  if (hasMemories && typeof memories !== 'boolean') {
    return res.status(400).json({ error: 'memories must be a boolean value.' });
  }
  if (hasTempExclusion && typeof excludeTemporaryChats !== 'boolean') {
    return res.status(400).json({ error: 'excludeTemporaryChats must be a boolean value.' });
  }

  try {
    let memoriesEnabled = req.user?.personalization?.memories ?? true;
    if (hasMemories) {
      const updatedUser = await toggleUserMemories(req.user.id, memories);
      if (!updatedUser) {
        return res.status(404).json({ error: 'User not found.' });
      }
      memoriesEnabled = updatedUser.personalization?.memories ?? true;
    }
    const prefs = hasTempExclusion
      ? await writeMemoryPrefs(req.user.id, { excludeTemporaryChats })
      : await readMemoryPrefs(req.user.id);

    res.json({
      updated: true,
      preferences: {
        memories: memoriesEnabled,
        excludeTemporaryChats: prefs.excludeTemporaryChats,
      },
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * POST /memories/embeddings/backfill
 * Embeds memories that have no persisted vector yet so recall can score the
 * stored index instead of re-embedding candidates on every request.
 */
router.post(
  '/embeddings/backfill',
  memoryPayloadLimit,
  checkMemoryUpdate,
  configMiddleware,
  async (req, res) => {
    if (
      memoryRecallEmbeddings == null ||
      typeof getMemoriesMissingEmbeddings !== 'function' ||
      typeof setMemoryEmbedding !== 'function'
    ) {
      return res.status(503).json({
        code: 'NOT_CONFIGURED',
        error: 'Memory embeddings are not configured on this deployment.',
      });
    }
    const rawLimit = Number(req.body?.limit);
    try {
      const result = await backfillMemoryEmbeddings({
        userId: req.user.id,
        embedder: memoryRecallEmbeddings,
        limit: Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : undefined,
        store: {
          listMissing: ({ userId, limit }) => getMemoriesMissingEmbeddings({ userId, limit }),
          setEmbedding: (params) => setMemoryEmbedding(params),
        },
      });
      res.json({ ok: true, ...result });
    } catch (_error) {
      res.status(500).json({ error: 'Failed to backfill memory embeddings.' });
    }
  },
);

router.patch(
  '/id/:id',
  memoryPayloadLimit,
  checkMemoryUpdate,
  validateQueryAgentPartition,
  configMiddleware,
  opaqueMemoryHandlers.updateById,
);
router.delete(
  '/id/:id',
  checkMemoryDelete,
  validateDeletedAgentPartition,
  opaqueMemoryHandlers.deleteById,
);

/**
 * PATCH /memories/:key
 * Updates the value of an existing memory entry for the authenticated user.
 * Body: { key?: string, value: string }
 * Returns 200 and { updated: true, memory: <updatedDoc> } when successful.
 */
router.patch('/:key', updateMemoryMiddleware, async (req, res) => {
  const { key: urlKey } = req.params;
  const { key: bodyKey, value } = req.body || {};
  const agentId = getMemoryAgentIdParam(req.query.agentId);
  const expiry = parseMemoryExpiry(req.body?.expiresInDays);
  if (!expiry.valid) {
    return res.status(400).json({ error: 'expiresInDays must be a positive number of days.' });
  }
  const metadata = normalizeMemoryMetadataInput(req.body);
  if (!metadata.valid) {
    return res.status(400).json({ error: metadata.error });
  }

  if (typeof value !== 'string' || value.trim() === '') {
    return res.status(400).json({ error: 'Value is required and must be a non-empty string.' });
  }

  if (bodyKey !== undefined && typeof bodyKey !== 'string') {
    return res.status(400).json({ error: 'Key must be a string.' });
  }

  const newKey = bodyKey === undefined ? urlKey : bodyKey.trim();

  if (newKey !== urlKey && !isValidMemoryKey(newKey)) {
    return res.status(400).json({
      error: 'Key must only contain lowercase letters and underscores.',
    });
  }

  const appConfig = req.config;
  const memoryConfig = appConfig?.memory;
  const charLimit = memoryConfig?.charLimit || 10000;

  if (newKey.length > 1000) {
    return res.status(400).json({
      error: `Key exceeds maximum length of 1000 characters. Current length: ${newKey.length} characters.`,
    });
  }

  if (value.length > charLimit) {
    return res.status(400).json({
      error: `Value exceeds maximum length of ${charLimit} characters. Current length: ${value.length} characters.`,
    });
  }

  if (blockFilteredMemoryContent(req, res, { key: newKey, value })) {
    return;
  }

  try {
    const tokenCount = Tokenizer.getTokenCount(value, 'o200k_base');

    const memories = await getUserMemories({ userId: req.user.id, agentId });
    const existingMemory = memories.find((m) => m.key === urlKey);

    if (!existingMemory) {
      return res.status(404).json({ error: 'Memory not found.' });
    }

    if (newKey !== urlKey) {
      const keyExists = memories.find((m) => m.key === newKey);
      if (keyExists) {
        return res.status(409).json({ error: 'Memory with this key already exists.' });
      }

      const createResult = await createMemory({
        userId: req.user.id,
        key: newKey,
        value,
        tokenCount,
        agentId,
        ...(expiry.expiresAt instanceof Date ? { expiresAt: expiry.expiresAt } : {}),
        ...metadata.patch,
      });

      if (!createResult.ok) {
        return res.status(500).json({ error: 'Failed to create new memory.' });
      }

      const deleteResult = await deleteMemory({ userId: req.user.id, key: urlKey, agentId });
      if (!deleteResult.ok) {
        return res.status(500).json({ error: 'Failed to delete old memory.' });
      }
    } else {
      const result = await setMemory({
        userId: req.user.id,
        key: newKey,
        value,
        tokenCount,
        agentId,
        expiresAt: expiry.expiresAt,
        ...metadata.patch,
      });

      if (!result.ok) {
        return res.status(500).json({ error: 'Failed to update memory.' });
      }
    }

    const updatedMemories = await getUserMemories({ userId: req.user.id, agentId });
    const updatedMemory = updatedMemories.find((m) => m.key === newKey);

    res.json({ updated: true, memory: updatedMemory });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * DELETE /memories/:key
 * Deletes a memory entry for the authenticated user.
 * Returns 200 and { deleted: true } when successful.
 */
router.delete('/:key', checkMemoryDelete, validateDeletedAgentPartition, async (req, res) => {
  const { key } = req.params;
  const agentId = getMemoryAgentIdParam(req.query.agentId);

  try {
    const result = await deleteMemory({ userId: req.user.id, key, agentId });

    if (!result.ok) {
      return res.status(404).json({ error: 'Memory not found.' });
    }

    res.json({ deleted: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
