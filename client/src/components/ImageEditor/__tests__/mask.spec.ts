import type { MaskStroke } from '../types';
import {
  DEFAULT_BRUSH_SIZE,
  MAX_BRUSH_SIZE,
  MIN_BRUSH_SIZE,
  clampBrushSize,
  clampPoint,
  drawMaskOverlay,
  hasEditableMask,
  normalizeRectPoints,
} from '../mask';

function mockContext() {
  const calls: Array<{ name: string; args: unknown[] }> = [];
  const record =
    (name: string) =>
    (...args: unknown[]) => {
      calls.push({ name, args });
    };
  const ctx = {
    clearRect: record('clearRect'),
    save: record('save'),
    restore: record('restore'),
    beginPath: record('beginPath'),
    arc: record('arc'),
    fill: record('fill'),
    moveTo: record('moveTo'),
    lineTo: record('lineTo'),
    stroke: record('stroke'),
    fillRect: record('fillRect'),
    globalCompositeOperation: 'source-over',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
}

describe('image editor mask helpers', () => {
  it('clamps points and normalizes rectangle corners', () => {
    expect(clampPoint({ x: -0.5, y: 1.5 })).toEqual({ x: 0, y: 1 });
    expect(clampPoint({ x: Number.NaN, y: 0.4 })).toEqual({ x: 0, y: 0.4 });
    expect(normalizeRectPoints({ x: 0.8, y: 0.1 }, { x: 0.2, y: 0.9 })).toEqual([
      { x: 0.2, y: 0.1 },
      { x: 0.8, y: 0.9 },
    ]);
  });

  it('clamps brush size to the supported range', () => {
    expect(clampBrushSize(-1)).toBe(MIN_BRUSH_SIZE);
    expect(clampBrushSize(99)).toBe(MAX_BRUSH_SIZE);
    expect(clampBrushSize(Number.NaN)).toBe(DEFAULT_BRUSH_SIZE);
  });

  it('detects whether any additive mark exists', () => {
    expect(hasEditableMask([])).toBe(false);
    expect(hasEditableMask([{ tool: 'eraser', size: 0.05, points: [{ x: 0.5, y: 0.5 }] }])).toBe(
      false,
    );
    expect(hasEditableMask([{ tool: 'brush', size: 0.05, points: [{ x: 0.5, y: 0.5 }] }])).toBe(
      true,
    );
    expect(
      hasEditableMask([
        {
          tool: 'rect',
          points: [
            { x: 0.1, y: 0.1 },
            { x: 0.3, y: 0.3 },
          ],
        },
      ]),
    ).toBe(true);
  });

  it('draws brush, rectangle and eraser strokes with the right composite mode', () => {
    const strokes: MaskStroke[] = [
      {
        tool: 'brush',
        size: 0.1,
        points: [
          { x: 0.2, y: 0.2 },
          { x: 0.4, y: 0.4 },
        ],
      },
      {
        tool: 'rect',
        points: [
          { x: 0.1, y: 0.1 },
          { x: 0.3, y: 0.3 },
        ],
      },
      { tool: 'eraser', size: 0.05, points: [{ x: 0.5, y: 0.5 }] },
    ];
    const { ctx, calls } = mockContext();
    drawMaskOverlay(ctx, 200, 100, strokes, { color: 'rgb(1 2 3 / 0.5)' });
    expect(calls.find((call) => call.name === 'clearRect')?.args).toEqual([0, 0, 200, 100]);
    const rect = calls.find((call) => call.name === 'fillRect');
    expect(rect?.args).toEqual([20, 10, 40, 20]);
    expect(calls.filter((call) => call.name === 'lineTo').length).toBeGreaterThan(0);
    expect(calls.filter((call) => call.name === 'arc').length).toBe(1);
    expect(calls.filter((call) => call.name === 'stroke').length).toBe(1);
  });

  it('skips drawing when the canvas has no size', () => {
    const { ctx, calls } = mockContext();
    drawMaskOverlay(ctx, 0, 0, [{ tool: 'brush', points: [{ x: 0.5, y: 0.5 }] }]);
    expect(calls.map((call) => call.name)).toEqual(['clearRect']);
  });
});
