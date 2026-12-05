const express = require('express');
const { createBrandKitHandlers } = require('@librechat/api');
const { getBrandKit, setBrandKit, resetBrandKit } = require('~/models');
const { requireJwtAuth } = require('~/server/middleware');

const router = express.Router();

const handlers = createBrandKitHandlers({ getBrandKit, setBrandKit, resetBrandKit });

router.get('/', requireJwtAuth, handlers.getBrandKit);
router.put('/', requireJwtAuth, handlers.updateBrandKit);
router.delete('/', requireJwtAuth, handlers.resetBrandKit);

module.exports = router;
