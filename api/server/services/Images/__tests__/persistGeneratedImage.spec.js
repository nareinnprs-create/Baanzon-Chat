const fs = require('fs');
const path = require('path');
const {
  persistGeneratedImage,
  IMAGES_ROOT,
} = require('~/server/services/Images/persistGeneratedImage');

const USER_ID = '6b116c57a3e50f2b010cad8d';
const written = [];

function fakeDb() {
  return { createFile: jest.fn(async (data) => ({ ...data, _id: 'f1' })) };
}

afterEach(async () => {
  for (const file of written.splice(0)) {
    await fs.promises.rm(file, { force: true });
  }
});

describe('persistGeneratedImage', () => {
  it('writes the bytes and records a File document', async () => {
    const db = fakeDb();
    const buffer = Buffer.from('not-really-a-png');

    const result = await persistGeneratedImage({
      db,
      userId: USER_ID,
      buffer,
      mime: 'image/png',
      prompt: 'a graphite ribbon',
      model: 'flux-1-schnell',
    });

    expect(result.error).toBeUndefined();
    expect(result.bytes).toBe(buffer.length);
    expect(result.filepath).toMatch(new RegExp(`^/images/${USER_ID}/.+\\.png$`));

    const absolute = path.join(IMAGES_ROOT, USER_ID, path.basename(result.filepath));
    written.push(absolute);
    const onDisk = await fs.promises.readFile(absolute);
    expect(onDisk.equals(buffer)).toBe(true);

    expect(db.createFile).toHaveBeenCalledTimes(1);
    expect(db.createFile.mock.calls[0][0]).toMatchObject({
      user: USER_ID,
      file_id: result.fileId,
      bytes: buffer.length,
      type: 'image/png',
      filepath: result.filepath,
    });
  });

  it('picks the extension from the mime type', async () => {
    const db = fakeDb();
    const result = await persistGeneratedImage({
      db,
      userId: USER_ID,
      buffer: Buffer.from('x'),
      mime: 'image/webp',
    });
    written.push(path.join(IMAGES_ROOT, USER_ID, path.basename(result.filepath)));
    expect(result.filepath.endsWith('.webp')).toBe(true);
  });

  it('returns an error object instead of throwing when the write fails', async () => {
    const db = { createFile: jest.fn() };
    const result = await persistGeneratedImage({ db, userId: '', buffer: Buffer.from('x') });
    expect(result).toBeNull();
    expect(db.createFile).not.toHaveBeenCalled();
  });

  it('removes the bytes when the record cannot be written', async () => {
    const db = {
      createFile: jest.fn(async () => {
        throw new Error('db down');
      }),
    };
    const before = await fs.promises.readdir(path.join(IMAGES_ROOT, USER_ID)).catch(() => []);
    const result = await persistGeneratedImage({
      db,
      userId: USER_ID,
      buffer: Buffer.from('x'),
      mime: 'image/png',
    });
    const after = await fs.promises.readdir(path.join(IMAGES_ROOT, USER_ID)).catch(() => []);
    expect(result.error).toBe('db down');
    /** A file with no record is unreachable and would never be cleaned up. */
    expect(after.length).toBe(before.length);
  });
});
