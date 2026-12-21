export interface ParsedImage {
  mime: 'image/png' | 'image/jpeg' | 'image/gif';
  ext: 'png' | 'jpeg' | 'gif';
  buffer: Buffer;
}

export interface ImageDimensions {
  width: number;
  height: number;
}

const DATA_URL_PATTERN = /^data:image\/(png|jpe?g|gif);base64,([A-Za-z0-9+/=\s]+)$/i;

/** Parses a base64 image data URL into its bytes, or null when unsupported. */
export function parseImageDataUrl(url: string | undefined | null): ParsedImage | null {
  if (typeof url !== 'string') {
    return null;
  }
  const match = DATA_URL_PATTERN.exec(url.trim());
  if (!match) {
    return null;
  }
  const rawMime = match[1].toLowerCase();
  let mime: ParsedImage['mime'] = 'image/jpeg';
  let ext: ParsedImage['ext'] = 'jpeg';
  if (rawMime === 'png') {
    mime = 'image/png';
    ext = 'png';
  } else if (rawMime === 'gif') {
    mime = 'image/gif';
    ext = 'gif';
  }
  try {
    const buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
    if (buffer.length === 0) {
      return null;
    }
    return { mime, ext, buffer };
  } catch {
    return null;
  }
}

export function isHttpUrl(value: string | undefined | null): boolean {
  if (typeof value !== 'string') {
    return false;
  }
  return /^https?:\/\/[^\s]+$/i.test(value.trim());
}

export function isAllowedLinkUrl(value: string | undefined | null): boolean {
  if (typeof value !== 'string') {
    return false;
  }
  const trimmed = value.trim();
  return /^https?:\/\/[^\s]+$/i.test(trimmed) || /^mailto:[^\s]+$/i.test(trimmed);
}

function readPngDimensions(buffer: Buffer): ImageDimensions | null {
  if (buffer.length < 24) {
    return null;
  }
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (let i = 0; i < signature.length; i += 1) {
    if (buffer[i] !== signature[i]) {
      return null;
    }
  }
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  return width > 0 && height > 0 ? { width, height } : null;
}

function readGifDimensions(buffer: Buffer): ImageDimensions | null {
  if (buffer.length < 10) {
    return null;
  }
  const header = buffer.subarray(0, 6).toString('ascii');
  if (header !== 'GIF87a' && header !== 'GIF89a') {
    return null;
  }
  const width = buffer.readUInt16LE(6);
  const height = buffer.readUInt16LE(8);
  return width > 0 && height > 0 ? { width, height } : null;
}

function readJpegDimensions(buffer: Buffer): ImageDimensions | null {
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) {
    return null;
  }
  let offset = 2;
  while (offset + 9 < buffer.length) {
    if (buffer[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    let marker = buffer[offset + 1];
    while (marker === 0xff && offset + 2 < buffer.length) {
      offset += 1;
      marker = buffer[offset + 1];
    }
    if (marker === 0xd8 || marker === 0xd9) {
      offset += 2;
      continue;
    }
    const length = buffer.readUInt16BE(offset + 2);
    if (length < 2) {
      return null;
    }
    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);
    if (isSof && offset + 9 <= buffer.length) {
      const height = buffer.readUInt16BE(offset + 5);
      const width = buffer.readUInt16BE(offset + 7);
      return width > 0 && height > 0 ? { width, height } : null;
    }
    offset += 2 + length;
  }
  return null;
}

export function getImageDimensions(buffer: Buffer, mime: string): ImageDimensions | null {
  if (mime === 'image/png') {
    return readPngDimensions(buffer);
  }
  if (mime === 'image/gif') {
    return readGifDimensions(buffer);
  }
  if (mime === 'image/jpeg') {
    return readJpegDimensions(buffer);
  }
  return null;
}

/** Scales width/height to fit inside maxWidth/maxHeight preserving aspect ratio. */
export function fitDimensions(
  width: number,
  height: number,
  maxWidth: number,
  maxHeight: number,
): ImageDimensions {
  if (width <= 0 || height <= 0) {
    return { width: maxWidth, height: Math.round((maxWidth * 2) / 3) };
  }
  const scale = Math.min(maxWidth / width, maxHeight / height, 1);
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}
