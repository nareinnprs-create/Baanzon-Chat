const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

/**
 * Persists a generated image so it can be listed, re-used in a conversation and
 * embedded in an export.
 *
 * Until now the image route streamed bytes to the response and kept nothing, so
 * there was no record to build a gallery from. This writes the bytes next to the
 * uploads the app already serves (`client/public/images`) and records a File
 * document, which is the same index attachments use - one place to list, one
 * place to delete.
 *
 * Never throws: a persistence failure must not cost the user the image they just
 * generated, which they have already been charged for.
 */
const IMAGES_ROOT = path.join(process.cwd(), 'client', 'public', 'images');

function extensionFor(mime) {
  if (mime === 'image/jpeg') return 'jpg';
  if (mime === 'image/webp') return 'webp';
  return 'png';
}

async function persistGeneratedImage({ db, userId, buffer, mime, prompt, model, conversationId }) {
  try {
    if (!userId || !buffer || buffer.length === 0) {
      return null;
    }

    const fileId = crypto.randomUUID();
    const extension = extensionFor(mime);
    const dir = path.join(IMAGES_ROOT, String(userId));
    await fs.promises.mkdir(dir, { recursive: true });

    const filename = `${fileId}.${extension}`;
    const absolute = path.join(dir, filename);
    await fs.promises.writeFile(absolute, buffer);

    const filepath = `/images/${userId}/${filename}`;
    let record;
    try {
      record = await db.createFile({
        user: userId,
        file_id: fileId,
        bytes: buffer.length,
        filename,
        filepath,
        type: mime || 'image/png',
        source: 'local',
        context: 'image_generation',
        conversationId,
        /** Kept with the record so a reviewer can tell what produced the image
         *  without joining back to a conversation that may be gone. */
        metadata: { prompt: String(prompt ?? '').slice(0, 2000), model: model ?? null },
      });
    } catch (recordError) {
      /** Bytes with no record are unreachable and would never be cleaned up. */
      await fs.promises.rm(absolute, { force: true }).catch(() => {});
      throw recordError;
    }

    return { fileId, filepath, bytes: buffer.length, record };
  } catch (error) {
    return { error: error && error.message };
  }
}

module.exports = { persistGeneratedImage, IMAGES_ROOT };
