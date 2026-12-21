const express = require('express');
const { createPersonalizationHandlers } = require('@librechat/api');
const requireJwtAuth = require('~/server/middleware/requireJwtAuth');
const configMiddleware = require('~/server/middleware/config/app');
const db = require('~/models');

const router = express.Router();
const handlers = createPersonalizationHandlers({
  getUserPersonalizationProfile: db.getUserPersonalizationProfile,
  updateUserPersonalizationProfile: db.updateUserPersonalizationProfile,
});

router.use(requireJwtAuth);
router.use(configMiddleware);

router.get('/profile', handlers.getProfile);
router.put('/profile', handlers.updateProfile);
router.delete('/profile', handlers.resetProfile);
router.get('/styles', handlers.listStyles);
router.post('/styles', handlers.createStyle);
router.put('/styles/:styleId', handlers.updateStyle);
router.delete('/styles/:styleId', handlers.deleteStyle);
router.post('/preview', handlers.previewPrompt);

module.exports = router;
