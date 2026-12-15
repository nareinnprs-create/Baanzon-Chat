const express = require('express');
const { requireJwtAuth } = require('~/server/middleware');
const { handlers } = require('~/server/services/Devices/handlers');

/**
 * Device registry: the clients a user has signed in from. The behaviour lives in
 * `packages/api/src/devices`; this file only wires the routes, the same shape as
 * `MCPRequestContext.js`.
 */
const router = express.Router();

router.use(requireJwtAuth);
router.get('/', handlers.list);
router.post('/', handlers.create);
router.get('/:id', handlers.get);
router.patch('/:id', handlers.update);
router.delete('/:id', handlers.delete);

module.exports = router;
