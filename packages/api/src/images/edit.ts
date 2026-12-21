/* eslint-disable no-nested-ternary -- concise fallback expressions in this module */
import fs from 'node:fs';
import sharp from 'sharp';
import path from 'node:path';
import { logger } from '@librechat/data-schemas';

/**
 * Image editing / inpainting / object removal.
 *
 * Validation, mask rasterisation, outpaint canvas expansion and provider
 * adapters live here; the Express route only wires auth, limits, persistence
 * and the HTTP response. Providers are injected so tests never touch the
 * network and a second provider is a new adapter, not a branch in the route.
 */

export const IMAGE_EDIT_OPERATIONS = [
  'inpaint',
  'remove_object',
  'outpaint',
  'replace_background',
  'upscale',
  'variation',
] as const;
export type ImageEditOperation = (typeof IMAGE_EDIT_OPERATIONS)[number];

export const IMAGE_EDIT_QUALITIES = ['auto', 'low', 'medium', 'high'] as const;
export type ImageEditQuality = (typeof IMAGE_EDIT_QUALITIES)[number];

export const IMAGE_EDIT_SIZES = ['auto', '1:1', '3:2', '2:3', '16:9', '9:16'] as const;
export type ImageEditSize = (typeof IMAGE_EDIT_SIZES)[number];

export const IMAGE_EDIT_LIMITS = {
  maxSourceBytes: 10 * 1024 * 1024,
  maxMaskBytes: 5 * 1024 * 1024,
  minEdge: 64,
  maxEdge: 4096,
  maxPixels: 16_000_000,
  maxPromptLength: 2000,
  maxCount: 4,
  maxStrokes: 400,
  maxPointsPerStroke: 1000,
  maxTotalPoints: 20_000,
} as const;

const MASK_REQUIRED_OPERATIONS: ReadonlySet<ImageEditOperation> = new Set(['inpaint']);
const PROMPT_REQUIRED_OPERATIONS: ReadonlySet<ImageEditOperation> = new Set([
  'inpaint',
  'remove_object',
  'replace_background',
]);

const DEFAULT_PROMPTS: Record<ImageEditOperation, string> = {
  inpaint: '',
  remove_object: '',
  outpaint: 'Extend the scene naturally into the expanded area',
  replace_background: '',
  upscale: 'Upscale and enhance this image with crisp detail',
  variation: 'Create a fresh variation of this image with the same subject and style',
};

export class ImageEditError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ImageEditError';
    this.status = status;
    this.code = code;
  }
}

export type ImageFormat = 'png' | 'jpeg' | 'webp';

export interface ImageInfo {
  format: ImageFormat;
  mime: string;
  width: number;
  height: number;
}

export interface MaskPoint {
  x: number;
  y: number;
}

export interface MaskStroke {
  tool: 'brush' | 'eraser' | 'rect';
  /** Brush diameter as a fraction of min(width, height); ignored for rect. */
  size?: number;
  points: MaskPoint[];
}

export interface NormalizedMaskStrokes {
  strokes: MaskStroke[];
}

export interface PreparedImageEdit {
  operation: ImageEditOperation;
  prompt: string;
  effectivePrompt: string;
  size: ImageEditSize;
  quality: ImageEditQuality;
  count: number;
  seed?: number;
  source: { buffer: Buffer; mime: string; width: number; height: number };
  mask?: { buffer: Buffer; mime: 'image/png'; width: number; height: number };
  sourceFileId?: string;
  conversationId?: string;
}

export interface GeneratedImageSource {
  buffer: Buffer;
  mime?: string;
}

export type LoadGeneratedImage = (fileId: string) => Promise<GeneratedImageSource | null>;

export interface PrepareImageEditDeps {
  loadGeneratedImage?: LoadGeneratedImage;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toFiniteNumber(value: unknown): number | null {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Reads PNG / JPEG / WebP dimensions from headers without decoding pixels. */
export function readImageInfo(buffer: Buffer): ImageInfo | null {
  if (buffer.length < 12) {
    return null;
  }
  if (
    buffer.length >= 24 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    const width = buffer.readUInt32BE(16);
    const height = buffer.readUInt32BE(20);
    if (width > 0 && height > 0) {
      return { format: 'png', mime: 'image/png', width, height };
    }
    return null;
  }
  if (buffer[0] === 0xff && buffer[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < buffer.length) {
      if (buffer[offset] !== 0xff) {
        offset += 1;
        continue;
      }
      const marker = buffer[offset + 1];
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        offset += 2;
        continue;
      }
      if (marker === 0xd9 || marker === 0xda) {
        break;
      }
      const segmentLength = buffer.readUInt16BE(offset + 2);
      if (segmentLength < 2) {
        break;
      }
      const isSof =
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf);
      if (isSof && offset + 8 < buffer.length) {
        const height = buffer.readUInt16BE(offset + 5);
        const width = buffer.readUInt16BE(offset + 7);
        if (width > 0 && height > 0) {
          return { format: 'jpeg', mime: 'image/jpeg', width, height };
        }
        return null;
      }
      offset += 2 + segmentLength;
    }
    return null;
  }
  if (
    buffer.length >= 30 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    const chunk = buffer.toString('ascii', 12, 16);
    if (chunk === 'VP8X') {
      const width = 1 + (buffer[24] | (buffer[25] << 8) | (buffer[26] << 16));
      const height = 1 + (buffer[27] | (buffer[28] << 8) | (buffer[29] << 16));
      if (width > 0 && height > 0) {
        return { format: 'webp', mime: 'image/webp', width, height };
      }
    } else if (chunk === 'VP8 ' && buffer.length >= 30) {
      const width = buffer.readUInt16LE(26) & 0x3fff;
      const height = buffer.readUInt16LE(28) & 0x3fff;
      if (width > 0 && height > 0) {
        return { format: 'webp', mime: 'image/webp', width, height };
      }
    } else if (chunk === 'VP8L' && buffer.length >= 25) {
      const bits = buffer.readUInt32LE(21);
      const width = (bits & 0x3fff) + 1;
      const height = ((bits >> 14) & 0x3fff) + 1;
      if (width > 0 && height > 0) {
        return { format: 'webp', mime: 'image/webp', width, height };
      }
    }
  }
  return null;
}

function assertDimensions(info: ImageInfo, label: string): void {
  const { minEdge, maxEdge, maxPixels } = IMAGE_EDIT_LIMITS;
  if (info.width < minEdge || info.height < minEdge) {
    throw new ImageEditError(
      400,
      'invalid_image_dimensions',
      `${label} is too small (minimum ${minEdge}x${minEdge}).`,
    );
  }
  if (info.width > maxEdge || info.height > maxEdge) {
    throw new ImageEditError(
      400,
      'invalid_image_dimensions',
      `${label} is too large (maximum ${maxEdge}x${maxEdge}).`,
    );
  }
  if (info.width * info.height > maxPixels) {
    throw new ImageEditError(400, 'invalid_image_dimensions', `${label} has too many pixels.`);
  }
}

const DATA_URL_RE = /^data:(image\/(?:png|jpe?g|webp));base64,([\s\S]+)$/i;
const BASE64_RE = /^[A-Za-z0-9+/=\s]+$/;

export function decodeImagePayload(value: string, label: string, maxBytes: number): Buffer {
  const trimmed = value.trim();
  let base64 = trimmed;
  let declaredMime: string | undefined;
  const dataUrl = DATA_URL_RE.exec(trimmed);
  if (dataUrl) {
    declaredMime = dataUrl[1].toLowerCase().replace('image/jpg', 'image/jpeg');
    base64 = dataUrl[2];
  } else if (trimmed.startsWith('data:')) {
    throw new ImageEditError(400, 'unsupported_image', `${label} must be a PNG, JPEG or WebP.`);
  }
  base64 = base64.replace(/\s+/g, '');
  if (base64.length === 0 || !BASE64_RE.test(base64)) {
    throw new ImageEditError(400, 'invalid_image', `${label} is not valid base64 image data.`);
  }
  // Base64 expands by 4/3; reject oversized payloads before allocating the buffer.
  if (Math.floor((base64.length * 3) / 4) > maxBytes + 3) {
    throw new ImageEditError(413, 'image_too_large', `${label} exceeds the size limit.`);
  }
  const buffer = Buffer.from(base64, 'base64');
  if (buffer.length === 0) {
    throw new ImageEditError(400, 'invalid_image', `${label} is empty.`);
  }
  if (buffer.length > maxBytes) {
    throw new ImageEditError(413, 'image_too_large', `${label} exceeds the size limit.`);
  }
  const info = readImageInfo(buffer);
  if (!info) {
    throw new ImageEditError(400, 'unsupported_image', `${label} must be a PNG, JPEG or WebP.`);
  }
  if (declaredMime && declaredMime !== info.mime) {
    throw new ImageEditError(
      400,
      'unsupported_image',
      `${label} does not match its declared type.`,
    );
  }
  return buffer;
}

function validateStroke(stroke: unknown): MaskStroke {
  if (!isRecord(stroke)) {
    throw new ImageEditError(400, 'invalid_mask', 'Each mask stroke must be an object.');
  }
  const tool = stroke.tool;
  if (tool !== 'brush' && tool !== 'eraser' && tool !== 'rect') {
    throw new ImageEditError(400, 'invalid_mask', 'Unknown mask stroke tool.');
  }
  const rawPoints = stroke.points;
  if (!Array.isArray(rawPoints) || rawPoints.length === 0) {
    throw new ImageEditError(400, 'invalid_mask', 'A mask stroke needs at least one point.');
  }
  if (rawPoints.length > IMAGE_EDIT_LIMITS.maxPointsPerStroke) {
    throw new ImageEditError(400, 'invalid_mask', 'A mask stroke has too many points.');
  }
  if (tool === 'rect' && rawPoints.length < 2) {
    throw new ImageEditError(400, 'invalid_mask', 'A rectangle mask needs two corners.');
  }
  const points: MaskPoint[] = [];
  for (const rawPoint of rawPoints) {
    if (!isRecord(rawPoint)) {
      throw new ImageEditError(400, 'invalid_mask', 'Invalid mask point.');
    }
    const x = toFiniteNumber(rawPoint.x);
    const y = toFiniteNumber(rawPoint.y);
    if (x === null || y === null) {
      throw new ImageEditError(400, 'invalid_mask', 'Mask coordinates must be finite numbers.');
    }
    points.push({ x: Math.min(1, Math.max(0, x)), y: Math.min(1, Math.max(0, y)) });
  }
  const size =
    tool === 'rect'
      ? undefined
      : Math.min(0.5, Math.max(0.002, toFiniteNumber(stroke.size) ?? 0.04));
  return { tool, ...(size !== undefined ? { size } : {}), points };
}

export function normalizeMaskStrokes(value: unknown): NormalizedMaskStrokes {
  const rawStrokes = Array.isArray(value)
    ? value
    : isRecord(value) && Array.isArray(value.strokes)
      ? value.strokes
      : null;
  if (!rawStrokes) {
    throw new ImageEditError(400, 'invalid_mask', 'Mask metadata must include a strokes array.');
  }
  if (rawStrokes.length === 0) {
    throw new ImageEditError(400, 'empty_mask', 'Paint over the area you want to edit first.');
  }
  if (rawStrokes.length > IMAGE_EDIT_LIMITS.maxStrokes) {
    throw new ImageEditError(400, 'invalid_mask', 'Too many mask strokes.');
  }
  const strokes = rawStrokes.map(validateStroke);
  const totalPoints = strokes.reduce((sum, stroke) => sum + stroke.points.length, 0);
  if (totalPoints > IMAGE_EDIT_LIMITS.maxTotalPoints) {
    throw new ImageEditError(400, 'invalid_mask', 'Too many mask points.');
  }
  return { strokes };
}

function paintCircle(
  gray: Uint8Array,
  width: number,
  height: number,
  cx: number,
  cy: number,
  radius: number,
  value: 0 | 255,
): void {
  const x0 = Math.max(0, Math.floor(cx - radius));
  const x1 = Math.min(width - 1, Math.ceil(cx + radius));
  const y0 = Math.max(0, Math.floor(cy - radius));
  const y1 = Math.min(height - 1, Math.ceil(cy + radius));
  const r2 = radius * radius;
  for (let y = y0; y <= y1; y += 1) {
    const dy = y + 0.5 - cy;
    for (let x = x0; x <= x1; x += 1) {
      const dx = x + 0.5 - cx;
      if (dx * dx + dy * dy <= r2) {
        gray[y * width + x] = value;
      }
    }
  }
}

/** Rasterises normalized brush metadata into a canonical grayscale mask PNG
 *  (white = edit, black = keep). */
export async function rasterizeMaskStrokes(
  mask: NormalizedMaskStrokes,
  width: number,
  height: number,
): Promise<Buffer> {
  const gray = new Uint8Array(width * height);
  const minEdge = Math.min(width, height);
  for (const stroke of mask.strokes) {
    if (stroke.tool === 'rect') {
      const start = stroke.points[0];
      const end = stroke.points[stroke.points.length - 1];
      const x0 = Math.max(0, Math.floor(Math.min(start.x, end.x) * width));
      const x1 = Math.min(width - 1, Math.ceil(Math.max(start.x, end.x) * width) - 1);
      const y0 = Math.max(0, Math.floor(Math.min(start.y, end.y) * height));
      const y1 = Math.min(height - 1, Math.ceil(Math.max(start.y, end.y) * height) - 1);
      for (let y = y0; y <= y1; y += 1) {
        gray.fill(255, y * width + Math.max(0, x0), y * width + Math.max(0, x1) + 1);
      }
      continue;
    }
    const value: 0 | 255 = stroke.tool === 'eraser' ? 0 : 255;
    const radius = Math.max(1, ((stroke.size ?? 0.04) * minEdge) / 2);
    const step = Math.max(1, radius / 2);
    for (let i = 0; i < stroke.points.length; i += 1) {
      const point = stroke.points[i];
      const cx = point.x * width;
      const cy = point.y * height;
      if (i === 0) {
        paintCircle(gray, width, height, cx, cy, radius, value);
        continue;
      }
      const prev = stroke.points[i - 1];
      const px = prev.x * width;
      const py = prev.y * height;
      const distance = Math.hypot(cx - px, cy - py);
      const steps = Math.max(1, Math.ceil(distance / step));
      for (let s = 1; s <= steps; s += 1) {
        const t = s / steps;
        paintCircle(gray, width, height, px + (cx - px) * t, py + (cy - py) * t, radius, value);
      }
    }
  }
  if (!gray.some((pixel) => pixel === 255)) {
    throw new ImageEditError(400, 'empty_mask', 'Paint over the area you want to edit first.');
  }
  return sharp(Buffer.from(gray), { raw: { width, height, channels: 1 } })
    .png()
    .toBuffer();
}

/** Normalises a PNG mask to the canonical grayscale convention (white = edit).
 *  Transparent pixels count as edit when the mask has any transparency;
 *  otherwise white luminance counts as edit. */
export async function normalizePngMask(
  buffer: Buffer,
  width: number,
  height: number,
): Promise<Buffer> {
  if (buffer.length > IMAGE_EDIT_LIMITS.maxMaskBytes) {
    throw new ImageEditError(413, 'mask_too_large', 'Mask exceeds the size limit.');
  }
  const info = readImageInfo(buffer);
  if (!info || info.format !== 'png') {
    throw new ImageEditError(400, 'invalid_mask', 'Mask must be a PNG image.');
  }
  if (info.width !== width || info.height !== height) {
    throw new ImageEditError(
      400,
      'mask_dimension_mismatch',
      'Mask dimensions must match the source image.',
    );
  }
  const { data } = await sharp(buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const pixels = width * height;
  let hasTransparency = false;
  for (let i = 0; i < pixels; i += 1) {
    if (data[i * 4 + 3] < 255) {
      hasTransparency = true;
      break;
    }
  }
  const gray = new Uint8Array(pixels);
  let anyEdit = false;
  for (let i = 0; i < pixels; i += 1) {
    const r = data[i * 4];
    const g = data[i * 4 + 1];
    const b = data[i * 4 + 2];
    const a = data[i * 4 + 3];
    const luma = 0.299 * r + 0.587 * g + 0.114 * b;
    const edit = hasTransparency ? a >= 128 : luma >= 128;
    if (edit) {
      gray[i] = 255;
      anyEdit = true;
    }
  }
  if (!anyEdit) {
    throw new ImageEditError(400, 'empty_mask', 'Paint over the area you want to edit first.');
  }
  return sharp(Buffer.from(gray), { raw: { width, height, channels: 1 } })
    .png()
    .toBuffer();
}

function roundTo8(value: number): number {
  return Math.max(8, Math.round(value / 8) * 8);
}

/** Expands the canvas for outpaint and returns the new image plus a mask that
 *  marks the newly created border as the edit region. */
export async function expandForOutpaint(
  source: PreparedImageEdit['source'],
  size: ImageEditSize,
): Promise<{
  buffer: Buffer;
  info: ImageInfo;
  mask: { buffer: Buffer; mime: 'image/png'; width: number; height: number };
}> {
  const { maxEdge } = IMAGE_EDIT_LIMITS;
  const ratios: Record<Exclude<ImageEditSize, 'auto'>, number> = {
    '1:1': 1,
    '3:2': 1.5,
    '2:3': 2 / 3,
    '16:9': 16 / 9,
    '9:16': 9 / 16,
  };
  let targetWidth: number;
  let targetHeight: number;
  if (size === 'auto') {
    targetWidth = roundTo8(source.width * 1.25);
    targetHeight = roundTo8(source.height * 1.25);
  } else {
    const ratio = ratios[size];
    const sourceRatio = source.width / source.height;
    if (Math.abs(sourceRatio - ratio) < 0.02) {
      targetWidth = roundTo8(source.width * 1.25);
      targetHeight = roundTo8(source.height * 1.25);
    } else if (ratio > sourceRatio) {
      targetHeight = source.height;
      targetWidth = roundTo8(source.height * ratio);
    } else {
      targetWidth = source.width;
      targetHeight = roundTo8(source.width / ratio);
    }
  }
  targetWidth = Math.min(targetWidth, maxEdge);
  targetHeight = Math.min(targetHeight, maxEdge);
  if (targetWidth < source.width || targetHeight < source.height) {
    throw new ImageEditError(
      400,
      'cannot_expand',
      'The image is too large to expand to the requested size.',
    );
  }
  if (targetWidth === source.width && targetHeight === source.height) {
    targetWidth = Math.min(maxEdge, roundTo8(source.width * 1.25));
    targetHeight = Math.min(maxEdge, roundTo8(source.height * 1.25));
  }
  if (targetWidth <= source.width && targetHeight <= source.height) {
    throw new ImageEditError(
      400,
      'cannot_expand',
      'The image is too large to expand to the requested size.',
    );
  }
  const left = Math.floor((targetWidth - source.width) / 2);
  const top = Math.floor((targetHeight - source.height) / 2);
  const right = targetWidth - source.width - left;
  const bottom = targetHeight - source.height - top;
  const buffer = await sharp(source.buffer)
    .ensureAlpha()
    .extend({
      left,
      top,
      right,
      bottom,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .png()
    .toBuffer();
  const gray = new Uint8Array(targetWidth * targetHeight).fill(255);
  for (let y = top; y < top + source.height; y += 1) {
    gray.fill(0, y * targetWidth + left, y * targetWidth + left + source.width);
  }
  const maskBuffer = await sharp(Buffer.from(gray), {
    raw: { width: targetWidth, height: targetHeight, channels: 1 },
  })
    .png()
    .toBuffer();
  return {
    buffer,
    info: { format: 'png', mime: 'image/png', width: targetWidth, height: targetHeight },
    mask: { buffer: maskBuffer, mime: 'image/png', width: targetWidth, height: targetHeight },
  };
}

const OPERATION_GUIDANCE: Record<ImageEditOperation, string> = {
  inpaint:
    'Apply this edit only inside the masked region and keep the rest of the image unchanged.',
  remove_object:
    'Remove the described object and fill the area naturally so it matches the surrounding image.',
  replace_background:
    'Replace the background while keeping the main subject unchanged and preserving natural edges and lighting.',
  outpaint:
    'Extend the scene naturally to fill the expanded canvas, matching style, lighting and perspective.',
  upscale: 'Upscale and enhance the image, preserving composition and identity with crisp detail.',
  variation:
    'Create a variation of the image that keeps the same subject and overall style while varying details.',
};

export function buildEditPrompt(
  operation: ImageEditOperation,
  prompt: string,
  options: { hasMask: boolean } = { hasMask: false },
): string {
  const base = prompt.trim().replace(/[.\s]+$/, '');
  const guidance =
    operation === 'remove_object' && options.hasMask
      ? 'Remove the described object from the masked region and fill the area naturally so it matches the surrounding image.'
      : OPERATION_GUIDANCE[operation];
  return base ? `${base}. ${guidance}` : guidance;
}

export async function prepareImageEditRequest(
  body: unknown,
  deps: PrepareImageEditDeps = {},
): Promise<PreparedImageEdit> {
  if (!isRecord(body)) {
    throw new ImageEditError(400, 'invalid_request', 'Request body must be an object.');
  }
  const rawOperation = body.operation;
  if (
    typeof rawOperation !== 'string' ||
    !(IMAGE_EDIT_OPERATIONS as readonly string[]).includes(rawOperation)
  ) {
    throw new ImageEditError(400, 'unsupported_operation', 'Unsupported edit operation.');
  }
  const operation = rawOperation as ImageEditOperation;

  const rawPrompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
  const prompt = rawPrompt.slice(0, IMAGE_EDIT_LIMITS.maxPromptLength);
  if (PROMPT_REQUIRED_OPERATIONS.has(operation) && prompt === '') {
    throw new ImageEditError(400, 'prompt_required', 'A prompt is required for this operation.');
  }

  const rawSize = body.size ?? 'auto';
  if (typeof rawSize !== 'string' || !(IMAGE_EDIT_SIZES as readonly string[]).includes(rawSize)) {
    throw new ImageEditError(400, 'invalid_size', 'Unsupported output size.');
  }
  const size = rawSize as ImageEditSize;

  const rawQuality = body.quality ?? 'auto';
  if (
    typeof rawQuality !== 'string' ||
    !(IMAGE_EDIT_QUALITIES as readonly string[]).includes(rawQuality)
  ) {
    throw new ImageEditError(400, 'invalid_quality', 'Unsupported output quality.');
  }
  const quality = rawQuality as ImageEditQuality;

  const rawCount = body.count ?? 1;
  const countNumber = toFiniteNumber(rawCount);
  if (
    countNumber === null ||
    !Number.isInteger(countNumber) ||
    countNumber < 1 ||
    countNumber > IMAGE_EDIT_LIMITS.maxCount
  ) {
    throw new ImageEditError(
      400,
      'invalid_count',
      `count must be an integer between 1 and ${IMAGE_EDIT_LIMITS.maxCount}.`,
    );
  }
  const count = countNumber;

  let seed: number | undefined;
  if (body.seed !== undefined && body.seed !== null && body.seed !== '') {
    const seedNumber = toFiniteNumber(body.seed);
    if (seedNumber === null || seedNumber < 0) {
      throw new ImageEditError(400, 'invalid_seed', 'seed must be a non-negative number.');
    }
    seed = Math.floor(seedNumber) % 2_147_483_647;
  }

  let sourceBuffer: Buffer;
  let sourceFileId: string | undefined;
  const rawImageId = typeof body.imageId === 'string' ? body.imageId.trim() : '';
  const rawFileId = typeof body.fileId === 'string' ? body.fileId.trim() : '';
  const requestedFileId = rawImageId || rawFileId;
  if (typeof body.image === 'string' && body.image.trim() !== '') {
    sourceBuffer = decodeImagePayload(body.image, 'Source image', IMAGE_EDIT_LIMITS.maxSourceBytes);
  } else if (requestedFileId !== '') {
    if (!deps.loadGeneratedImage) {
      throw new ImageEditError(
        400,
        'image_required',
        'Provide the source image directly or enable generated-image lookup.',
      );
    }
    const loaded = await deps.loadGeneratedImage(requestedFileId);
    if (!loaded || loaded.buffer.length === 0) {
      throw new ImageEditError(404, 'image_not_found', 'Source image was not found.');
    }
    if (loaded.buffer.length > IMAGE_EDIT_LIMITS.maxSourceBytes) {
      throw new ImageEditError(413, 'image_too_large', 'Source image exceeds the size limit.');
    }
    sourceBuffer = loaded.buffer;
    sourceFileId = requestedFileId;
  } else {
    throw new ImageEditError(400, 'image_required', 'A source image is required.');
  }
  const sourceInfo = readImageInfo(sourceBuffer);
  if (!sourceInfo) {
    throw new ImageEditError(400, 'unsupported_image', 'Source image must be a PNG, JPEG or WebP.');
  }
  assertDimensions(sourceInfo, 'Source image');

  let source: PreparedImageEdit['source'] = {
    buffer: sourceBuffer,
    mime: sourceInfo.mime,
    width: sourceInfo.width,
    height: sourceInfo.height,
  };
  let mask: PreparedImageEdit['mask'];

  const maskApplies = operation === 'inpaint' || operation === 'remove_object';
  const hasRawMask =
    body.mask !== undefined && body.mask !== null && body.mask !== ''
      ? true
      : body.maskStrokes !== undefined && body.maskStrokes !== null;

  if (operation === 'outpaint') {
    const expanded = await expandForOutpaint(source, size);
    source = {
      buffer: expanded.buffer,
      mime: expanded.info.mime,
      width: expanded.info.width,
      height: expanded.info.height,
    };
    mask = expanded.mask;
  } else if (maskApplies) {
    if (!hasRawMask) {
      if (MASK_REQUIRED_OPERATIONS.has(operation)) {
        throw new ImageEditError(400, 'mask_required', 'A mask is required for inpainting.');
      }
    } else {
      let maskBuffer: Buffer;
      if (typeof body.mask === 'string') {
        const decoded = decodeImagePayload(body.mask, 'Mask', IMAGE_EDIT_LIMITS.maxMaskBytes);
        maskBuffer = await normalizePngMask(decoded, source.width, source.height);
      } else {
        const rawStrokes =
          body.maskStrokes !== undefined && body.maskStrokes !== null
            ? body.maskStrokes
            : isRecord(body.mask)
              ? body.mask
              : null;
        const strokes = normalizeMaskStrokes(rawStrokes);
        maskBuffer = await rasterizeMaskStrokes(strokes, source.width, source.height);
      }
      mask = {
        buffer: maskBuffer,
        mime: 'image/png',
        width: source.width,
        height: source.height,
      };
    }
  }

  const effectivePrompt = buildEditPrompt(operation, prompt || DEFAULT_PROMPTS[operation], {
    hasMask: mask != null,
  });
  const conversationId =
    typeof body.conversationId === 'string' && body.conversationId.trim() !== ''
      ? body.conversationId.trim().slice(0, 128)
      : undefined;

  return {
    operation,
    prompt,
    effectivePrompt,
    size,
    quality,
    count,
    seed,
    source,
    ...(mask ? { mask } : {}),
    ...(sourceFileId ? { sourceFileId } : {}),
    ...(conversationId ? { conversationId } : {}),
  };
}

/* -------------------------------------------------------------------------- */
/* Provider adapters                                                          */
/* -------------------------------------------------------------------------- */

export interface ImageEditProviderImage {
  buffer: Buffer;
  mime: string;
  revisedPrompt?: string;
  seed?: number;
}

export interface ImageEditProviderInput {
  request: PreparedImageEdit;
  count: number;
  signal?: AbortSignal;
}

export interface ImageEditProviderOutput {
  images: ImageEditProviderImage[];
  model: string;
  revisedPrompt?: string;
}

export interface ImageEditProvider {
  readonly id: 'openai' | 'gemini';
  edit(input: ImageEditProviderInput): Promise<ImageEditProviderOutput>;
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface OpenAIEditProviderConfig {
  apiKey: string;
  model?: string;
  baseUrl?: string;
  /** Azure OpenAI deployments authenticate with api-key + api-version. */
  azureApiVersion?: string;
  fetchImpl?: FetchLike;
}

function openAiSize(size: ImageEditSize): string {
  switch (size) {
    case '3:2':
    case '16:9':
      return '1536x1024';
    case '2:3':
    case '9:16':
      return '1024x1536';
    case '1:1':
      return '1024x1024';
    default:
      return 'auto';
  }
}

/** OpenAI expects transparent pixels where the image should be edited. */
async function toOpenAIMask(mask: Buffer, width: number, height: number): Promise<Buffer> {
  const { data } = await sharp(mask).greyscale().raw().toBuffer({ resolveWithObject: true });
  const rgba = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    const edit = data[i] >= 128;
    rgba[i * 4] = 0;
    rgba[i * 4 + 1] = 0;
    rgba[i * 4 + 2] = 0;
    rgba[i * 4 + 3] = edit ? 0 : 255;
  }
  return sharp(rgba, { raw: { width, height, channels: 4 } })
    .png()
    .toBuffer();
}

export function createOpenAIEditProvider(config: OpenAIEditProviderConfig): ImageEditProvider {
  const model = config.model || 'gpt-image-1';
  const baseUrl = (config.baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const fetchImpl = config.fetchImpl ?? fetch;

  return {
    id: 'openai',
    async edit({ request, count, signal }) {
      const form = new FormData();
      form.append('model', model);
      form.append('prompt', request.effectivePrompt);
      form.append('n', String(count));
      form.append('size', openAiSize(request.size));
      form.append('quality', request.quality);
      const sourceBytes = new Uint8Array(request.source.buffer);
      const extension =
        request.source.mime === 'image/jpeg' ? 'jpg' : request.source.mime.split('/')[1];
      form.append(
        'image[]',
        new Blob([sourceBytes], { type: request.source.mime }),
        `source.${extension}`,
      );
      if (request.mask) {
        const openAiMask = await toOpenAIMask(
          request.mask.buffer,
          request.mask.width,
          request.mask.height,
        );
        form.append(
          'mask',
          new Blob([new Uint8Array(openAiMask)], { type: 'image/png' }),
          'mask.png',
        );
      }
      const url = config.azureApiVersion
        ? `${baseUrl}/images/edits?api-version=${encodeURIComponent(config.azureApiVersion)}`
        : `${baseUrl}/images/edits`;
      const headers: Record<string, string> = config.azureApiVersion
        ? { 'api-key': config.apiKey }
        : { Authorization: `Bearer ${config.apiKey}` };
      const response = await fetchImpl(url, {
        method: 'POST',
        headers,
        body: form,
        signal,
      });
      if (!response.ok) {
        let detail = '';
        try {
          detail = (await response.text()).slice(0, 200);
        } catch {
          detail = '';
        }
        logger.warn(`[images/edit] openai failed (${response.status})`);
        throw new ImageEditError(
          502,
          'provider_failed',
          `Image editing provider failed (${response.status})${detail ? `: ${detail}` : ''}`,
        );
      }
      const payload = (await response.json()) as {
        data?: Array<{ b64_json?: string; revised_prompt?: string }>;
      };
      const items = Array.isArray(payload.data) ? payload.data : [];
      const images: ImageEditProviderImage[] = [];
      for (const item of items) {
        if (typeof item?.b64_json !== 'string' || item.b64_json === '') {
          continue;
        }
        const buffer = Buffer.from(item.b64_json, 'base64');
        if (buffer.length === 0) {
          continue;
        }
        const info = readImageInfo(buffer);
        images.push({
          buffer,
          mime: info?.mime ?? 'image/png',
          ...(typeof item.revised_prompt === 'string'
            ? { revisedPrompt: item.revised_prompt }
            : {}),
        });
      }
      if (images.length === 0) {
        throw new ImageEditError(
          502,
          'provider_failed',
          'Image editing provider returned no image.',
        );
      }
      return {
        images,
        model,
        revisedPrompt: images[0]?.revisedPrompt ?? request.effectivePrompt,
      };
    },
  };
}

export interface GeminiContentPart {
  text?: string;
  inlineData?: { mimeType: string; data: string };
}

export interface GeminiGenerateContentParams {
  model: string;
  contents: Array<{ role: string; parts: GeminiContentPart[] }>;
  config?: Record<string, unknown>;
}

export interface GeminiGenerateContentResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{
        thought?: boolean;
        inlineData?: { mimeType?: string; data?: string };
      }>;
    };
  }>;
}

export interface GeminiModelsLike {
  generateContent: (params: GeminiGenerateContentParams) => Promise<GeminiGenerateContentResponse>;
}

export interface GeminiEditProviderConfig {
  apiKey: string;
  model?: string;
  client?: GeminiModelsLike;
}

export function createGeminiEditProvider(config: GeminiEditProviderConfig): ImageEditProvider {
  const model = config.model || 'gemini-2.5-flash-image';
  let client = config.client;
  if (!client) {
    // Loaded lazily so deployments that only configure OpenAI never import the SDK.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { GoogleGenAI } = require('@google/genai') as {
      GoogleGenAI: new (options: { apiKey: string }) => { models: GeminiModelsLike };
    };
    client = new GoogleGenAI({ apiKey: config.apiKey }).models;
  }
  const models = client;

  return {
    id: 'gemini',
    async edit({ request, count, signal }) {
      const images: ImageEditProviderImage[] = [];
      for (let index = 0; index < count; index += 1) {
        if (signal?.aborted) {
          throw new ImageEditError(499, 'cancelled', 'Image editing was cancelled.');
        }
        const parts: GeminiContentPart[] = [{ text: request.effectivePrompt }];
        if (request.mask) {
          parts.push({
            text: 'The next image is a mask for the edit: white pixels mark the region to modify and black pixels mark the region to preserve.',
          });
        }
        parts.push({
          inlineData: {
            mimeType: request.source.mime,
            data: request.source.buffer.toString('base64'),
          },
        });
        if (request.mask) {
          parts.push({
            inlineData: {
              mimeType: 'image/png',
              data: request.mask.buffer.toString('base64'),
            },
          });
        }
        const seed = request.seed != null ? (request.seed + index) % 2_147_483_647 : undefined;
        const genConfig: Record<string, unknown> = {
          responseModalities: ['TEXT', 'IMAGE'],
        };
        if (request.size !== 'auto') {
          genConfig.imageConfig = { aspectRatio: request.size };
        }
        if (seed != null) {
          genConfig.seed = seed;
        }
        if (signal) {
          genConfig.abortSignal = signal;
        }
        const response = await models.generateContent({
          model,
          contents: [{ role: 'user', parts }],
          config: genConfig,
        });
        const responseParts = response.candidates?.[0]?.content?.parts ?? [];
        let produced: ImageEditProviderImage | null = null;
        for (const part of responseParts) {
          if (part.thought || !part.inlineData?.data) {
            continue;
          }
          const buffer = Buffer.from(part.inlineData.data, 'base64');
          if (buffer.length === 0) {
            continue;
          }
          const info = readImageInfo(buffer);
          produced = {
            buffer,
            mime: info?.mime ?? part.inlineData.mimeType ?? 'image/png',
            revisedPrompt: request.effectivePrompt,
            ...(seed != null ? { seed } : {}),
          };
          break;
        }
        if (!produced) {
          throw new ImageEditError(
            502,
            'provider_failed',
            'Image editing provider returned no image.',
          );
        }
        images.push(produced);
      }
      return {
        images,
        model,
        revisedPrompt: request.effectivePrompt,
      };
    },
  };
}

export interface ImageEditProviderEnv {
  IMAGE_EDIT_PROVIDER?: string;
  IMAGE_GEN_OAI_API_KEY?: string;
  OPENAI_API_KEY?: string;
  IMAGE_GEN_OAI_BASEURL?: string;
  OPENAI_BASE_URL?: string;
  IMAGE_GEN_OAI_MODEL?: string;
  OPENAI_IMAGE_EDIT_MODEL?: string;
  IMAGE_GEN_OAI_AZURE_API_VERSION?: string;
  GEMINI_API_KEY?: string;
  GOOGLE_KEY?: string;
  GEMINI_IMAGE_MODEL?: string;
}

function usableKey(value: string | undefined): string | null {
  const trimmed = value?.trim();
  if (!trimmed || trimmed === 'user_provided') {
    return null;
  }
  return trimmed;
}

function resolveOpenAiProvider(
  env: ImageEditProviderEnv,
  fetchImpl?: FetchLike,
): ImageEditProvider | null {
  const apiKey = usableKey(env.IMAGE_GEN_OAI_API_KEY) ?? usableKey(env.OPENAI_API_KEY);
  if (!apiKey) {
    return null;
  }
  const baseUrl = env.OPENAI_BASE_URL || env.IMAGE_GEN_OAI_BASEURL;
  return createOpenAIEditProvider({
    apiKey,
    model: env.OPENAI_IMAGE_EDIT_MODEL || env.IMAGE_GEN_OAI_MODEL,
    baseUrl,
    azureApiVersion: env.IMAGE_GEN_OAI_AZURE_API_VERSION,
    fetchImpl,
  });
}

function resolveGeminiProvider(
  env: ImageEditProviderEnv,
  client?: GeminiModelsLike,
): ImageEditProvider | null {
  const apiKey = usableKey(env.GEMINI_API_KEY) ?? usableKey(env.GOOGLE_KEY);
  if (!apiKey) {
    return null;
  }
  return createGeminiEditProvider({
    apiKey,
    model: env.GEMINI_IMAGE_MODEL,
    client,
  });
}

export function isImageEditConfigured(
  env: ImageEditProviderEnv = process.env as ImageEditProviderEnv,
): boolean {
  const explicit = env.IMAGE_EDIT_PROVIDER?.trim().toLowerCase();
  if (explicit === 'openai') {
    return usableKey(env.IMAGE_GEN_OAI_API_KEY) !== null || usableKey(env.OPENAI_API_KEY) !== null;
  }
  if (explicit === 'gemini') {
    return usableKey(env.GEMINI_API_KEY) !== null || usableKey(env.GOOGLE_KEY) !== null;
  }
  if (explicit) {
    return false;
  }
  return (
    usableKey(env.IMAGE_GEN_OAI_API_KEY) !== null ||
    usableKey(env.OPENAI_API_KEY) !== null ||
    usableKey(env.GEMINI_API_KEY) !== null ||
    usableKey(env.GOOGLE_KEY) !== null
  );
}

export function createImageEditProviderFromEnv(
  env: ImageEditProviderEnv = process.env as ImageEditProviderEnv,
  overrides: { fetchImpl?: FetchLike; geminiClient?: GeminiModelsLike } = {},
): ImageEditProvider | null {
  const explicit = env.IMAGE_EDIT_PROVIDER?.trim().toLowerCase();
  if (explicit === 'openai') {
    return resolveOpenAiProvider(env, overrides.fetchImpl);
  }
  if (explicit === 'gemini') {
    return resolveGeminiProvider(env, overrides.geminiClient);
  }
  if (explicit) {
    return null;
  }
  return (
    resolveOpenAiProvider(env, overrides.fetchImpl) ??
    resolveGeminiProvider(env, overrides.geminiClient)
  );
}

export interface ImageEditResultImage {
  buffer: Buffer;
  mime: string;
  width?: number;
  height?: number;
  seed?: number;
  revisedPrompt?: string;
}

export interface ImageEditResult {
  images: ImageEditResultImage[];
  model: string;
  provider: string;
  revisedPrompt?: string;
}

function randomSeed(): number {
  return Math.floor(Math.random() * 2_147_483_647);
}

export async function editImage(
  request: PreparedImageEdit,
  options: { provider: ImageEditProvider; count?: number; signal?: AbortSignal },
): Promise<ImageEditResult> {
  const requested = options.count ?? request.count;
  const count = Math.min(
    IMAGE_EDIT_LIMITS.maxCount,
    Math.max(1, Math.floor(Number.isFinite(requested) ? requested : request.count)),
  );
  let output: ImageEditProviderOutput;
  try {
    output = await options.provider.edit({
      request: { ...request, count },
      count,
      signal: options.signal,
    });
  } catch (error) {
    if (error instanceof ImageEditError) {
      throw error;
    }
    throw new ImageEditError(
      502,
      'provider_failed',
      `Image editing failed: ${String((error as Error)?.message ?? error).slice(0, 200)}`,
    );
  }
  const images: ImageEditResultImage[] = [];
  for (const image of output.images ?? []) {
    if (!image?.buffer || image.buffer.length === 0) {
      continue;
    }
    const info = readImageInfo(image.buffer);
    images.push({
      buffer: image.buffer,
      mime: info?.mime ?? image.mime ?? 'image/png',
      ...(info ? { width: info.width, height: info.height } : {}),
      seed: image.seed ?? request.seed ?? randomSeed(),
      revisedPrompt: image.revisedPrompt ?? output.revisedPrompt ?? request.effectivePrompt,
    });
  }
  if (images.length === 0) {
    throw new ImageEditError(502, 'provider_failed', 'Image editing provider returned no image.');
  }
  return {
    images,
    model: output.model || options.provider.id,
    provider: options.provider.id,
    revisedPrompt: images[0]?.revisedPrompt,
  };
}

export interface GeneratedImageFileRecord {
  file_id?: string;
  filename?: string;
  filepath?: string;
  type?: string;
}

export interface GeneratedImageLoaderDeps {
  getFiles: (
    filter: Record<string, unknown>,
    sort?: Record<string, unknown> | null,
    select?: Record<string, unknown> | null,
  ) => Promise<GeneratedImageFileRecord[] | null>;
  imagesRoot: string;
}

/** Resolves a generated image id owned by the user to its stored bytes. */
export function createGeneratedImageLoader(
  deps: GeneratedImageLoaderDeps,
): (userId: string, fileId: string) => Promise<GeneratedImageSource | null> {
  return async (userId: string, fileId: string) => {
    const files = await deps.getFiles({ user: userId, file_id: fileId }, null, {
      file_id: 1,
      filename: 1,
      filepath: 1,
      type: 1,
    });
    const file = files?.[0];
    if (!file?.filename) {
      return null;
    }
    const safeName = path.basename(file.filename);
    if (safeName !== file.filename) {
      return null;
    }
    const ownerRoot = path.resolve(deps.imagesRoot, userId);
    const absolute = path.resolve(ownerRoot, safeName);
    if (!absolute.startsWith(`${ownerRoot}${path.sep}`)) {
      return null;
    }
    try {
      const buffer = await fs.promises.readFile(absolute);
      return { buffer, mime: file.type };
    } catch {
      return null;
    }
  };
}
