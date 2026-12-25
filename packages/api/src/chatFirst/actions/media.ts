import type { ChatFirstActionHandlerMap, ChatFirstActionResult } from './types';
import { checkImagePrompt, generateImage, normalizeImageRequest } from '~/imageGeneration';

type MediaDeps = {
  services?: Record<string, any>;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
};

const NOT_CONFIGURED: ChatFirstActionResult = {
  ok: false,
  code: 'NOT_CONFIGURED',
  summary: 'Image generation is not configured on this deployment.',
};

function imageMime(buffer: Buffer): string {
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xd8) {
    return 'image/jpeg';
  }
  if (
    buffer.length >= 8 &&
    buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return 'image/png';
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return 'application/octet-stream';
}

export function createMediaActionHandlers(deps: MediaDeps): ChatFirstActionHandlerMap {
  const envOf = (ctxEnv?: Record<string, string | undefined>) => deps.env ?? ctxEnv ?? process.env;

  const imageGenerate = async (
    input: Record<string, unknown>,
    ctx: {
      userId: string;
      body?: Record<string, unknown>;
      env?: Record<string, string | undefined>;
    },
  ): Promise<ChatFirstActionResult> => {
    const action = String(input.action ?? '')
      .trim()
      .toLowerCase();
    if (action !== 'generate') {
      return { ok: false, code: 'VALIDATION', summary: `Unknown action ${action}` };
    }

    const request = normalizeImageRequest({
      prompt: input.prompt,
      size: input.size,
      style: input.style,
      negativePrompt: input.negativePrompt,
      seed: input.seed,
      reference: input.referenceImage ?? input.reference,
    });
    if (!request.prompt) {
      return { ok: false, code: 'VALIDATION', summary: 'A prompt is required.' };
    }

    const env = envOf(ctx.env);
    const accountId = env.CF_ACCOUNT_ID;
    const token = env.CF_API_TOKEN;
    const fetchImpl = deps.fetchImpl ?? fetch;
    const generate = deps.services?.generateImage;

    let result: { buffer?: unknown; model?: string; seed?: number } | null = null;
    try {
      if (typeof generate === 'function') {
        result = await generate(request, {
          userId: ctx.userId,
          accountId,
          token,
          fetchImpl,
        });
      } else {
        if (!accountId || !token) {
          return NOT_CONFIGURED;
        }
        const verdict = await checkImagePrompt(request.prompt, { accountId, token, fetchImpl });
        if (!verdict.safe) {
          return {
            ok: false,
            code: 'UNSAFE_PROMPT',
            summary: 'That prompt is not allowed. Try describing a different image.',
            data: { category: verdict.category },
          };
        }
        result = await generateImage(request, { accountId, token, fetchImpl });
        if (!result) {
          return { ok: false, code: 'GENERATION_FAILED', summary: 'Image generation failed.' };
        }
      }
    } catch (error) {
      const err = error as { code?: unknown; message?: unknown };
      return {
        ok: false,
        code: typeof err?.code === 'string' ? err.code : 'GENERATION_FAILED',
        summary: String(err?.message || 'Image generation failed.'),
      };
    }

    const buffer = Buffer.isBuffer(result?.buffer)
      ? result.buffer
      : result?.buffer instanceof Uint8Array
        ? Buffer.from(result.buffer)
        : null;
    if (!buffer || buffer.length === 0) {
      return { ok: false, code: 'GENERATION_FAILED', summary: 'Image generation failed.' };
    }

    const mime = imageMime(buffer);
    const model = typeof result?.model === 'string' ? result.model : undefined;
    const data: Record<string, unknown> = {
      prompt: request.prompt,
      size: request.size,
      style: request.style,
      mime,
      bytes: buffer.length,
    };
    if (model) {
      data.model = model;
    }
    if (result?.seed != null) {
      data.seed = result.seed;
    }

    const persist = deps.services?.persistGeneratedImage;
    if (typeof persist === 'function') {
      const conversationId =
        typeof input.conversationId === 'string'
          ? input.conversationId
          : typeof ctx.body?.conversationId === 'string'
            ? ctx.body.conversationId
            : undefined;
      const persisted = await persist({
        userId: ctx.userId,
        buffer,
        mime,
        model,
        conversationId,
      });
      if (persisted && !persisted.error && persisted.fileId) {
        data.fileId = persisted.fileId;
        const url = persisted.filepath ?? persisted.url;
        if (url) {
          data.url = url;
        }
      }
    }

    return {
      ok: true,
      title: 'Image generated',
      summary: `Generated an image for ${request.prompt.slice(0, 120)}`,
      data,
      url: '/image-editor',
    };
  };

  const voiceActions = async (
    input: Record<string, unknown>,
    ctx: { env?: Record<string, string | undefined> },
  ): Promise<ChatFirstActionResult> => {
    const action = String(input.action ?? '')
      .trim()
      .toLowerCase();
    if (action === 'start') {
      const topic = typeof input.topic === 'string' ? input.topic.trim() : '';
      return {
        ok: true,
        title: 'Live Voice',
        summary: topic
          ? `Live voice session is ready for ${topic}.`
          : 'Live voice session is ready.',
        data: { topic },
        url: '/voice',
        clientAction: { type: 'openVoice', topic },
      };
    }
    if (action === 'status') {
      const env = envOf(ctx.env);
      const baseUrlConfigured = Boolean(env.OPRAIZ_BASEURL);
      const apiKeyConfigured = Boolean(env.OPRAIZ_API_KEY);
      const configured = baseUrlConfigured && apiKeyConfigured;
      return {
        ok: true,
        title: 'Live Voice',
        summary: configured
          ? 'Live voice is configured on this deployment.'
          : 'Live voice is not configured on this deployment.',
        data: {
          configured,
          baseUrlConfigured,
          apiKeyConfigured,
          route: '/voice',
        },
        url: '/voice',
      };
    }
    return { ok: false, code: 'VALIDATION', summary: `Unknown action ${action}` };
  };

  return {
    image_generate: imageGenerate,
    voice_realtime_actions: voiceActions,
  };
}
