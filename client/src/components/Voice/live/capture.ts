import type { LiveVisualErrorCode, LiveVisualFrame, LiveVisualSource } from './types';

/** Tuning for live visual capture; periodic snapshots keep turns current. */
export const LIVE_VISUAL_DEFAULTS = {
  captureIntervalMs: 3000,
  maxEdge: 1280,
  quality: 0.82,
  maxFrames: 4,
} as const;

/** Whether this browser exposes the media API for the requested source. */
export function isLiveVisualSupported(source: LiveVisualSource): boolean {
  if (typeof navigator === 'undefined') {
    return false;
  }
  const devices = navigator.mediaDevices;
  if (devices == null) {
    return false;
  }
  return source === 'screen'
    ? typeof devices.getDisplayMedia === 'function'
    : typeof devices.getUserMedia === 'function';
}

/** Maps browser media errors onto the small vocabulary the UI localizes. */
export function mapMediaError(caught: unknown, source: LiveVisualSource): LiveVisualErrorCode {
  const name =
    caught != null && typeof caught === 'object'
      ? String((caught as { name?: unknown }).name ?? '')
      : '';
  if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') {
    return 'denied';
  }
  if (name === 'AbortError') {
    // getDisplayMedia rejects with AbortError when the picker is dismissed.
    return source === 'screen' ? 'denied' : 'failed';
  }
  if (
    name === 'NotFoundError' ||
    name === 'DevicesNotFoundError' ||
    name === 'NotReadableError' ||
    name === 'TrackStartError' ||
    name === 'OverconstrainedError'
  ) {
    return 'unavailable';
  }
  if (name === 'NotSupportedError' || name === 'TypeError') {
    return 'unsupported';
  }
  return 'failed';
}

export type VisualStreamResult =
  | { ok: true; stream: MediaStream }
  | { ok: false; code: LiveVisualErrorCode };

/** Requests a video-only stream for the camera or the user's chosen screen. */
export async function requestVisualStream(source: LiveVisualSource): Promise<VisualStreamResult> {
  if (!isLiveVisualSupported(source)) {
    return { ok: false, code: 'unsupported' };
  }
  const devices = navigator.mediaDevices;
  try {
    const stream =
      source === 'screen'
        ? await devices.getDisplayMedia({
            video: { frameRate: { ideal: 5, max: 10 } },
            audio: false,
          })
        : await devices.getUserMedia({
            video: {
              facingMode: 'environment',
              width: { ideal: 1280 },
              height: { ideal: 720 },
            },
            audio: false,
          });
    return { ok: true, stream };
  } catch (caught) {
    return { ok: false, code: mapMediaError(caught, source) };
  }
}

/** Stops every track on a stream; safe to call more than once. */
export function stopMediaStream(stream: MediaStream | null | undefined): void {
  stream?.getTracks().forEach((track) => {
    try {
      track.stop();
    } catch {
      /* already stopped */
    }
  });
}

/** Fits a frame inside a square max-edge box while preserving aspect ratio. */
export function computeScaledSize(
  width: number,
  height: number,
  maxEdge: number,
): { width: number; height: number } {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return { width: 0, height: 0 };
  }
  const edge = Math.max(1, Math.floor(maxEdge));
  const scale = Math.min(1, edge / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

export interface CaptureFrameOptions {
  maxEdge?: number;
  quality?: number;
  id?: string;
}

/** Draws the current video frame to a downscaled JPEG data URL. */
export function captureVideoFrame(
  video: HTMLVideoElement,
  source: LiveVisualSource,
  options: CaptureFrameOptions = {},
): LiveVisualFrame | null {
  const width = video.videoWidth;
  const height = video.videoHeight;
  if (!width || !height) {
    return null;
  }
  const scaled = computeScaledSize(width, height, options.maxEdge ?? LIVE_VISUAL_DEFAULTS.maxEdge);
  if (scaled.width === 0 || scaled.height === 0) {
    return null;
  }
  try {
    const canvas = document.createElement('canvas');
    canvas.width = scaled.width;
    canvas.height = scaled.height;
    const context = canvas.getContext('2d');
    if (context == null) {
      return null;
    }
    context.drawImage(video, 0, 0, scaled.width, scaled.height);
    const quality = Math.min(1, Math.max(0.1, options.quality ?? LIVE_VISUAL_DEFAULTS.quality));
    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/jpeg')) {
      return null;
    }
    return {
      id: options.id ?? `${source}-${Date.now()}`,
      source,
      dataUrl,
      mimeType: 'image/jpeg',
      width: scaled.width,
      height: scaled.height,
      capturedAt: Date.now(),
    };
  } catch {
    return null;
  }
}
