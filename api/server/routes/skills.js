const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const express = require('express');
const mongoose = require('mongoose');
const {
  createImportHandler,
  blockFilteredSkillFile,
  buildSkillSnapshot,
  generateCheckAccess,
  getStorageMetadata,
  resolveRequestTenantId,
  restoreTenantContextFromReq,
  runSkillSample,
  serializeSkillVersionSnapshot,
  snapshotToUpdate,
  SkillSampleUnavailableError,
  SKILL_SAMPLE_MAX_LENGTH,
  createMarketplaceHandlers,
  ioredisClient,
  cacheConfig,
} = require('@librechat/api');
const { logger } = require('@librechat/data-schemas');
const {
  PermissionBits,
  PermissionTypes,
  Permissions,
  FileContext,
  mergeFileConfig,
  SKILL_NAME_MAX_LENGTH,
  SKILL_DESCRIPTION_MAX_LENGTH,
  SKILL_BODY_MAX_LENGTH,
  SKILL_NAME_PATTERN,
} = require('librechat-data-provider');
const {
  createSkill,
  getSkillById,
  updateSkill,
  deleteSkill,
  upsertSkillFile,
  getSkillFileByPath,
  getRoleByName,
} = require('~/models');
const { requireJwtAuth, requireAdminMfa, canAccessSkillResource } = require('~/server/middleware');
const { grantPermission } = require('~/server/services/PermissionService');
const { getStrategyFunctions } = require('~/server/services/Files/strategies');
const { createFileLimiters } = require('~/server/middleware/limiters/uploadLimiters');
const { maybeRunGitHubSkillSyncForRequest } = require('~/server/services/Skills/sync');
const configMiddleware = require('~/server/middleware/config/app');
const { getFileStrategy } = require('~/server/utils/getFileStrategy');

const router = express.Router();

// ---------------------------------------------------------------------------
// Multer: memory storage for skill imports (zip processed in-memory)
// ---------------------------------------------------------------------------
const ALLOWED_EXTENSIONS = new Set(['.md', '.zip', '.skill']);
const MAX_IMPORT_SIZE = 50 * 1024 * 1024; // 50 MB

const memoryStorage = multer.memoryStorage();

function getSkillImportSizeLimit(req) {
  const fileConfig = mergeFileConfig(req.config?.fileConfig);
  return fileConfig.skills?.fileSizeLimit ?? MAX_IMPORT_SIZE;
}

const skillImportFilter = (_req, file, cb) => {
  const ext = path.extname(file.originalname).toLowerCase();
  if (ALLOWED_EXTENSIONS.has(ext)) {
    cb(null, true);
  } else {
    // N.B. The error handler at the bottom of this file matches this "Only " prefix.
    cb(new Error('Only .md, .zip, and .skill files are allowed'), false);
  }
};

const skillUpload = (req, res, next) =>
  multer({
    storage: memoryStorage,
    fileFilter: skillImportFilter,
    limits: { fileSize: getSkillImportSizeLimit(req) },
  }).single('file')(req, res, next);

// Per-file upload (for adding individual files to an existing skill)
const MAX_SINGLE_FILE_SIZE = 10 * 1024 * 1024; // 10 MB
const singleFileUpload = multer({
  storage: memoryStorage,
  limits: { fileSize: MAX_SINGLE_FILE_SIZE },
});

// ---------------------------------------------------------------------------
// Role-based capability gates
// ---------------------------------------------------------------------------
const checkSkillAccess = generateCheckAccess({
  permissionType: PermissionTypes.SKILLS,
  permissions: [Permissions.USE],
  getRoleByName,
});
const checkSkillCreate = generateCheckAccess({
  permissionType: PermissionTypes.SKILLS,
  permissions: [Permissions.USE, Permissions.CREATE],
  getRoleByName,
});

// ---------------------------------------------------------------------------
// Rate limiters (reuse existing file upload limiters)
// ---------------------------------------------------------------------------
const { fileUploadIpLimiter, fileUploadUserLimiter } = createFileLimiters();

router.use(requireJwtAuth);
router.use(configMiddleware);
router.use(checkSkillAccess);

// ---------------------------------------------------------------------------
// CRUD handlers
// ---------------------------------------------------------------------------
const { getSkillsHandlers } = require('~/server/services/Skills/handlers');
const { getSkillTreeHandlers } = require('~/server/services/Skills/treeHandlers');
const handlers = getSkillsHandlers();

/**
 * Skill version history. Creates/imports snapshot version 1, each PATCH
 * snapshots the pre-update state under its version number, and a restore
 * snapshots the current state and re-applies an older snapshot through the
 * normal update path (so validation and the version bump still happen).
 */
const skillVersions = () => mongoose.connection.db.collection('skillversions');

async function snapshotSkillVersion(skillId) {
  const skill = await getSkillById(skillId);
  if (!skill) {
    return;
  }
  const snapshot = buildSkillSnapshot(skill);
  await skillVersions().updateOne(
    { skillId: snapshot.skillId, version: snapshot.version },
    { $setOnInsert: snapshot },
    { upsert: true },
  );
}

const snapshotBeforeUpdate = async (req, _res, next) => {
  try {
    await snapshotSkillVersion(req.params.id);
  } catch (error) {
    logger.warn(`[skills] version snapshot failed: ${error?.message}`);
  }
  next();
};

/**
 * Wraps a 201 skill-creating handler so the newly created skill gets its
 * initial version snapshot before the response is sent (best effort).
 */
const snapshotOnCreate = (handler) => async (req, res, next) => {
  const originalJson = res.json.bind(res);
  let pending = null;
  let capturedBody;
  res.json = (body) => {
    const skillId =
      res.statusCode === 201 && body && typeof body === 'object'
        ? String(body._id ?? body.id ?? '')
        : '';
    if (!skillId) {
      return originalJson(body);
    }
    capturedBody = body;
    pending = snapshotSkillVersion(skillId).catch((error) => {
      logger.warn(`[skills] initial version snapshot failed: ${error?.message}`);
    });
    return res;
  };
  try {
    await handler(req, res, next);
    if (pending) {
      await pending;
      if (!res.headersSent) {
        originalJson(capturedBody);
      }
    }
  } catch (error) {
    next(error);
  }
};

/**
 * The skill-tree handlers are built once and share this router's auth/config
 * middleware. Deps are resolved in the service module, so this file only wires
 * routes.
 */
const treeHandlers = getSkillTreeHandlers();

// ---------------------------------------------------------------------------
// File storage helper: resolve the active strategy's saveBuffer
// ---------------------------------------------------------------------------
function resolveSkillStorage(req, { isImage = false } = {}) {
  const source = getFileStrategy(req.config, { context: FileContext.skill_file, isImage });
  const strategy = getStrategyFunctions(source);
  if (!strategy.saveBuffer) {
    throw new Error(`Storage backend "${source}" does not support file writes`);
  }
  return { saveBuffer: strategy.saveBuffer, source };
}

// ---------------------------------------------------------------------------
// Import handler (zip/md/skill → create skill + files)
// ---------------------------------------------------------------------------
const importHandler = createImportHandler({
  limits: (req) => ({
    maxZipBytes: getSkillImportSizeLimit(req),
  }),
  createSkill,
  getSkillById,
  deleteSkill,
  upsertSkillFile,
  saveBuffer: (req, { userId, buffer, fileName, basePath, isImage, tenantId }) => {
    const requestTenantId = tenantId ?? resolveRequestTenantId(req);
    const storage = resolveSkillStorage(req, { isImage });
    return storage
      .saveBuffer({ userId, buffer, fileName, basePath, tenantId: requestTenantId })
      .then((filepath) => ({
        filepath,
        source: storage.source,
        ...getStorageMetadata({ filepath, source: storage.source }),
      }));
  },
  deleteFile: (req, file) => {
    const { deleteFile } = getStrategyFunctions(file.source);
    if (deleteFile) {
      return deleteFile(req, file);
    }
    return Promise.resolve();
  },
  grantPermission,
});

// ---------------------------------------------------------------------------
// Per-file upload handler (add a single file to an existing skill)
// ---------------------------------------------------------------------------
async function uploadFileHandler(req, res) {
  try {
    const { file } = req;
    if (!file) {
      return res.status(400).json({ error: 'No file provided' });
    }

    const skillId = req.params.id;
    const relativePath = req.body.relativePath;
    if (!relativePath) {
      return res.status(400).json({ error: 'relativePath is required in form body' });
    }
    if (relativePath.toUpperCase() === 'SKILL.MD') {
      return res.status(400).json({ error: 'SKILL.md is reserved; update the skill body instead' });
    }
    // Reject traversal, absolute paths, empty/dot segments — matches model-layer validator
    // so storage writes don't happen before DB rejects the path.
    if (
      !/^[a-zA-Z0-9._\-/]+$/.test(relativePath) ||
      /^\//.test(relativePath) ||
      relativePath.split('/').some((s) => s === '' || s === '.' || s === '..')
    ) {
      return res.status(400).json({ error: 'Invalid file path' });
    }
    if (
      blockFilteredSkillFile(req.config?.filters, res, {
        buffer: file.buffer,
        originalName: file.originalname,
        relativePath,
      })
    ) {
      return res;
    }

    const tenantId = resolveRequestTenantId(req);

    // Look up existing file before saving — needed to clean up old blob on replace
    const existingFile = await getSkillFileByPath(skillId, relativePath);

    const fileId = crypto.randomUUID();
    const filename = file.originalname;
    const storageFileName = `${fileId}__${filename}`;

    const isImage = (file.mimetype || '').startsWith('image/');
    const storage = resolveSkillStorage(req, { isImage });
    const filepath = await storage.saveBuffer({
      userId: req.user.id,
      buffer: file.buffer,
      fileName: storageFileName,
      basePath: 'uploads',
      tenantId,
    });
    const storageMetadata = getStorageMetadata({ filepath, source: storage.source });

    let result;
    try {
      result = await upsertSkillFile({
        skillId,
        relativePath,
        file_id: fileId,
        filename,
        filepath,
        ...storageMetadata,
        source: storage.source,
        mimeType: file.mimetype || 'application/octet-stream',
        bytes: file.size,
        isExecutable: false,
        author: req.user._id,
        tenantId,
      });
    } catch (dbError) {
      // Clean up the stored blob so it doesn't leak on DB failure
      try {
        const { deleteFile } = getStrategyFunctions(storage.source);
        if (deleteFile) {
          await deleteFile(req, { filepath, user: req.user.id, tenantId });
        }
      } catch (cleanupErr) {
        logger.error('[uploadFile] Failed to clean up orphaned blob:', cleanupErr);
      }
      throw dbError;
    }

    // Clean up old blob if this was a replace (different filepath means new storage object)
    if (existingFile && existingFile.filepath !== filepath) {
      const { deleteFile: delOld } = getStrategyFunctions(existingFile.source);
      if (delOld) {
        delOld(req, {
          filepath: existingFile.filepath,
          user: existingFile.author ?? req.user.id,
          tenantId: existingFile.tenantId ?? tenantId,
        }).catch((e) => logger.error('[uploadFile] Old blob cleanup failed:', e));
      }
    }

    return res.status(200).json(result);
  } catch (error) {
    if (error.code === 'SKILL_FILE_VALIDATION_FAILED') {
      return res.status(400).json({ error: error.message });
    }
    logger.error('[uploadFile] Error:', error);
    return res.status(500).json({ error: 'Failed to upload file' });
  }
}

// ---------------------------------------------------------------------------
// Marketplace (publish/install/reviews/moderation/analytics)
// ---------------------------------------------------------------------------
const skillMarketplace = createMarketplaceHandlers({
  kind: 'skill',
  collections: () => ({
    listings: mongoose.connection.db.collection('skill_marketplace_listings'),
    installs: mongoose.connection.db.collection('skill_marketplace_installs'),
    reviews: mongoose.connection.db.collection('skill_marketplace_reviews'),
  }),
  redis: cacheConfig?.USE_REDIS ? ioredisClient : null,
});

const withSkillMarketplaceSource = (req, res, next) => {
  const skill = req.resourceAccess?.resourceInfo;
  if (!skill) {
    return res.status(404).json({ error: 'Skill not found' });
  }
  req.marketplaceSource = {
    resourceId: String(skill._id),
    name: skill.name,
    displayTitle: skill.displayTitle,
    description: skill.description,
    category: skill.category,
    authorId: skill.author?.toString?.() ?? String(skill.author ?? ''),
    authorName: skill.authorName,
    tenantId: skill.tenantId ?? null,
    version: skill.version,
  };
  return next();
};

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------
async function maybeStartRequestSkillSync(req, _res, next) {
  try {
    await maybeRunGitHubSkillSyncForRequest(req);
  } catch (error) {
    logger.error('[GET /skills] Failed to start request-scoped skill sync:', error);
  }
  next();
}

// Import: accepts .md / .zip / .skill via multipart
router.post(
  '/import',
  checkSkillCreate,
  fileUploadIpLimiter,
  fileUploadUserLimiter,
  skillUpload,
  restoreTenantContextFromReq,
  snapshotOnCreate(importHandler),
);

router.get('/marketplace', skillMarketplace.list);
router.get('/marketplace/installed', skillMarketplace.installed);
router.get('/marketplace/analytics', skillMarketplace.analytics);
router.get('/marketplace/moderation', requireAdminMfa, skillMarketplace.moderationQueue);
router.post('/marketplace/moderation/:listingId', requireAdminMfa, skillMarketplace.moderate);
router.post('/marketplace/moderation/:listingId/verify', requireAdminMfa, skillMarketplace.verify);
router.get('/marketplace/listings/:listingId', skillMarketplace.get);
router.post('/marketplace/listings/:listingId/install', skillMarketplace.install);
router.patch('/marketplace/listings/:listingId/install', skillMarketplace.setInstallEnabled);
router.get('/marketplace/listings/:listingId/reviews', skillMarketplace.listReviews);
router.post('/marketplace/listings/:listingId/reviews', skillMarketplace.submitReview);
router.get('/marketplace/listings/:listingId/analytics', skillMarketplace.analytics);

router.post(
  '/:id/publish',
  checkSkillCreate,
  canAccessSkillResource({ requiredPermission: PermissionBits.EDIT }),
  withSkillMarketplaceSource,
  skillMarketplace.publish,
);
router.post(
  '/:id/unpublish',
  checkSkillCreate,
  canAccessSkillResource({ requiredPermission: PermissionBits.EDIT }),
  withSkillMarketplaceSource,
  skillMarketplace.unpublish,
);

router.get('/', maybeStartRequestSkillSync, handlers.list);
router.post('/', checkSkillCreate, snapshotOnCreate(handlers.create));

router.get(
  '/:id',
  canAccessSkillResource({ requiredPermission: PermissionBits.VIEW }),
  handlers.get,
);

router.patch(
  '/:id',
  checkSkillCreate,
  canAccessSkillResource({ requiredPermission: PermissionBits.EDIT }),
  snapshotBeforeUpdate,
  handlers.patch,
);

router.get(
  '/:id/versions',
  canAccessSkillResource({ requiredPermission: PermissionBits.VIEW }),
  async (req, res) => {
    try {
      const skill = await getSkillById(req.params.id);
      if (!skill) {
        return res.status(404).json({ error: 'Skill not found' });
      }
      const versions = await skillVersions()
        .find({ skillId: String(skill._id) })
        .sort({ version: -1 })
        .limit(100)
        .project({ version: 1, createdAt: 1, name: 1, displayTitle: 1 })
        .toArray();
      return res.json({
        currentVersion: typeof skill.version === 'number' ? skill.version : 1,
        versions: versions.map((entry) => ({
          version: entry.version,
          createdAt: entry.createdAt,
          name: entry.name ?? null,
          displayTitle: entry.displayTitle ?? null,
        })),
      });
    } catch (error) {
      logger.error('[skills] failed to list versions', error);
      return res.status(500).json({ error: 'Failed to list versions' });
    }
  },
);

router.get(
  '/:id/versions/:version',
  canAccessSkillResource({ requiredPermission: PermissionBits.VIEW }),
  async (req, res) => {
    try {
      const skill = await getSkillById(req.params.id);
      if (!skill) {
        return res.status(404).json({ error: 'Skill not found' });
      }
      const version = Number(req.params.version);
      if (!Number.isInteger(version) || version < 1) {
        return res.status(400).json({ error: 'Invalid version' });
      }
      const snapshot = await skillVersions().findOne({
        skillId: String(skill._id),
        version,
      });
      if (!snapshot) {
        return res.status(404).json({ error: 'Version not found' });
      }
      return res.json(serializeSkillVersionSnapshot(snapshot));
    } catch (error) {
      logger.error('[skills] failed to read version', error);
      return res.status(500).json({ error: 'Failed to read version' });
    }
  },
);

router.post(
  '/:id/versions/:version/restore',
  checkSkillCreate,
  canAccessSkillResource({ requiredPermission: PermissionBits.EDIT }),
  async (req, res) => {
    try {
      const skill = await getSkillById(req.params.id);
      if (!skill) {
        return res.status(404).json({ error: 'Skill not found' });
      }
      const version = Number(req.params.version);
      const snapshot = await skillVersions().findOne({
        skillId: String(skill._id),
        version,
      });
      if (!snapshot) {
        return res.status(404).json({ error: 'Version not found' });
      }
      await snapshotSkillVersion(req.params.id);
      const update = snapshotToUpdate(snapshot);
      const result = await updateSkill({
        id: req.params.id,
        expectedVersion: typeof skill.version === 'number' ? skill.version : 1,
        update,
      });
      if (result.status === 'conflict') {
        return res
          .status(409)
          .json({ error: 'Skill changed since it was loaded; reload and retry' });
      }
      if (result.status === 'not_found') {
        return res.status(404).json({ error: 'Skill not found' });
      }
      return res.json({
        status: 'restored',
        version,
        skill: result.skill,
        warnings: result.warnings,
      });
    } catch (error) {
      logger.error('[skills] failed to restore version', error);
      return res.status(500).json({ error: 'Failed to restore version' });
    }
  },
);

router.post(
  '/:id/test',
  canAccessSkillResource({ requiredPermission: PermissionBits.VIEW }),
  async (req, res) => {
    try {
      const skill = await getSkillById(req.params.id);
      if (!skill) {
        return res.status(404).json({ error: 'Skill not found' });
      }
      const files = await mongoose.connection.db
        .collection('skillfiles')
        .find({ skillId: skill._id })
        .project({ relativePath: 1 })
        .toArray();
      const name = String(skill.name ?? '');
      const description = String(skill.description ?? '');
      const body = String(skill.body ?? '');
      const checks = [
        {
          id: 'name',
          ok:
            name.length > 0 &&
            name.length <= SKILL_NAME_MAX_LENGTH &&
            SKILL_NAME_PATTERN.test(name),
          message: `name must match ${SKILL_NAME_PATTERN} and be at most ${SKILL_NAME_MAX_LENGTH} characters`,
        },
        {
          id: 'description',
          ok: description.trim().length > 0 && description.length <= SKILL_DESCRIPTION_MAX_LENGTH,
          message: `description is required and at most ${SKILL_DESCRIPTION_MAX_LENGTH} characters`,
        },
        {
          id: 'body',
          ok: body.trim().length > 0 && body.length <= SKILL_BODY_MAX_LENGTH,
          message: `body is required and at most ${SKILL_BODY_MAX_LENGTH} characters`,
        },
        {
          id: 'frontmatter',
          ok:
            skill.frontmatter == null ||
            (typeof skill.frontmatter === 'object' && !Array.isArray(skill.frontmatter)),
          message: 'frontmatter must be an object when present',
        },
        {
          id: 'allowedTools',
          ok:
            skill.allowedTools == null ||
            (Array.isArray(skill.allowedTools) &&
              skill.allowedTools.every((tool) => typeof tool === 'string')),
          message: 'allowedTools must be a list of tool names',
        },
        {
          id: 'files',
          ok: files.every(
            (file) =>
              typeof file.relativePath === 'string' &&
              !file.relativePath.startsWith('/') &&
              !file.relativePath.split('/').includes('..'),
          ),
          message: 'every file path must be relative and stay inside the skill',
        },
      ];
      const ok = checks.every((check) => check.ok);
      const { sampleInput } = req.body ?? {};
      if (sampleInput !== undefined) {
        if (typeof sampleInput !== 'string' || sampleInput.trim() === '') {
          return res.status(400).json({ error: 'sampleInput must be a non-empty string' });
        }
        if (sampleInput.length > SKILL_SAMPLE_MAX_LENGTH) {
          return res
            .status(400)
            .json({ error: `sampleInput must be at most ${SKILL_SAMPLE_MAX_LENGTH} characters` });
        }
        try {
          const output = await runSkillSample({ skill, sampleInput, env: process.env });
          return res.json({ ok, checks, fileCount: files.length, output });
        } catch (error) {
          if (error instanceof SkillSampleUnavailableError) {
            return res.status(503).json({ error: error.message });
          }
          throw error;
        }
      }
      return res.json({ ok, checks, fileCount: files.length });
    } catch (error) {
      logger.error('[skills] failed to test skill', error);
      return res.status(500).json({ error: 'Skill test failed' });
    }
  },
);

router.delete(
  '/:id',
  checkSkillCreate,
  canAccessSkillResource({ requiredPermission: PermissionBits.DELETE }),
  handlers.delete,
);

router.get(
  '/:id/files',
  canAccessSkillResource({ requiredPermission: PermissionBits.VIEW }),
  handlers.listFiles,
);

// Per-file upload (live — replaces 501 stub)
router.post(
  '/:id/files',
  canAccessSkillResource({ requiredPermission: PermissionBits.EDIT }),
  fileUploadIpLimiter,
  fileUploadUserLimiter,
  singleFileUpload.single('file'),
  restoreTenantContextFromReq,
  uploadFileHandler,
);

// Wildcard splat (`*relativePath`) captures nested skill paths (e.g.
// `references/guide.md`) whether the client sends an encoded `%2F` or a proxy
// has already decoded it to a literal slash. A single `:relativePath` segment
// 404s in the latter case, which is why nested files failed behind proxies.
router.get(
  '/:id/files/*relativePath',
  canAccessSkillResource({ requiredPermission: PermissionBits.VIEW }),
  handlers.downloadFile,
);

router.delete(
  '/:id/files/*relativePath',
  canAccessSkillResource({ requiredPermission: PermissionBits.EDIT }),
  handlers.deleteFile,
);

// ---------------------------------------------------------------------------
// Skill tree (phase 2) — derived filesystem view over the skill body + files.
// Node ids are skill-relative paths; content routes are registered before the
// bare node wildcard so a trailing `/content` segment routes here (the wildcard
// is greedy and would otherwise swallow it).
// ---------------------------------------------------------------------------
router.get(
  '/:id/tree',
  canAccessSkillResource({ requiredPermission: PermissionBits.VIEW }),
  treeHandlers.getTree,
);

router.post(
  '/:id/tree',
  canAccessSkillResource({ requiredPermission: PermissionBits.EDIT }),
  fileUploadIpLimiter,
  fileUploadUserLimiter,
  singleFileUpload.single('file'),
  restoreTenantContextFromReq,
  treeHandlers.createNode,
);

router.get(
  '/:id/tree/*nodePath/content',
  canAccessSkillResource({ requiredPermission: PermissionBits.VIEW }),
  treeHandlers.getNodeContent,
);

router.put(
  '/:id/tree/*nodePath/content',
  canAccessSkillResource({ requiredPermission: PermissionBits.EDIT }),
  treeHandlers.updateNodeContent,
);

router.patch(
  '/:id/tree/*nodePath',
  canAccessSkillResource({ requiredPermission: PermissionBits.EDIT }),
  treeHandlers.updateNode,
);

router.delete(
  '/:id/tree/*nodePath',
  canAccessSkillResource({ requiredPermission: PermissionBits.EDIT }),
  treeHandlers.deleteNode,
);

// Multer + file-filter error handler — surface as 400, forward everything else

router.use((err, _req, res, next) => {
  if (err && (err.name === 'MulterError' || err.message?.startsWith('Only '))) {
    return res.status(400).json({ error: err.message });
  }
  return next(err);
});

module.exports = router;
