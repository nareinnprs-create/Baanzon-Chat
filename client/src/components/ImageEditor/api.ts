import type {
  EditOperation,
  EditQuality,
  EditSize,
  ExistingImage,
  ImageEditHistoryEdit,
  ImageEditResponse,
  ImageEditSource,
  MaskStroke,
  UsageState,
} from './types';
import { fileToReferenceDataUri } from '~/utils/imageIntent';

export class ImageEditApiError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.name = 'ImageEditApiError';
    this.status = status;
    this.code = code;
  }
}

function authHeaders(token?: string): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

async function readError(res: Response): Promise<ImageEditApiError> {
  let message = `Request failed (${res.status})`;
  let code: string | undefined;
  try {
    const body = (await res.json()) as { message?: unknown; code?: unknown };
    if (typeof body?.message === 'string' && body.message.trim() !== '') {
      message = body.message;
    }
    if (typeof body?.code === 'string') {
      code = body.code;
    }
  } catch {
    // keep the status message
  }
  return new ImageEditApiError(res.status, message, code);
}

export interface ImageEditRequestPayload {
  operation: EditOperation;
  prompt: string;
  size: EditSize;
  quality: EditQuality;
  count: number;
  image?: string;
  imageId?: string;
  maskStrokes?: MaskStroke[];
  seed?: number;
  conversationId?: string;
}

export async function requestImageEdit(
  body: ImageEditRequestPayload,
  options: { token?: string; signal?: AbortSignal } = {},
): Promise<ImageEditResponse> {
  const res = await fetch('/api/images/edit', {
    method: 'POST',
    headers: authHeaders(options.token),
    body: JSON.stringify(body),
    signal: options.signal,
  });
  if (!res.ok) {
    throw await readError(res);
  }
  return (await res.json()) as ImageEditResponse;
}

export async function fetchImageEditHistory(
  token?: string,
  signal?: AbortSignal,
  limit = 24,
): Promise<ImageEditHistoryEdit[]> {
  const res = await fetch(`/api/images/edit/history?limit=${limit}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    signal,
  });
  if (!res.ok) {
    throw await readError(res);
  }
  const body = (await res.json()) as { edits?: ImageEditHistoryEdit[] };
  return Array.isArray(body?.edits) ? body.edits : [];
}

export async function fetchGeneratedImages(
  token?: string,
  signal?: AbortSignal,
  limit = 24,
): Promise<ExistingImage[]> {
  const res = await fetch(`/api/images?limit=${limit}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    signal,
  });
  if (!res.ok) {
    throw await readError(res);
  }
  const body = (await res.json()) as { images?: ExistingImage[] };
  return Array.isArray(body?.images) ? body.images : [];
}

export async function fetchImageEditUsage(
  token?: string,
  signal?: AbortSignal,
): Promise<UsageState | null> {
  try {
    const res = await fetch('/api/images/generate/usage', {
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      signal,
    });
    if (!res.ok) {
      return null;
    }
    const body = (await res.json()) as { used?: unknown; cap?: unknown };
    if (typeof body?.used !== 'number' || typeof body?.cap !== 'number') {
      return null;
    }
    return { used: body.used, cap: body.cap };
  } catch {
    return null;
  }
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read file'));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error('Could not read file'));
    reader.readAsDataURL(file);
  });
}

export async function fileToImageEditSource(file: File): Promise<ImageEditSource> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Unsupported image type');
  }
  let dataUrl = await fileToReferenceDataUri(file);
  if (!dataUrl) {
    dataUrl = await readFileAsDataUrl(file);
  }
  if (!dataUrl.startsWith('data:image/')) {
    throw new Error('Unsupported image type');
  }
  return { kind: 'data', dataUrl, url: dataUrl, name: file.name };
}

export async function urlToImageEditSource(
  url: string,
  name?: string,
  signal?: AbortSignal,
): Promise<ImageEditSource> {
  const res = await fetch(url, { credentials: 'include', signal });
  if (!res.ok) {
    throw new ImageEditApiError(res.status, 'Could not load image');
  }
  const blob = await res.blob();
  const filename = name ?? url.split('/').pop() ?? 'image.png';
  const file = new File([blob], filename, { type: blob.type || 'image/png' });
  return fileToImageEditSource(file);
}
