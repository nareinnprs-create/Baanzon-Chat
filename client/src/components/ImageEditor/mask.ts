import type { MaskPoint, MaskStroke } from './types';

export const MIN_BRUSH_SIZE = 0.01;
export const MAX_BRUSH_SIZE = 0.2;
export const DEFAULT_BRUSH_SIZE = 0.05;

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(1, Math.max(0, value));
}

export function clampPoint(point: MaskPoint): MaskPoint {
  return { x: clamp01(point.x), y: clamp01(point.y) };
}

export function normalizeRectPoints(start: MaskPoint, end: MaskPoint): [MaskPoint, MaskPoint] {
  const a = clampPoint(start);
  const b = clampPoint(end);
  return [
    { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y) },
    { x: Math.max(a.x, b.x), y: Math.max(a.y, b.y) },
  ];
}

export function clampBrushSize(value: number): number {
  if (!Number.isFinite(value)) {
    return DEFAULT_BRUSH_SIZE;
  }
  return Math.min(MAX_BRUSH_SIZE, Math.max(MIN_BRUSH_SIZE, value));
}

/** Returns true when the strokes contain at least one additive mark. */
export function hasEditableMask(strokes: MaskStroke[]): boolean {
  return strokes.some((stroke) => stroke.tool !== 'eraser' && stroke.points.length > 0);
}

/** Reads a semantic RGB triplet CSS variable so canvas colors follow the theme. */
export function readCssTokenColor(token = '--ring-primary', alpha = 1): string {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return `rgb(128 128 128 / ${alpha})`;
  }
  const raw = getComputedStyle(document.documentElement).getPropertyValue(token).trim();
  const triplet = raw || '128 128 128';
  return `rgb(${triplet} / ${alpha})`;
}

export interface DrawMaskOptions {
  color?: string;
}

/** Renders the committed + active strokes onto an overlay canvas. */
export function drawMaskOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  strokes: MaskStroke[],
  options: DrawMaskOptions = {},
): void {
  const color = options.color ?? readCssTokenColor('--ring-primary', 0.55);
  ctx.clearRect(0, 0, width, height);
  if (width <= 0 || height <= 0) {
    return;
  }
  const minEdge = Math.min(width, height);
  for (const stroke of strokes) {
    if (stroke.points.length === 0) {
      continue;
    }
    if (stroke.tool === 'rect') {
      if (stroke.points.length < 2) {
        continue;
      }
      const [start, end] = normalizeRectPoints(
        stroke.points[0],
        stroke.points[stroke.points.length - 1],
      );
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = color;
      ctx.fillRect(
        start.x * width,
        start.y * height,
        Math.max(1, (end.x - start.x) * width),
        Math.max(1, (end.y - start.y) * height),
      );
      ctx.restore();
      continue;
    }
    const radius = (clampBrushSize(stroke.size ?? DEFAULT_BRUSH_SIZE) * minEdge) / 2;
    ctx.save();
    ctx.globalCompositeOperation = stroke.tool === 'eraser' ? 'destination-out' : 'source-over';
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1, radius * 2);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const first = clampPoint(stroke.points[0]);
    if (stroke.points.length === 1) {
      ctx.beginPath();
      ctx.arc(first.x * width, first.y * height, Math.max(1, radius), 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.moveTo(first.x * width, first.y * height);
      for (let i = 1; i < stroke.points.length; i += 1) {
        const point = clampPoint(stroke.points[i]);
        ctx.lineTo(point.x * width, point.y * height);
      }
      ctx.stroke();
    }
    ctx.restore();
  }
}

/** Builds a white-on-transparent PNG mask data URL from the strokes (used by tests
 *  and by hosts that need a bitmap mask instead of brush metadata). */
export function strokesToMaskDataUrl(strokes: MaskStroke[], width: number, height: number): string {
  if (typeof document === 'undefined') {
    return '';
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return '';
  }
  ctx.fillStyle = 'rgba(0,0,0,0)';
  ctx.fillRect(0, 0, width, height);
  drawMaskOverlay(ctx, width, height, strokes, { color: 'rgb(255 255 255 / 1)' });
  return canvas.toDataURL('image/png');
}
