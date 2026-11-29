import {
  DEFAULT_IMAGE_SIZE,
  IMAGE_SIZES,
  buildImagePrompt,
  checkImagePrompt,
  normalizeImageRequest,
  pickGenerationChain,
} from './imageGeneration';

describe('normalizeImageRequest', () => {
  it('fills defaults and clamps the prompt', () => {
    const request = normalizeImageRequest({ prompt: '  a cat  ', size: 'huge', style: 'x' });
    expect(request.prompt).toBe('a cat');
    expect(request.size).toBe(DEFAULT_IMAGE_SIZE);
    expect(request.style).toBe('auto');
    expect(IMAGE_SIZES[request.size]).toEqual({ width: 1024, height: 1024 });
  });

  it('accepts a known size, style, seed and reference', () => {
    const reference = 'data:image/png;base64,iVBORw0KGgo=';
    const request = normalizeImageRequest({
      prompt: 'x',
      size: '16:9',
      style: 'anime',
      seed: '42',
      reference,
    });
    expect(request.size).toBe('16:9');
    expect(request.style).toBe('anime');
    expect(request.seed).toBe(42);
    expect(request.reference).toBe(reference);
  });

  it('rejects a non-image reference and a negative seed', () => {
    const request = normalizeImageRequest({
      prompt: 'x',
      seed: -3,
      reference: 'javascript:alert(1)',
    });
    expect(request.seed).toBeUndefined();
    expect(request.reference).toBeUndefined();
  });
});

describe('buildImagePrompt', () => {
  it('carries the style phrase and the negative prompt', () => {
    const prompt = buildImagePrompt(
      normalizeImageRequest({ prompt: 'a fox', style: 'photo', negativePrompt: 'blurry' }),
    );
    expect(prompt).toContain('a fox');
    expect(prompt).toContain('photorealistic');
    expect(prompt).toContain('Avoid: blurry.');
  });
});

describe('pickGenerationChain', () => {
  it('routes photographic prompts to the photographic model', () => {
    const chain = pickGenerationChain(
      normalizeImageRequest({ prompt: 'a portrait of a fisherman', style: 'photo' }),
    );
    expect(chain[0]).toBe('@cf/leonardo/lucid-origin');
  });

  it('starts with the edit-capable FLUX.2 when a reference image is present', () => {
    const chain = pickGenerationChain(
      normalizeImageRequest({
        prompt: 'make it watercolor',
        reference: 'data:image/jpeg;base64,/9j/4AAQ',
      }),
    );
    expect(chain[0]).toBe('@cf/black-forest-labs/flux-2-dev');
    expect(new Set(chain).size).toBe(chain.length);
  });
});

describe('checkImagePrompt', () => {
  const config = (body: unknown) => ({
    accountId: 'acct',
    token: 'tok',
    fetchImpl: jest.fn().mockResolvedValue(
      new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    ),
  });

  it('allows a safe verdict', async () => {
    await expect(
      checkImagePrompt('a cat', config({ result: { response: 'safe' } })),
    ).resolves.toEqual({ safe: true });
  });

  it('blocks an unsafe verdict and reports the category', async () => {
    const verdict = await checkImagePrompt(
      'a bad thing',
      config({ result: { response: 'unsafe\nS9' } }),
    );
    expect(verdict).toEqual({ safe: false, category: 'S9' });
  });

  it('fails open when the guard errors', async () => {
    const failing = {
      accountId: 'acct',
      token: 'tok',
      fetchImpl: jest.fn().mockRejectedValue(new Error('down')),
    };
    await expect(checkImagePrompt('a cat', failing)).resolves.toEqual({ safe: true });
  });
});
