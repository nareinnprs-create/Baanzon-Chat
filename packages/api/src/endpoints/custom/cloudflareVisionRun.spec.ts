import { attachCloudflareVisionRunFetch } from './cloudflareVisionRun';

const RED_PNG_DATA_URI =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const UNIVERSAL_BASE = 'https://api.cloudflare.com/client/v4/accounts/acct123/ai/v1';

const imageBody = (model = '@cf/meta/llama-3.2-11b-vision-instruct') =>
  JSON.stringify({
    model,
    stream: false,
    messages: [
      { role: 'system', content: 'You are helpful.' },
      {
        role: 'user',
        content: [
          { type: 'text', text: 'What color?' },
          { type: 'image_url', image_url: { url: RED_PNG_DATA_URI } },
        ],
      },
    ],
  });

const jsonResponse = (body: unknown): Response =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });

describe('attachCloudflareVisionRunFetch', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('leaves non-CF base URLs untouched', () => {
    const configOptions: Record<string, unknown> = { baseURL: 'https://example.com/v1' };
    attachCloudflareVisionRunFetch(configOptions);
    expect(configOptions.fetch).toBeUndefined();
  });

  it('attaches a fetch for CF universal endpoints', () => {
    const configOptions: Record<string, unknown> = { baseURL: UNIVERSAL_BASE };
    attachCloudflareVisionRunFetch(configOptions);
    expect(typeof configOptions.fetch).toBe('function');
  });

  it('passes requests without image parts straight through', async () => {
    const passthrough = jest.fn().mockResolvedValue(jsonResponse({ ok: true }));
    jest.spyOn(global, 'fetch').mockImplementation(passthrough);
    const configOptions: Record<string, unknown> = { baseURL: UNIVERSAL_BASE };
    attachCloudflareVisionRunFetch(configOptions);
    const fetchFn = configOptions.fetch as typeof fetch;
    const body = JSON.stringify({ model: '@cf/meta/llama-3.1-8b-instruct-fp8', messages: [] });
    await fetchFn(`${UNIVERSAL_BASE}/chat/completions`, { method: 'POST', body });
    expect(passthrough).toHaveBeenCalledWith(`${UNIVERSAL_BASE}/chat/completions`, {
      method: 'POST',
      body,
    });
  });

  it('rewrites image requests to /ai/run and translates the completion envelope', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(
      jsonResponse({
        result: {
          response: 'Red.',
          tool_calls: [],
          usage: { prompt_tokens: 1619, completion_tokens: 3, total_tokens: 1622 },
        },
        success: true,
      }),
    );
    const configOptions: Record<string, unknown> = { baseURL: UNIVERSAL_BASE };
    attachCloudflareVisionRunFetch(configOptions);
    const fetchFn = configOptions.fetch as typeof fetch;
    const res = await fetchFn(`${UNIVERSAL_BASE}/chat/completions`, {
      method: 'POST',
      body: imageBody(),
    });
    expect(global.fetch).toHaveBeenCalledWith(
      'https://api.cloudflare.com/client/v4/accounts/acct123/ai/run/@cf/meta/llama-3.2-11b-vision-instruct',
      expect.objectContaining({
        method: 'POST',
        body: expect.stringContaining('transcribe it exactly as written'),
      }),
    );
    const forwarded = JSON.parse(
      ((global.fetch as unknown as jest.Mock).mock.calls[0][1] as { body: string }).body,
    ) as { messages: Array<{ role: string; content: unknown }> };
    expect(forwarded.messages[0].role).toBe('system');
    expect(forwarded.messages[0].content).toContain('You are helpful.');
    expect(JSON.stringify(forwarded.messages)).toContain(RED_PNG_DATA_URI);
    const completion = await res.json();
    expect(completion.object).toBe('chat.completion');
    expect(completion.choices[0].message).toEqual({ role: 'assistant', content: 'Red.' });
    expect(completion.choices[0].finish_reason).toBe('stop');
    expect(completion.usage.total_tokens).toBe(1622);
  });

  it('translates run SSE chunks to OpenAI deltas and appends [DONE]', async () => {
    const sse = [
      'data: {"response":"","usage":{"prompt_tokens":1654,"completion_tokens":1}}',
      'data: {"response":"Blue","usage":{"prompt_tokens":0,"completion_tokens":5}}',
      'data: {"response":".","usage":{"prompt_tokens":0,"completion_tokens":6}}',
      '',
      '',
    ].join('\n');
    jest.spyOn(global, 'fetch').mockResolvedValue(
      new Response(sse, {
        status: 200,
        headers: { 'content-type': 'text/event-stream' },
      }),
    );
    const configOptions: Record<string, unknown> = { baseURL: UNIVERSAL_BASE };
    attachCloudflareVisionRunFetch(configOptions);
    const fetchFn = configOptions.fetch as typeof fetch;
    const body = imageBody();
    const res = await fetchFn(`${UNIVERSAL_BASE}/chat/completions`, {
      method: 'POST',
      body,
    });
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    const text = await res.text();
    const events = text
      .split('\n\n')
      .filter(Boolean)
      .map((line) => {
        const payload = line.slice(5).trim();
        return payload === '[DONE]' ? '[DONE]' : JSON.parse(payload);
      });
    expect(events.filter((e) => e !== '[DONE]')).toHaveLength(3);
    expect(events[0]).toMatchObject({
      object: 'chat.completion.chunk',
      choices: [{ index: 0, delta: { content: '' } }],
    });
    expect(events[1].choices[0].delta).toEqual({ content: 'Blue' });
    expect(events[1].usage.completion_tokens).toBe(5);
    expect(events[events.length - 1]).toBe('[DONE]');
  });

  it('translates the choices envelope used by scout and mistral', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(
      jsonResponse({
        result: {
          id: 'chatcmpl-1',
          object: 'chat.completion',
          choices: [
            {
              index: 0,
              message: { role: 'assistant', content: 'The image shows a red square.' },
              finish_reason: 'stop',
            },
          ],
        },
        success: true,
      }),
    );
    const configOptions: Record<string, unknown> = { baseURL: UNIVERSAL_BASE };
    attachCloudflareVisionRunFetch(configOptions);
    const fetchFn = configOptions.fetch as typeof fetch;
    const res = await fetchFn(`${UNIVERSAL_BASE}/chat/completions`, {
      method: 'POST',
      body: imageBody('@cf/meta/llama-4-scout-17b-16e-instruct'),
    });
    const completion = await res.json();
    expect(completion.choices[0].message.content).toBe('The image shows a red square.');
    expect(completion.choices[0].finish_reason).toBe('stop');
  });

  it('translates moondream cumulative chunks to deltas', async () => {
    const nl = String.fromCharCode(10);
    const line = (payload: unknown) => 'data: ' + JSON.stringify(payload);
    const sse = [
      line({ chunk: { answer: 'blue' } }),
      line({ chunk: { answer: 'blue sky' } }),
      '',
    ].join(nl);
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(
        new Response(sse, { status: 200, headers: { 'content-type': 'text/event-stream' } }),
      );
    const configOptions: Record<string, unknown> = { baseURL: UNIVERSAL_BASE };
    attachCloudflareVisionRunFetch(configOptions);
    const fetchFn = configOptions.fetch as typeof fetch;
    const res = await fetchFn(`${UNIVERSAL_BASE}/chat/completions`, {
      method: 'POST',
      body: imageBody('@cf/moondream/moondream3.1-9B-A2B'),
    });
    const text = await res.text();
    expect(text).toContain('"content":"blue"');
    expect(text).toContain('"content":" sky"');
  });

  it('passes provider errors through untranslated', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(
        new Response(JSON.stringify({ errors: [{ message: 'boom' }] }), { status: 500 }),
      );
    const configOptions: Record<string, unknown> = { baseURL: UNIVERSAL_BASE };
    attachCloudflareVisionRunFetch(configOptions);
    const fetchFn = configOptions.fetch as typeof fetch;
    const res = await fetchFn(`${UNIVERSAL_BASE}/chat/completions`, {
      method: 'POST',
      body: imageBody(),
    });
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.errors[0].message).toBe('boom');
  });

  it('sends moondream its native body', async () => {
    const run = jest.spyOn(global, 'fetch').mockResolvedValue(
      new Response('data: ' + JSON.stringify({ chunk: { answer: 'red' } }), {
        status: 200,
        headers: { 'content-type': 'text/event-stream' },
      }),
    );
    const configOptions: Record<string, unknown> = { baseURL: UNIVERSAL_BASE };
    attachCloudflareVisionRunFetch(configOptions);
    const fetchFn = configOptions.fetch as typeof fetch;
    await fetchFn(`${UNIVERSAL_BASE}/chat/completions`, {
      method: 'POST',
      body: imageBody('@cf/moondream/moondream3.1-9B-A2B'),
    });
    const [url, init] = run.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('/ai/run/@cf/moondream/moondream3.1-9B-A2B');
    const sent = JSON.parse(String(init.body)) as {
      image: string;
      question: string;
      stream: boolean;
    };
    expect(sent.image).toBe(RED_PNG_DATA_URI);
    expect(sent.question).toContain('What color?');
    expect(sent.question).toContain('transcribe it exactly as written');
    expect(sent.stream).toBe(true);
  });

  it('refuses an Indic transcription at moondream instead of returning garbage', async () => {
    const run = jest.spyOn(global, 'fetch');
    const configOptions: Record<string, unknown> = { baseURL: UNIVERSAL_BASE };
    attachCloudflareVisionRunFetch(configOptions);
    const fetchFn = configOptions.fetch as typeof fetch;
    const body = JSON.stringify({
      model: '@cf/moondream/moondream3.1-9B-A2B',
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: '\u092F\u0939 \u0915\u094D\u092F\u093E \u0932\u093F\u0916\u093E \u0939\u0948?',
            },
            { type: 'image_url', image_url: { url: RED_PNG_DATA_URI } },
          ],
        },
      ],
    });

    const res = await fetchFn(`${UNIVERSAL_BASE}/chat/completions`, { method: 'POST', body });

    expect(res.status).toBe(422);
    expect(run).not.toHaveBeenCalled();
  });

  it('drops image parts when the routed model is text-only', async () => {
    // Regression: a conversation keeps its images in the history, so a
    // follow-up routed to a text model was rewritten to
    // /ai/run/{text-model} and the provider answered 400 with no body.
    const passthrough = jest.fn().mockResolvedValue(jsonResponse({ ok: true }));
    jest.spyOn(global, 'fetch').mockImplementation(passthrough);
    const configOptions: Record<string, unknown> = { baseURL: UNIVERSAL_BASE };
    attachCloudflareVisionRunFetch(configOptions);
    const fetchFn = configOptions.fetch as typeof fetch;
    const body = imageBody('@cf/zai-org/glm-5.3');

    await fetchFn(`${UNIVERSAL_BASE}/chat/completions`, { method: 'POST', body });

    const [url, init] = passthrough.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${UNIVERSAL_BASE}/chat/completions`);
    const sent = JSON.parse(String(init.body));
    expect(sent.model).toBe('@cf/zai-org/glm-5.3');
    expect(JSON.stringify(sent.messages)).not.toContain('image_url');
    expect(sent.messages[1].content).toEqual([{ type: 'text', text: 'What color?' }]);
  });

  it('replaces an image-only message with a text note', async () => {
    const passthrough = jest.fn().mockResolvedValue(jsonResponse({ ok: true }));
    jest.spyOn(global, 'fetch').mockImplementation(passthrough);
    const configOptions: Record<string, unknown> = { baseURL: UNIVERSAL_BASE };
    attachCloudflareVisionRunFetch(configOptions);
    const fetchFn = configOptions.fetch as typeof fetch;
    const body = JSON.stringify({
      model: '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
      messages: [
        {
          role: 'user',
          content: [{ type: 'image_url', image_url: { url: RED_PNG_DATA_URI } }],
        },
      ],
    });

    await fetchFn(`${UNIVERSAL_BASE}/chat/completions`, { method: 'POST', body });

    const sent = JSON.parse(String((passthrough.mock.calls[0] as [string, RequestInit])[1].body));
    expect(sent.messages[0].content).toEqual([
      { type: 'text', text: '(image omitted: this model cannot read images)' },
    ]);
  });
});
