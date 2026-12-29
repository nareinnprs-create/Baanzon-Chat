const express = require('express');
const mongoose = require('mongoose');
const {
  createArtifactHandlers,
  createArtifactGalleryHandlers,
  ioredisClient,
  cacheConfig,
} = require('@librechat/api');
const { requireJwtAuth } = require('~/server/middleware');
const db = require('~/models');

const router = express.Router();

const artifactDeps = {
  createArtifact: db.createArtifact,
  getArtifact: db.getArtifact,
  listArtifactsForUser: db.listArtifactsForUser,
  updateArtifact: db.updateArtifact,
  deleteArtifact: db.deleteArtifact,
  createArtifactVersion: db.createArtifactVersion,
  getArtifactVersion: db.getArtifactVersion,
  getLatestArtifactVersion: db.getLatestArtifactVersion,
  listArtifactVersions: db.listArtifactVersions,
  deleteArtifactVersion: db.deleteArtifactVersion,
};

const handlers = createArtifactHandlers(artifactDeps);
const gallery = createArtifactGalleryHandlers({
  ...artifactDeps,
  gallery: () => mongoose.connection.db.collection('artifact_gallery'),
  redis: cacheConfig?.USE_REDIS ? ioredisClient : null,
});

router.use(requireJwtAuth);
router.use(express.json({ limit: '2mb' }));

router.get('/', handlers.listArtifacts);
router.post('/', handlers.createArtifact);
router.get('/gallery', gallery.listGallery);
router.get('/gallery/:entryId', gallery.getGalleryItem);
router.post('/gallery/:entryId/remix', gallery.remix);
router.get('/:id', handlers.getArtifact);
router.patch('/:id', handlers.updateArtifact);
router.delete('/:id', handlers.deleteArtifact);
router.post('/:id/publish', gallery.publish);
router.delete('/:id/publish', gallery.unpublish);
router.get('/:id/versions', handlers.listVersions);
router.post('/:id/versions', handlers.createVersion);
router.get('/:id/versions/:version', handlers.getVersion);
router.post('/:id/versions/:version/restore', handlers.restoreVersion);
router.delete('/:id/versions/:version', handlers.deleteVersion);
router.get('/:id/compare', handlers.compareVersions);
router.get('/:id/export', handlers.exportArtifact);

module.exports = router;
