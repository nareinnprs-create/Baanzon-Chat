import { logger } from '@librechat/data-schemas';
import { IMAGE_MODELS, pickImageChain } from './imageModelRouter';

/** Output sizes offered to the user. Every value is a multiple of 8 so both
 *  the FLUX and Leonardo backends accept it as-is. */
export const IMAGE_SIZES = {
  '1:1': { width: 1024, height: 1024 },
  '3:2': { width: 1152, height: 768 },
  '2:3': { width: 768, height: 1152 },
  '16:9': { width: 1280, height: 720 },
  '9:16': { width: 720, height: 1280 },
} as const;

export type ImageSize = keyof typeof IMAGE_SIZES;

/** Square is the default: it is the one size every model renders well and it
 *  suits chat previews, avatars and logos. */
export const DEFAULT_IMAGE_SIZE: ImageSize = '1:1';

export const IMAGE_STYLES = ['auto', 'photo', 'illustration', 'anime', '3d', 'logo'] as const;
export type ImageStyle = (typeof IMAGE_STYLES)[number];

/** Style is carried in the prompt so the existing keyword router picks the
 *  model that is strongest for it (photo -> lucid, art/logo -> phoenix). */
const STYLE_PROMPT: Record<ImageStyle, string> = {
  auto: '',
  photo: 'photorealistic, natural lighting, sharp focus, high detail',
  illustration: 'digital illustration, clean lines, vibrant colours',
  anime: 'anime style, cel shading, expressive characters',
  '3d': '3d render, soft studio lighting, depth of field',
  logo: 'flat vector logo, centered composition, simple background',
};

export type ImageRequest = {
  prompt: string;
  size: ImageSize;
  style: ImageStyle;
  negativePrompt: string;
  seed?: number;
  /** Optional data URI of an image to edit (FLUX.2 multi-reference). */
  reference?: string;
};

const REFERENCE_RE = /^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=]+$/;

/** Validates and clamps the request body. Unknown values fall back to the
 *  defaults instead of failing, so an old client keeps working. */
export function normalizeImageRequest(body: unknown): ImageRequest {
  const record = (body ?? {}) as Record<string, unknown>;
  const prompt = String(record.prompt ?? '')
    .slice(0, 2000)
    .trim();
  const size = (
    typeof record.size === 'string' && record.size in IMAGE_SIZES ? record.size : DEFAULT_IMAGE_SIZE
  ) as ImageSize;
  const style = (
    typeof record.style === 'string' && (IMAGE_STYLES as readonly string[]).includes(record.style)
      ? record.style
      : 'auto'
  ) as ImageStyle;
  const negativePrompt = String(record.negativePrompt ?? '')
    .slice(0, 500)
    .trim();
  const seedNumber = Number(record.seed);
  const seed =
    Number.isFinite(seedNumber) && seedNumber >= 0
      ? Math.floor(seedNumber) % 2_147_483_647
      : undefined;
  const reference =
    typeof record.reference === 'string' && REFERENCE_RE.test(record.reference)
      ? record.reference
      : undefined;
  return { prompt, size, style, negativePrompt, seed, reference };
}

/** The prompt actually sent to the model: the user's text plus the style
 *  phrase, and the negative prompt folded in for backends without one. */
export function buildImagePrompt(request: ImageRequest): string {
  const style = STYLE_PROMPT[request.style];
  const avoid = request.negativePrompt ? `Avoid: ${request.negativePrompt}.` : '';
  return [request.prompt, style, avoid].filter(Boolean).join('. ');
}

/** Model chain for the request. Editing keeps the FLUX.2 family only: those
 *  are the models that accept the reference image, so a failover can never
 *  quietly drop the edit and render a fresh picture instead. */
export function pickGenerationChain(request: ImageRequest): string[] {
  if (request.reference) {
    return [IMAGE_MODELS.flux2dev, IMAGE_MODELS.klein9, IMAGE_MODELS.klein4];
  }
  return pickImageChain(buildImagePrompt(request));
}

export type ImageGenerationResult = {
  buffer: Buffer;
  model: string;
  seed?: number;
};

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;
type CfConfig = { accountId: string; token: string; fetchImpl?: FetchLike };

function runUrl(accountId: string, model: string): string {
  return `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${model}`;
}

function decodeImage(value: unknown): Buffer | null {
  if (typeof value !== 'string' || value === '') {
    return null;
  }
  return Buffer.from(value.replace(/^data:image\/[^;]+;base64,/, ''), 'base64');
}

/** One model call. FLUX.2 takes multipart (and the reference image), the rest
 *  take JSON. Returns the raw image bytes. */
async function requestImage(
  model: string,
  request: ImageRequest,
  prompt: string,
  { accountId, token, fetchImpl = fetch }: CfConfig,
): Promise<Buffer | null> {
  const { width, height } = IMAGE_SIZES[request.size];
  const isFlux2 = model.includes('flux-2');
  let response: Response;
  if (isFlux2) {
    const form = new FormData();
    form.append('prompt', prompt);
    form.append('width', String(width));
    form.append('height', String(height));
    if (request.seed != null) {
      form.append('seed', String(request.seed));
    }
    if (request.reference) {
      const match = /^data:(image\/[^;]+);base64,(.+)$/.exec(request.reference);
      if (match) {
        const bytes = new Uint8Array(Buffer.from(match[2], 'base64'));
        form.append('image', new Blob([bytes], { type: match[1] }), 'reference.png');
      }
    }
    response = await fetchImpl(runUrl(accountId, model), {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: form,
    });
  } else {
    response = await fetchImpl(runUrl(accountId, model), {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt,
        width,
        height,
        ...(request.negativePrompt ? { negative_prompt: request.negativePrompt } : {}),
        ...(request.seed != null ? { seed: request.seed } : {}),
      }),
    });
  }
  if (!response.ok) {
    logger.warn(`[images] ${model} failed (${response.status})`);
    return null;
  }
  const contentType = response.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) {
    const payload = (await response.json()) as { result?: { image?: unknown; content?: unknown } };
    return decodeImage(payload.result?.image ?? payload.result?.content);
  }
  return Buffer.from(await response.arrayBuffer());
}

/** Tries the chain in order and returns the first rendered image. */
export async function generateImage(
  request: ImageRequest,
  config: CfConfig,
): Promise<ImageGenerationResult | null> {
  const prompt = buildImagePrompt(request);
  for (const model of pickGenerationChain(request)) {
    try {
      const buffer = await requestImage(model, request, prompt, config);
      if (buffer && buffer.length > 0) {
        return { buffer, model, seed: request.seed };
      }
    } catch (error) {
      logger.warn(`[images] ${model} errored: ${String((error as Error)?.message ?? error)}`);
    }
  }
  return null;
}

const GUARD_MODEL = '@cf/meta/llama-guard-3-8b';

/**
 * Prompt safety gate. Blocks only an explicit "unsafe" verdict; a guard outage
 * fails open so image generation keeps working (the model's own filters still
 * apply). Returns the guard's category when blocked.
 */
export async function checkImagePrompt(
  prompt: string,
  config: CfConfig,
): Promise<{ safe: true } | { safe: false; category: string }> {
  const { accountId, token, fetchImpl = fetch } = config;
  try {
    const response = await fetchImpl(runUrl(accountId, GUARD_MODEL), {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'user', content: prompt }], max_tokens: 20 }),
    });
    if (!response.ok) {
      return { safe: true };
    }
    const payload = (await response.json()) as { result?: { response?: unknown } };
    const verdict = String(payload.result?.response ?? '');
    if (!verdict.toLowerCase().includes('unsafe')) {
      return { safe: true };
    }
    const category = /s\d+/i.exec(verdict)?.[0] ?? '';
    return { safe: false, category };
  } catch {
    return { safe: true };
  }
}
