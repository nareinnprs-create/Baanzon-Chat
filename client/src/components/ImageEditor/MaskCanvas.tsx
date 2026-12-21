import { useCallback, useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import type { MaskPoint, MaskStroke, MaskTool } from './types';
import { clampPoint, drawMaskOverlay, normalizeRectPoints } from './mask';
import { useImageEditorLocalize } from './localize';
import { cn } from '~/utils';

export interface MaskCanvasProps {
  sourceUrl: string;
  alt?: string;
  strokes: MaskStroke[];
  tool: MaskTool;
  brushSize: number;
  disabled?: boolean;
  onCommitStroke: (stroke: MaskStroke) => void;
  className?: string;
}

function pointFromEvent(event: ReactPointerEvent<HTMLCanvasElement>): MaskPoint | null {
  const rect = event.currentTarget.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) {
    return null;
  }
  return clampPoint({
    x: (event.clientX - rect.left) / rect.width,
    y: (event.clientY - rect.top) / rect.height,
  });
}

/** Interactive mask surface: the source image underneath and a brush/eraser/
 *  rectangle overlay on top. Strokes are normalized so the server can
 *  rasterize them at the source image's true dimensions. */
export default function MaskCanvas({
  sourceUrl,
  alt,
  strokes,
  tool,
  brushSize,
  disabled = false,
  onCommitStroke,
  className,
}: MaskCanvasProps) {
  const l = useImageEditorLocalize();
  const wrapperRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 640, height: 480 });
  const [activeStroke, setActiveStroke] = useState<MaskStroke | null>(null);
  const activeRef = useRef<MaskStroke | null>(null);

  const setActive = useCallback((stroke: MaskStroke | null) => {
    activeRef.current = stroke;
    setActiveStroke(stroke);
  }, []);

  useEffect(() => {
    const wrapper = wrapperRef.current;
    if (!wrapper) {
      return;
    }
    const measure = () => {
      const rect = wrapper.getBoundingClientRect();
      const width = Math.max(1, Math.round(rect.width || wrapper.clientWidth || 640));
      const height = Math.max(1, Math.round(rect.height || wrapper.clientHeight || 480));
      setSize((current) =>
        current.width === width && current.height === height ? current : { width, height },
      );
    };
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(wrapper);
    return () => observer.disconnect();
  }, [sourceUrl]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const pixelWidth = Math.max(1, Math.round(size.width * dpr));
    const pixelHeight = Math.max(1, Math.round(size.height * dpr));
    if (canvas.width !== pixelWidth) {
      canvas.width = pixelWidth;
    }
    if (canvas.height !== pixelHeight) {
      canvas.height = pixelHeight;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const visible = activeStroke ? [...strokes, activeStroke] : strokes;
    drawMaskOverlay(ctx, size.width, size.height, visible);
  }, [strokes, activeStroke, size]);

  const handlePointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (disabled) {
      return;
    }
    const point = pointFromEvent(event);
    if (!point) {
      return;
    }
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    setActive({
      tool,
      ...(tool === 'rect' ? {} : { size: brushSize }),
      points: tool === 'rect' ? [point, point] : [point],
    });
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const current = activeRef.current;
    if (disabled || !current) {
      return;
    }
    const point = pointFromEvent(event);
    if (!point) {
      return;
    }
    event.preventDefault();
    if (current.tool === 'rect') {
      setActive({ ...current, points: [current.points[0], point] });
      return;
    }
    const last = current.points[current.points.length - 1];
    if (Math.hypot(point.x - last.x, point.y - last.y) < 0.002) {
      return;
    }
    setActive({ ...current, points: [...current.points, point] });
  };

  const finishStroke = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const current = activeRef.current;
    if (!current) {
      return;
    }
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    setActive(null);
    if (current.tool === 'rect') {
      const [start, end] = normalizeRectPoints(
        current.points[0],
        current.points[1] ?? current.points[0],
      );
      if (end.x - start.x < 0.002 || end.y - start.y < 0.002) {
        return;
      }
      onCommitStroke({ tool: 'rect', points: [start, end] });
      return;
    }
    onCommitStroke(current);
  };

  return (
    <div
      ref={wrapperRef}
      className={cn(
        'relative inline-block max-w-full overflow-hidden rounded-xl border border-border-light bg-surface-secondary',
        disabled && 'opacity-80',
        className,
      )}
    >
      <img
        src={sourceUrl}
        alt={alt ?? l('com_ui_image_editor_dialog_title')}
        className="block max-h-[58vh] max-w-full select-none object-contain"
        draggable={false}
      />
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={l('com_ui_image_editor_mask_aria')}
        className={cn(
          'absolute inset-0 h-full w-full touch-none',
          disabled ? 'cursor-not-allowed' : 'cursor-crosshair',
        )}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishStroke}
        onPointerCancel={finishStroke}
      />
    </div>
  );
}
