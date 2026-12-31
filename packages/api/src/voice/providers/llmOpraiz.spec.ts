import { streamChat } from './llmOpraiz';

function chunkResponse(chunks: string[]) {
  let index = 0;
  return {
    ok: true,
    status: 200,
    body: {
      getReader: () => ({
        read: async () => {
          if (index >= chunks.length) {
            return { done: true, value: undefined };
          }
          const value = new TextEncoder().encode(chunks[index]);
          index += 1;
          return { done: false, value };
        },
      }),
    },
  };
}

const baseOpts = {
  baseUrl: 'https://llm.example/v1',
  apiKey: 'key',
  model: 'model',
  messages: [{ role: 'user' as const, content: 'hi' }],
  onDelta: () => {},
};

describe('streamChat liveness', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('streams deltas and returns the full reply', async () => {
    global.fetch = jest.fn(async () =>
      chunkResponse([
        'data: {"choices":[{"delta":{"content":"Hello "}}]}\n',
        'data: {"choices":[{"delta":{"content":"there."}}]}\n',
      ]),
    ) as unknown as typeof fetch;
    const deltas: string[] = [];
    const full = await streamChat({ ...baseOpts, onDelta: (d) => deltas.push(d) });
    expect(deltas).toEqual(['Hello ', 'there.']);
    expect(full).toBe('Hello there.');
  });

  it('resolves with partial text when the caller aborts mid-stream', async () => {
    const controller = new AbortController();
    let reads = 0;
    global.fetch = jest.fn(async (_url, init) => ({
      ok: true,
      status: 200,
      body: {
        getReader: () => ({
          read: async () => {
            reads += 1;
            if (reads === 1) {
              return {
                done: false,
                value: new TextEncoder().encode(
                  'data: {"choices":[{"delta":{"content":"Partial"}}]}\n',
                ),
              };
            }
            return new Promise((_, reject) => {
              const signal = (init as RequestInit).signal as AbortSignal;
              if (signal.aborted) {
                reject(new Error('aborted'));
                return;
              }
              signal.addEventListener('abort', () => reject(new Error('aborted')));
            });
          },
        }),
      },
    })) as unknown as typeof fetch;

    const full = await streamChat({
      ...baseOpts,
      signal: controller.signal,
      onDelta: () => controller.abort(),
    });
    expect(full).toBe('Partial');
  });

  it('throws a clean timeout error with partial text when the stream stalls', async () => {
    let reads = 0;
    global.fetch = jest.fn(async (_url, init) => ({
      ok: true,
      status: 200,
      body: {
        getReader: () => ({
          read: async () => {
            reads += 1;
            if (reads === 1) {
              return {
                done: false,
                value: new TextEncoder().encode(
                  'data: {"choices":[{"delta":{"content":"Half"}}]}\n',
                ),
              };
            }
            return new Promise((_, reject) => {
              const signal = (init as RequestInit).signal as AbortSignal;
              signal.addEventListener('abort', () => reject(new Error('aborted')));
            });
          },
        }),
      },
    })) as unknown as typeof fetch;

    await expect(streamChat({ ...baseOpts, timeoutMs: 15 })).rejects.toMatchObject({
      code: 'timeout',
      partial: 'Half',
    });
  });

  it('throws clean http and network errors', async () => {
    global.fetch = jest.fn(async () => ({ ok: false, status: 503 })) as unknown as typeof fetch;
    await expect(streamChat(baseOpts)).rejects.toMatchObject({ code: 'http', status: 503 });

    global.fetch = jest.fn(async () => {
      throw new Error('ECONNREFUSED');
    }) as unknown as typeof fetch;
    await expect(streamChat(baseOpts)).rejects.toMatchObject({ code: 'network' });
  });

  it('sends tool definitions and assembles streamed tool call deltas', async () => {
    const captured: { body?: Record<string, unknown> } = {};
    global.fetch = jest.fn(async (_url, init) => {
      captured.body = JSON.parse(String((init as RequestInit).body));
      return chunkResponse([
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call-1","function":{"name":"task_list","arguments":"{\\"lim"}}]}}]}\n',
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"it\\":2}"}}]}}]}\n',
        'data: {"choices":[{"delta":{"content":"Checking."}}]}\n',
      ]);
    }) as unknown as typeof fetch;
    const calls: unknown[] = [];
    const full = await streamChat({
      ...baseOpts,
      tools: [
        {
          type: 'function',
          function: {
            name: 'task_list',
            description: 'List tasks',
            parameters: { type: 'object' },
          },
        },
      ],
      onToolCalls: (c) => calls.push(...c),
    });
    expect(full).toBe('Checking.');
    expect(captured.body?.tools).toEqual([
      {
        type: 'function',
        function: { name: 'task_list', description: 'List tasks', parameters: { type: 'object' } },
      },
    ]);
    expect(calls).toEqual([
      {
        id: 'call-1',
        type: 'function',
        function: { name: 'task_list', arguments: '{"limit":2}' },
      },
    ]);
  });

  it('omits tools from the request when none are supplied', async () => {
    const captured: { body?: Record<string, unknown> } = {};
    global.fetch = jest.fn(async (_url, init) => {
      captured.body = JSON.parse(String((init as RequestInit).body));
      return chunkResponse(['data: {"choices":[{"delta":{"content":"Hi"}}]}\n']);
    }) as unknown as typeof fetch;
    await streamChat(baseOpts);
    expect(captured.body).toBeDefined();
    expect(captured.body?.tools).toBeUndefined();
  });

  it('returns empty on a pre-aborted fetch and times out a hanging fetch', async () => {
    global.fetch = jest.fn(async (_url, init) => {
      const signal = (init as RequestInit).signal as AbortSignal;
      if (signal.aborted) {
        throw new Error('aborted');
      }
      return new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(new Error('aborted')));
      });
    }) as unknown as typeof fetch;

    const controller = new AbortController();
    controller.abort();
    await expect(streamChat({ ...baseOpts, signal: controller.signal })).resolves.toBe('');

    await expect(streamChat({ ...baseOpts, timeoutMs: 15 })).rejects.toMatchObject({
      code: 'timeout',
    });
  });
});
