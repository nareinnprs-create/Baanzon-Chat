import { createMediaActionHandlers } from './media';

const ctx = { userId: 'user-1' };

describe('createMediaActionHandlers', () => {
  it('generates and persists an image via injected services', async () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    const generateImage = jest.fn().mockResolvedValue({
      buffer: png,
      model: '@cf/test/model',
      seed: 7,
    });
    const persistGeneratedImage = jest.fn().mockResolvedValue({
      fileId: 'file-1',
      filepath: '/images/user-1/file-1.png',
      bytes: png.length,
    });
    const handlers = createMediaActionHandlers({
      services: { generateImage, persistGeneratedImage },
    });

    const result = await handlers.image_generate(
      {
        action: 'generate',
        prompt: 'a fox in the snow',
        size: '16:9',
        style: 'photo',
        seed: 7,
        referenceImage: 'data:image/png;base64,iVBORw0KGgo=',
        conversationId: 'conv-1',
      },
      ctx,
    );

    expect(generateImage).toHaveBeenCalledTimes(1);
    expect(generateImage.mock.calls[0][0]).toMatchObject({
      prompt: 'a fox in the snow',
      size: '16:9',
      style: 'photo',
      seed: 7,
      reference: 'data:image/png;base64,iVBORw0KGgo=',
    });
    expect(persistGeneratedImage).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        buffer: png,
        mime: 'image/png',
        model: '@cf/test/model',
        conversationId: 'conv-1',
      }),
    );
    expect(result).toMatchObject({
      ok: true,
      title: 'Image generated',
      url: '/image-editor',
      data: {
        fileId: 'file-1',
        url: '/images/user-1/file-1.png',
        mime: 'image/png',
        model: '@cf/test/model',
        seed: 7,
      },
    });
    expect(result.summary).toContain('a fox in the snow');
  });

  it('returns NOT_CONFIGURED when no service or credentials are available', async () => {
    const handlers = createMediaActionHandlers({ env: {} });
    const result = await handlers.image_generate({ action: 'generate', prompt: 'a fox' }, ctx);

    expect(result).toEqual({
      ok: false,
      code: 'NOT_CONFIGURED',
      summary: 'Image generation is not configured on this deployment.',
    });
  });

  it('rejects empty prompts and unknown actions', async () => {
    const handlers = createMediaActionHandlers({
      services: { generateImage: jest.fn() },
    });
    await expect(
      handlers.image_generate({ action: 'generate', prompt: '   ' }, ctx),
    ).resolves.toMatchObject({ ok: false, code: 'VALIDATION' });
    await expect(
      handlers.image_generate({ action: 'delete', prompt: 'a fox' }, ctx),
    ).resolves.toEqual({ ok: false, code: 'VALIDATION', summary: 'Unknown action delete' });
  });

  it('starts a live voice session with a client action', async () => {
    const handlers = createMediaActionHandlers({});
    const result = await handlers.voice_realtime_actions(
      { action: 'start', topic: 'GST filing' },
      ctx,
    );

    expect(result).toMatchObject({
      ok: true,
      title: 'Live Voice',
      url: '/voice',
      data: { topic: 'GST filing' },
      clientAction: { type: 'openVoice', topic: 'GST filing' },
    });
    expect(result.summary).toContain('GST filing');
  });

  it('reports live voice configuration without leaking secrets', async () => {
    const configured = createMediaActionHandlers({
      env: { OPRAIZ_BASEURL: 'https://gateway.example/v1', OPRAIZ_API_KEY: 'secret-key' },
    });
    const configuredResult = await configured.voice_realtime_actions({ action: 'status' }, ctx);
    expect(configuredResult).toMatchObject({
      ok: true,
      url: '/voice',
      data: { configured: true, baseUrlConfigured: true, apiKeyConfigured: true, route: '/voice' },
    });
    expect(JSON.stringify(configuredResult)).not.toContain('secret-key');
    expect(JSON.stringify(configuredResult)).not.toContain('gateway.example');

    const missing = createMediaActionHandlers({ env: {} });
    await expect(missing.voice_realtime_actions({ action: 'status' }, ctx)).resolves.toMatchObject({
      ok: true,
      data: { configured: false, baseUrlConfigured: false, apiKeyConfigured: false },
    });
  });

  it('returns VALIDATION for unknown voice actions', async () => {
    const handlers = createMediaActionHandlers({});
    await expect(handlers.voice_realtime_actions({ action: 'hangup' }, ctx)).resolves.toEqual({
      ok: false,
      code: 'VALIDATION',
      summary: 'Unknown action hangup',
    });
  });
});
