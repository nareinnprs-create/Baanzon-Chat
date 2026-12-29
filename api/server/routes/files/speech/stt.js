const fs = require('fs').promises;
const express = require('express');
const { speechToText } = require('~/server/services/Files/Audio');
const { assertSafeUpload, UploadScanError } = require('~/server/utils/magicBytes');

const router = express.Router();

async function assertSafeAudioUpload(req, res, next) {
  if (!req.file) {
    return next();
  }
  try {
    await assertSafeUpload(
      {
        path: req.file.path,
        mimetype: req.file.mimetype,
        originalname: req.file.originalname,
        size: req.file.size,
      },
      {
        scannerUrl: process.env.UPLOAD_SCAN_URL,
        timeoutMs: Number(process.env.UPLOAD_SCAN_TIMEOUT_MS) || undefined,
      },
    );
    return next();
  } catch (error) {
    try {
      if (req.file.path) await fs.unlink(req.file.path);
    } catch {
      // Temp file cleanup is best effort.
    }
    if (error instanceof UploadScanError || error?.name === 'UploadScanError') {
      return res.status(error.statusCode || 400).json({ message: error.message, code: error.code });
    }
    return next(error);
  }
}

router.post('/', assertSafeAudioUpload, speechToText);

module.exports = router;
module.exports.assertSafeAudioUpload = assertSafeAudioUpload;
