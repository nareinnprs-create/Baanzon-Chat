import sharp from 'sharp';
import type { ImageEditProvider, PreparedImageEdit } from './edit';
import {
  IMAGE_EDIT_LIMITS,
  ImageEditError,
  buildEditPrompt,
  createGeminiEditProvider,
  createGeneratedImageLoader,
  createImageEditProviderFromEnv,
  createOpenAIEditProvider,
  editImage,
  expandForOutpaint,
  isImageEditConfigured,
  normalizeMaskStrokes,
  normalizePngMask,
  prepareImageEditRequest,
  rasterizeMaskStrokes,
  readImageInfo,
} from './edit';

async function makePng(width = 128, height = 96): Promise<Buffer> {
  return sharp({
    create: { width, height, channels: 3, background: { r: 10, g: 20, b: 30 } },
  })
    .png()
    .toBuffer();
}

function dataUrl(buffer: Buffer, mime = 'image/png'): string {
  return `data:${mime};base64,${buffer.toString('base64')}`;
}

async function rawMask(buffer: Buffer): Promise<{ data: Buffer; width: number; height: number }> {
  const { data, info } = await sharp(buffer)
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

describe('readImageInfo', () => {
  it('reads PNG dimensions from the header', async () => {
    const info = readImageInfo(await makePng(120, 80));
    expect(info).toEqual({ format: 'png', mime: 'image/png', width: 120, height: 80 });
  });

  it('reads JPEG dimensions', async () => {
    const jpeg = await sharp({
      create: { width: 160, height: 90, channels: 3, background: { r: 1, g: 2, b: 3 } },
    })
      .jpeg()
      .toBuffer();
    expect(readImageInfo(jpeg)).toEqual({
      format: 'jpeg',
      mime: 'image/jpeg',
      width: 160,
      height: 90,
    });
  });

  it('rejects unknown bytes', () => {
    expect(readImageInfo(Buffer.from('not an image at all'))).toBeNull();
  });
});

describe('normalizeMaskStrokes', () => {
  it('clamps coordinates and brush size', () => {
    const mask = normalizeMaskStrokes([{ tool: 'brush', size: 9, points: [{ x: -1, y: 2 }] }]);
    expect(mask.strokes[0].points[0]).toEqual({ x: 0, y: 1 });
    expect(mask.strokes[0].size).toBe(0.5);
  });

  it('rejects empty, malformed and oversized metadata', () => {
    expect(() => normalizeMaskStrokes([])).toThrow(ImageEditError);
    expect(() => normalizeMaskStrokes([{ tool: 'lasso', points: [{ x: 0, y: 0 }] }])).toThrow(
      'Unknown mask stroke tool.',
    );
    expect(() => normalizeMaskStrokes([{ tool: 'rect', points: [{ x: 0, y: 0 }] }])).toThrow(
      'two corners',
    );
    expect(() => normalizeMaskStrokes([{ tool: 'brush', points: [{ x: 'nope', y: 0 }] }])).toThrow(
      'finite numbers',
    );
    expect(() =>
      normalizeMaskStrokes(
        Array.from({ length: IMAGE_EDIT_LIMITS.maxStrokes + 1 }, () => ({
          tool: 'brush',
          points: [{ x: 0.5, y: 0.5 }],
        })),
      ),
    ).toThrow('Too many mask strokes');
  });
});

describe('mask rasterisation and normalisation', () => {
  it('rasterises brush and rectangle strokes and honours the eraser', async () => {
    const width = 100;
    const height = 80;
    const mask = normalizeMaskStrokes([
      { tool: 'brush', size: 0.3, points: [{ x: 0.5, y: 0.5 }] },
      {
        tool: 'rect',
        points: [
          { x: 0.05, y: 0.05 },
          { x: 0.15, y: 0.15 },
        ],
      },
    ]);
    const png = await rasterizeMaskStrokes(mask, width, height);
    const raw = await rawMask(png);
    expect(raw.data[Math.floor(0.5 * height) * width + Math.floor(0.5 * width)]).toBe(255);
    expect(raw.data[Math.floor(0.1 * height) * width + Math.floor(0.1 * width)]).toBe(255);
    expect(raw.data[0]).toBe(0);

    const erased = await rasterizeMaskStrokes(
      normalizeMaskStrokes([
        {
          tool: 'rect',
          points: [
            { x: 0.1, y: 0.1 },
            { x: 0.9, y: 0.9 },
          ],
        },
        { tool: 'eraser', size: 0.3, points: [{ x: 0.5, y: 0.5 }] },
      ]),
      width,
      height,
    );
    const erasedRaw = await rawMask(erased);
    expect(erasedRaw.data[Math.floor(0.5 * height) * width + Math.floor(0.5 * width)]).toBe(0);
    expect(erasedRaw.data[Math.floor(0.15 * height) * width + Math.floor(0.15 * width)]).toBe(255);
  });

  it('rejects a mask with no edit pixels', async () => {
    await expect(
      rasterizeMaskStrokes(
        normalizeMaskStrokes([{ tool: 'eraser', points: [{ x: 0.5, y: 0.5 }] }]),
        100,
        80,
      ),
    ).rejects.toMatchObject({ code: 'empty_mask' });
  });

  it('normalises transparent PNG masks where alpha marks the edit area', async () => {
    const width = 100;
    const height = 80;
    const rgba = Buffer.alloc(width * height * 4);
    const target = 40 * width + 30;
    rgba[target * 4] = 255;
    rgba[target * 4 + 1] = 255;
    rgba[target * 4 + 2] = 255;
    rgba[target * 4 + 3] = 255;
    const png = await sharp(rgba, { raw: { width, height, channels: 4 } })
      .png()
      .toBuffer();
    const normalized = await normalizePngMask(png, width, height);
    const raw = await rawMask(normalized);
    expect(raw.data[target]).toBe(255);
    expect(raw.data[0]).toBe(0);
  });

  it('rejects dimension mismatches and non-PNG masks', async () => {
    const png = await makePng(64, 64);
    await expect(normalizePngMask(png, 100, 80)).rejects.toMatchObject({
      code: 'mask_dimension_mismatch',
    });
    await expect(normalizePngMask(Buffer.from('nope'), 100, 80)).rejects.toMatchObject({
      code: 'invalid_mask',
    });
  });
});

describe('expandForOutpaint', () => {
  it('expands to the requested aspect ratio and marks the border', async () => {
    const sourceBuffer = await makePng(128, 96);
    const expanded = await expandForOutpaint(
      { buffer: sourceBuffer, mime: 'image/png', width: 128, height: 96 },
      '16:9',
    );
    expect(expanded.info.height).toBe(96);
    expect(expanded.info.width).toBeGreaterThan(128);
    expect(expanded.info.width % 8).toBe(0);
    const raw = await rawMask(expanded.mask.buffer);
    expect(raw.data[0]).toBe(255);
    const centerY = Math.floor(96 / 2);
    const centerX = Math.floor(expanded.info.width / 2);
    expect(raw.data[centerY * expanded.info.width + centerX]).toBe(0);
  });

  it('expands 25% when the aspect ratio matches', async () => {
    const sourceBuffer = await makePng(128, 96);
    const expanded = await expandForOutpaint(
      { buffer: sourceBuffer, mime: 'image/png', width: 128, height: 96 },
      'auto',
    );
    expect(expanded.info.width).toBe(160);
    expect(expanded.info.height).toBe(120);
  });
});

describe('prepareImageEditRequest', () => {
  it('validates the operation, prompt, size, quality, count and seed', async () => {
    const png = await makePng();
    await expect(prepareImageEditRequest(null)).rejects.toMatchObject({ status: 400 });
    await expect(
      prepareImageEditRequest({ operation: 'explode', image: dataUrl(png) }),
    ).rejects.toMatchObject({ code: 'unsupported_operation' });
    await expect(
      prepareImageEditRequest({ operation: 'inpaint', image: dataUrl(png) }),
    ).rejects.toMatchObject({ code: 'prompt_required' });
    await expect(
      prepareImageEditRequest({ operation: 'variation', image: dataUrl(png), size: '5:1' }),
    ).rejects.toMatchObject({ code: 'invalid_size' });
    await expect(
      prepareImageEditRequest({ operation: 'variation', image: dataUrl(png), quality: 'ultra' }),
    ).rejects.toMatchObject({ code: 'invalid_quality' });
    await expect(
      prepareImageEditRequest({ operation: 'variation', image: dataUrl(png), count: 9 }),
    ).rejects.toMatchObject({ code: 'invalid_count' });
    await expect(
      prepareImageEditRequest({ operation: 'variation', image: dataUrl(png), seed: -1 }),
    ).rejects.toMatchObject({ code: 'invalid_seed' });
    await expect(prepareImageEditRequest({ operation: 'variation' })).rejects.toMatchObject({
      code: 'image_required',
    });
  });

  it('accepts raw base64, applies defaults and builds the effective prompt', async () => {
    const png = await makePng();
    const request = await prepareImageEditRequest({
      operation: 'variation',
      image: png.toString('base64'),
      count: 2,
    });
    expect(request.source.width).toBe(128);
    expect(request.count).toBe(2);
    expect(request.size).toBe('auto');
    expect(request.quality).toBe('auto');
    expect(request.effectivePrompt).toContain('variation');
    expect(request.mask).toBeUndefined();
  });

  it('requires a mask for inpainting and rasterises brush metadata', async () => {
    const png = await makePng();
    await expect(
      prepareImageEditRequest({ operation: 'inpaint', prompt: 'add a hat', image: dataUrl(png) }),
    ).rejects.toMatchObject({ code: 'mask_required' });
    const request = await prepareImageEditRequest({
      operation: 'inpaint',
      prompt: 'add a hat',
      image: dataUrl(png),
      maskStrokes: [{ tool: 'brush', size: 0.2, points: [{ x: 0.5, y: 0.5 }] }],
    });
    expect(request.mask).toMatchObject({ mime: 'image/png', width: 128, height: 96 });
    expect(request.effectivePrompt).toContain('add a hat');
    expect(request.effectivePrompt).toContain('masked region');
  });

  it('normalises PNG data URL masks', async () => {
    const png = await makePng(128, 96);
    const rgba = Buffer.alloc(128 * 96 * 4);
    rgba[(10 * 128 + 10) * 4 + 3] = 255;
    const maskPng = await sharp(rgba, { raw: { width: 128, height: 96, channels: 4 } })
      .png()
      .toBuffer();
    const request = await prepareImageEditRequest({
      operation: 'remove_object',
      prompt: 'remove the sign',
      image: dataUrl(png),
      mask: dataUrl(maskPng),
    });
    expect(request.mask?.width).toBe(128);
    const raw = await rawMask(request.mask!.buffer);
    expect(raw.data[10 * 128 + 10]).toBe(255);
  });

  it('loads an existing generated image by id and enforces ownership via the loader', async () => {
    const png = await makePng();
    const loadGeneratedImage = jest.fn().mockResolvedValue({ buffer: png, mime: 'image/png' });
    const request = await prepareImageEditRequest(
      { operation: 'upscale', imageId: 'file-1' },
      { loadGeneratedImage },
    );
    expect(loadGeneratedImage).toHaveBeenCalledWith('file-1');
    expect(request.sourceFileId).toBe('file-1');

    await expect(
      prepareImageEditRequest(
        { operation: 'upscale', imageId: 'missing' },
        { loadGeneratedImage: jest.fn().mockResolvedValue(null) },
      ),
    ).rejects.toMatchObject({ status: 404, code: 'image_not_found' });
  });

  it('rejects unsupported and undersized images', async () => {
    await expect(
      prepareImageEditRequest({ operation: 'variation', image: 'data:image/gif;base64,AAAA' }),
    ).rejects.toMatchObject({ code: 'unsupported_image' });
    const tiny = await makePng(32, 32);
    await expect(
      prepareImageEditRequest({ operation: 'variation', image: dataUrl(tiny) }),
    ).rejects.toMatchObject({ code: 'invalid_image_dimensions' });
  });

  it('builds outpaint requests with an expanded source and border mask', async () => {
    const png = await makePng(128, 96);
    const request = await prepareImageEditRequest({
      operation: 'outpaint',
      image: dataUrl(png),
      size: '16:9',
    });
    expect(request.source.width).toBeGreaterThan(128);
    expect(request.mask).toMatchObject({ width: request.source.width, height: 96 });
  });
});

describe('buildEditPrompt', () => {
  it('appends operation guidance without double punctuation', () => {
    expect(buildEditPrompt('inpaint', 'Add a red hat.', { hasMask: true })).toBe(
      'Add a red hat. Apply this edit only inside the masked region and keep the rest of the image unchanged.',
    );
    expect(buildEditPrompt('remove_object', 'Remove the lamp', { hasMask: true })).toContain(
      'from the masked region',
    );
  });
});

describe('provider adapters', () => {
  const source = async (): Promise<PreparedImageEdit> => {
    const png = await makePng(128, 96);
    const mask = await rasterizeMaskStrokes(
      normalizeMaskStrokes([{ tool: 'brush', size: 0.4, points: [{ x: 0.5, y: 0.5 }] }]),
      128,
      96,
    );
    return {
      operation: 'inpaint',
      prompt: 'add a hat',
      effectivePrompt: 'add a hat. Edit only the masked region.',
      size: '1:1',
      quality: 'high',
      count: 2,
      seed: 7,
      source: { buffer: png, mime: 'image/png', width: 128, height: 96 },
      mask: { buffer: mask, mime: 'image/png', width: 128, height: 96 },
    };
  };

  it('sends multipart edits to OpenAI with an inverted alpha mask', async () => {
    const png = await makePng(128, 96);
    const fetchImpl = jest.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          data: [{ b64_json: png.toString('base64'), revised_prompt: 'a hat added' }],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );
    const provider = createOpenAIEditProvider({ apiKey: 'sk-test', fetchImpl });
    const result = await provider.edit({ request: await source(), count: 2 });
    expect(result.model).toBe('gpt-image-1');
    expect(result.images).toHaveLength(1);
    expect(result.images[0].mime).toBe('image/png');
    expect(result.images[0].revisedPrompt).toBe('a hat added');
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.openai.com/v1/images/edits');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer sk-test');
    const form = init.body as FormData;
    expect(form.get('model')).toBe('gpt-image-1');
    expect(form.get('n')).toBe('2');
    expect(form.get('size')).toBe('1024x1024');
    expect(form.get('quality')).toBe('high');
    expect(form.get('prompt')).toContain('add a hat');
    expect(form.get('image[]')).toBeTruthy();
    const maskBlob = form.get('mask') as Blob;
    expect(maskBlob).toBeTruthy();
    const maskRaw = await sharp(Buffer.from(await maskBlob.arrayBuffer()))
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const center = (48 * 128 + 64) * 4;
    expect(maskRaw.data[center + 3]).toBe(0);
    expect(maskRaw.data[0 + 3]).toBe(255);
  });

  it('maps provider failures to a 502 ImageEditError', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(new Response('bad things', { status: 400 }));
    const provider = createOpenAIEditProvider({ apiKey: 'sk-test', fetchImpl });
    await expect(provider.edit({ request: await source(), count: 1 })).rejects.toMatchObject({
      status: 502,
      code: 'provider_failed',
    });
  });

  it('calls Gemini with the source, mask and aspect ratio', async () => {
    const png = await makePng(128, 96);
    const generateContent = jest.fn().mockResolvedValue({
      candidates: [
        {
          content: {
            parts: [
              { thought: true, inlineData: { mimeType: 'image/png', data: 'ignored' } },
              { inlineData: { mimeType: 'image/png', data: png.toString('base64') } },
            ],
          },
        },
      ],
    });
    const provider = createGeminiEditProvider({
      apiKey: 'gm-test',
      model: 'gemini-2.5-flash-image',
      client: { generateContent },
    });
    const request = { ...(await source()), size: '16:9' as const };
    const result = await provider.edit({ request, count: 2 });
    expect(result.images).toHaveLength(2);
    expect(generateContent).toHaveBeenCalledTimes(2);
    const params = generateContent.mock.calls[0][0] as {
      model: string;
      contents: Array<{ parts: Array<{ text?: string; inlineData?: { mimeType: string } }> }>;
      config: { imageConfig?: { aspectRatio?: string }; seed?: number };
    };
    expect(params.model).toBe('gemini-2.5-flash-image');
    const inlineParts = params.contents[0].parts.filter((part) => part.inlineData);
    expect(inlineParts).toHaveLength(2);
    expect(params.config.imageConfig?.aspectRatio).toBe('16:9');
    expect(params.config.seed).toBe(7);
  });

  it('fails when Gemini returns no image', async () => {
    const provider = createGeminiEditProvider({
      apiKey: 'gm-test',
      client: { generateContent: jest.fn().mockResolvedValue({ candidates: [] }) },
    });
    await expect(provider.edit({ request: await source(), count: 1 })).rejects.toMatchObject({
      status: 502,
      code: 'provider_failed',
    });
  });
});

describe('provider configuration', () => {
  it('returns null and reports unconfigured when no usable key exists', () => {
    expect(isImageEditConfigured({})).toBe(false);
    expect(createImageEditProviderFromEnv({})).toBeNull();
    expect(
      createImageEditProviderFromEnv({
        OPENAI_API_KEY: 'user_provided',
        GOOGLE_KEY: 'user_provided',
      }),
    ).toBeNull();
  });

  it('prefers OpenAI, falls back to Gemini and honours an explicit provider', () => {
    expect(
      createImageEditProviderFromEnv({ OPENAI_API_KEY: 'sk-1', GEMINI_API_KEY: 'gm-1' })?.id,
    ).toBe('openai');
    expect(createImageEditProviderFromEnv({ GEMINI_API_KEY: 'gm-1' })?.id).toBe('gemini');
    expect(
      createImageEditProviderFromEnv({
        IMAGE_EDIT_PROVIDER: 'gemini',
        OPENAI_API_KEY: 'sk-1',
        GEMINI_API_KEY: 'gm-1',
      })?.id,
    ).toBe('gemini');
    expect(
      createImageEditProviderFromEnv({
        IMAGE_EDIT_PROVIDER: 'gemini',
        OPENAI_API_KEY: 'sk-1',
      }),
    ).toBeNull();
    expect(
      createImageEditProviderFromEnv({ IMAGE_GEN_OAI_API_KEY: 'sk-image', OPENAI_API_KEY: 'x' })
        ?.id,
    ).toBe('openai');
  });
});

describe('editImage', () => {
  it('collects provider images with seed and revised prompt metadata', async () => {
    const png = await makePng(128, 96);
    const request = await prepareImageEditRequest({
      operation: 'variation',
      image: dataUrl(png),
      count: 1,
      seed: 42,
    });
    const provider: ImageEditProvider = {
      id: 'openai',
      edit: jest.fn().mockResolvedValue({
        model: 'gpt-image-1',
        revisedPrompt: 'revised',
        images: [{ buffer: png, mime: 'image/png' }],
      }),
    };
    const result = await editImage(request, { provider });
    expect(result.images).toHaveLength(1);
    expect(result.images[0]).toMatchObject({
      mime: 'image/png',
      width: 128,
      height: 96,
      seed: 42,
      revisedPrompt: 'revised',
    });
    expect(result).toMatchObject({ model: 'gpt-image-1', provider: 'openai' });
  });

  it('rejects when the provider returns no images or throws', async () => {
    const png = await makePng();
    const request = await prepareImageEditRequest({ operation: 'variation', image: dataUrl(png) });
    const empty: ImageEditProvider = {
      id: 'openai',
      edit: jest.fn().mockResolvedValue({ model: 'm', images: [] }),
    };
    await expect(editImage(request, { provider: empty })).rejects.toMatchObject({
      status: 502,
      code: 'provider_failed',
    });
    const failing: ImageEditProvider = {
      id: 'openai',
      edit: jest.fn().mockRejectedValue(new Error('network down')),
    };
    await expect(editImage(request, { provider: failing })).rejects.toMatchObject({
      status: 502,
      code: 'provider_failed',
    });
  });
});

describe('createGeneratedImageLoader', () => {
  it('resolves an owned file inside the images root and rejects traversal', async () => {
    const getFiles = jest
      .fn()
      .mockResolvedValue([
        { file_id: 'f1', filename: 'abc.png', filepath: '/images/u1/abc.png', type: 'image/png' },
      ]);
    const loader = createGeneratedImageLoader({
      getFiles,
      imagesRoot: 'C:\\nonexistent-images-root',
    });
    await expect(loader('u1', 'f1')).resolves.toBeNull();
    expect(getFiles).toHaveBeenCalledWith(
      { user: 'u1', file_id: 'f1' },
      null,
      expect.objectContaining({ file_id: 1 }),
    );

    getFiles.mockResolvedValue([{ file_id: 'f1', filename: '../secret.png', type: 'image/png' }]);
    const traversalLoader = createGeneratedImageLoader({
      getFiles,
      imagesRoot: 'C:\\nonexistent-images-root',
    });
    await expect(traversalLoader('u1', 'f1')).resolves.toBeNull();
  });
});
