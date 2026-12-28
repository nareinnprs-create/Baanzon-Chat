/**
 * Upload scanning seam (magic bytes + optional AV scanner). The logic lives in
 * `packages/api/src/protection/uploads.ts`; this module keeps the existing
 * `validateMagicBytes` path-based entry point and re-exports the scanner helpers.
 */
const fs = require('fs').promises;
const {
  validateUploadMagicBytes,
  scanUpload,
  assertSafeUpload,
  UploadScanError,
} = require('@librechat/api');

async function validateMagicBytes(filePath, mimetype, originalname = '') {
  const fd = await fs.open(filePath, 'r');
  try {
    const header = Buffer.alloc(16);
    await fd.read(header, 0, 16, 0);
    return validateUploadMagicBytes(header, mimetype, originalname);
  } finally {
    await fd.close();
  }
}

module.exports = { validateMagicBytes, scanUpload, assertSafeUpload, UploadScanError };
