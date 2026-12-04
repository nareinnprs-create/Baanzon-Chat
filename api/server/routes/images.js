/**
 * Generated image gallery. Lists the File records the image route writes, so a
 * user can find what they made without scrolling a conversation.
 *
 * Reads only: creation happens through /api/images/generate, and deletion
 * follows the normal file path so there is one place that removes bytes.
 */
const express = require('express');
const requireJwtAuth = require('~/server/middleware/requireJwtAuth');
const db = require('~/models');

const router = express.Router();
const DEFAULT_LIMIT = 24;
const MAX_LIMIT = 100;

router.use(requireJwtAuth);

router.get('/', async (req, res) => {
  try {
    const rawLimit = Number(req.query?.limit ?? DEFAULT_LIMIT);
    const limit = Number.isInteger(rawLimit)
      ? Math.min(Math.max(rawLimit, 1), MAX_LIMIT)
      : DEFAULT_LIMIT;

    const files = await db.getFiles(
      { user: req.user.id, context: 'image_generation' },
      { createdAt: -1 },
      {
        file_id: 1,
        filename: 1,
        filepath: 1,
        bytes: 1,
        type: 1,
        model: 1,
        createdAt: 1,
        conversationId: 1,
      },
    );

    const images = (files ?? []).slice(0, limit).map((file) => ({
      fileId: file.file_id,
      url: file.filepath,
      filename: file.filename,
      bytes: file.bytes,
      type: file.type,
      model: file.model,
      conversationId: file.conversationId,
      createdAt: file.createdAt,
    }));

    return res.status(200).json({ images, limit });
  } catch (_error) {
    return res.status(500).json({ message: 'Could not load your images' });
  }
});

module.exports = router;
