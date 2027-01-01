import { describe, expect, it } from '@jest/globals';
import type { WorkflowExecutionContext, WorkflowStep } from './types';
import { createLocalWorkflowExecutor } from './localExecutor';

function makeContext(
  step: Pick<WorkflowStep, 'id' | 'type' | 'input'>,
  variables: Record<string, unknown> = {},
): WorkflowExecutionContext {
  return {
    runId: 'run-1',
    workflowId: 'wf-1',
    userId: 'user-1',
    step: { ...step, id: step.id } as WorkflowStep,
    steps: {},
    variables,
    attempt: 1,
    signal: new AbortController().signal,
  };
}

const okFetch =
  (body: unknown, status = 200, contentType = 'application/json') =>
  async () =>
    ({
      ok: status >= 200 && status < 300,
      status,
      statusText: 'X',
      headers: { get: (k: string) => (k.toLowerCase() === 'content-type' ? contentType : null) },
      text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
    }) as unknown as Response;

describe('createLocalWorkflowExecutor', () => {
  it('runs http steps and parses JSON responses', async () => {
    const executor = createLocalWorkflowExecutor({
      fetchImpl: okFetch({ answer: 42 }) as unknown as typeof fetch,
    });
    const result = await executor.execute(
      makeContext({ id: 'fetch', type: 'http', input: { url: 'https://x.test/api' } }),
    );
    expect(result.status).toBe('succeeded');
    expect(result.output).toEqual({ answer: 42 });
  });

  it('fails http steps on non-2xx with the status code', async () => {
    const executor = createLocalWorkflowExecutor({
      fetchImpl: okFetch('nope', 503, 'text/plain') as unknown as typeof fetch,
    });
    const result = await executor.execute(
      makeContext({ id: 'fetch', type: 'http', input: { url: 'https://x.test/api' } }),
    );
    expect(result.status).toBe('failed');
    expect(result.error).toContain('503');
  });

  it('rejects non-http urls', async () => {
    const executor = createLocalWorkflowExecutor({
      fetchImpl: okFetch({}) as unknown as typeof fetch,
    });
    const result = await executor.execute(
      makeContext({ id: 'fetch', type: 'http', input: { url: 'file:///etc/passwd' } }),
    );
    expect(result.status).toBe('failed');
    expect(result.error).toContain('http(s)');
  });

  it('merges transform set into variables and emits the result', async () => {
    const executor = createLocalWorkflowExecutor();
    const variables: Record<string, unknown> = { count: 1 };
    const result = await executor.execute(
      makeContext(
        { id: 't', type: 'transform', input: { set: { flag: true }, result: { done: true } } },
        variables,
      ),
    );
    expect(result.status).toBe('succeeded');
    expect(result.output).toEqual({ done: true });
    expect(variables.flag).toBe(true);
  });

  it('branches then/else by comparing a variable', async () => {
    const executor = createLocalWorkflowExecutor();
    const then = await executor.execute(
      makeContext(
        { id: 'b', type: 'branch', input: { variable: 'flag', equals: true } },
        { flag: true },
      ),
    );
    expect(then.branch).toBe('then');
    const els = await executor.execute(
      makeContext(
        { id: 'b', type: 'branch', input: { variable: 'flag', equals: true } },
        { flag: false },
      ),
    );
    expect(els.branch).toBe('else');
  });

  it('runs the built-in calculator tool with arithmetic precedence', async () => {
    const executor = createLocalWorkflowExecutor();
    const result = await executor.execute(
      makeContext({
        id: 'calc',
        type: 'tool',
        input: { name: 'calculator', args: { expression: '2 + 3 * (4.5 - 1) % 5 / 2' } },
      }),
    );
    expect(result.status).toBe('succeeded');
    expect(result.output).toBe(2 + ((3 * (4.5 - 1)) % 5) / 2);
  });

  it('fails calculator tool on invalid expressions', async () => {
    const executor = createLocalWorkflowExecutor();
    for (const expression of ['1 +', 'alert(1)', '1 / 0', '(1 + 2', '']) {
      const result = await executor.execute(
        makeContext({
          id: 'calc',
          type: 'tool',
          input: { name: 'calculator', args: { expression } },
        }),
      );
      expect(result.status).toBe('failed');
      expect(result.error).toBeTruthy();
    }
  });

  it('runs the built-in http_request tool with method, headers and JSON body', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fetchImpl = (async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      return {
        ok: true,
        status: 200,
        statusText: 'OK',
        headers: {
          get: (k: string) => (k.toLowerCase() === 'content-type' ? 'application/json' : null),
        },
        text: async () => JSON.stringify({ ok: true }),
      } as unknown as Response;
    }) as unknown as typeof fetch;
    const executor = createLocalWorkflowExecutor({ fetchImpl });
    const result = await executor.execute(
      makeContext({
        id: 'req',
        type: 'tool',
        input: {
          name: 'http_request',
          args: {
            url: 'https://x.test/hook',
            method: 'post',
            headers: { 'x-test': '1' },
            body: { hello: 'world' },
          },
        },
      }),
    );
    expect(result.status).toBe('succeeded');
    expect(result.output).toEqual({ ok: true });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://x.test/hook');
    expect(calls[0].init?.method).toBe('POST');
    expect(calls[0].init?.headers).toEqual({ 'x-test': '1' });
    expect(calls[0].init?.body).toBe(JSON.stringify({ hello: 'world' }));
  });

  it('fails http_request tool on non-2xx responses and invalid urls', async () => {
    const executor = createLocalWorkflowExecutor({
      fetchImpl: okFetch('nope', 502, 'text/plain') as unknown as typeof fetch,
    });
    const failed = await executor.execute(
      makeContext({
        id: 'req',
        type: 'tool',
        input: { name: 'http_request', args: { url: 'https://x.test/hook' } },
      }),
    );
    expect(failed.status).toBe('failed');
    expect(failed.error).toContain('502');

    const invalid = await executor.execute(
      makeContext({
        id: 'req',
        type: 'tool',
        input: { name: 'http_request', args: { url: 'file:///etc/passwd' } },
      }),
    );
    expect(invalid.status).toBe('failed');
    expect(invalid.error).toContain('http(s)');
  });

  it('extracts values from data or JSON text with json_extract', async () => {
    const executor = createLocalWorkflowExecutor();
    const fromData = await executor.execute(
      makeContext({
        id: 'j',
        type: 'tool',
        input: {
          name: 'json_extract',
          args: { data: { user: { items: [{ name: 'Ada' }] } }, path: 'user.items[0].name' },
        },
      }),
    );
    expect(fromData.status).toBe('succeeded');
    expect(fromData.output).toBe('Ada');

    const fromText = await executor.execute(
      makeContext({
        id: 'j',
        type: 'tool',
        input: {
          name: 'json_extract',
          args: { text: '{"a":{"b":[10,20]}}', path: '$.a.b[1]' },
        },
      }),
    );
    expect(fromText.status).toBe('succeeded');
    expect(fromText.output).toBe(20);

    const invalid = await executor.execute(
      makeContext({
        id: 'j',
        type: 'tool',
        input: { name: 'json_extract', args: { text: '{', path: 'a' } },
      }),
    );
    expect(invalid.status).toBe('failed');
    expect(invalid.error).toContain('parse JSON');

    const missing = await executor.execute(
      makeContext({
        id: 'j',
        type: 'tool',
        input: { name: 'json_extract', args: { data: {} } },
      }),
    );
    expect(missing.status).toBe('failed');
    expect(missing.error).toContain('"path"');
  });

  it('formats dates with date_format', async () => {
    const executor = createLocalWorkflowExecutor();
    const iso = await executor.execute(
      makeContext({
        id: 'd',
        type: 'tool',
        input: { name: 'date_format', args: { date: '2024-01-02T03:04:05.000Z' } },
      }),
    );
    expect(iso.status).toBe('succeeded');
    expect(iso.output).toBe('2024-01-02T03:04:05.000Z');

    const custom = await executor.execute(
      makeContext({
        id: 'd',
        type: 'tool',
        input: {
          name: 'date_format',
          args: { date: '2024-01-02T03:04:05.000Z', format: 'YYYY-MM-DD HH:mm:ss' },
        },
      }),
    );
    expect(custom.status).toBe('succeeded');
    expect(custom.output).toBe('2024-01-02 03:04:05');

    const invalid = await executor.execute(
      makeContext({
        id: 'd',
        type: 'tool',
        input: { name: 'date_format', args: { date: 'not-a-date' } },
      }),
    );
    expect(invalid.status).toBe('failed');
    expect(invalid.error).toContain('invalid date');
  });

  it('runs the built-in template tool with variables', async () => {
    const executor = createLocalWorkflowExecutor();
    const result = await executor.execute(
      makeContext(
        {
          id: 't',
          type: 'tool',
          input: { name: 'template', args: { template: 'Hi {{name}}!' } },
        },
        { name: 'Ada' },
      ),
    );
    expect(result.status).toBe('succeeded');
    expect(result.output).toBe('Hi Ada!');
  });

  it('fails tool steps with unknown or missing names', async () => {
    const executor = createLocalWorkflowExecutor();
    const unknown = await executor.execute(
      makeContext({ id: 't', type: 'tool', input: { name: 'nope' } }),
    );
    expect(unknown.status).toBe('failed');
    expect(unknown.error).toContain('Unknown tool "nope"');

    const missing = await executor.execute(makeContext({ id: 't', type: 'tool', input: {} }));
    expect(missing.status).toBe('failed');
    expect(missing.error).toContain('"name"');
  });

  it('runs the built-in template custom handler with variables', async () => {
    const executor = createLocalWorkflowExecutor();
    const result = await executor.execute(
      makeContext(
        {
          id: 'c',
          type: 'custom',
          input: { handler: 'template', input: { template: 'Hi {{name}}, {{missing}}!' } },
        },
        { name: 'Ada' },
      ),
    );
    expect(result.status).toBe('succeeded');
    expect(result.output).toBe('Hi Ada, !');
  });

  it('fails custom steps with unknown or missing handlers', async () => {
    const executor = createLocalWorkflowExecutor();
    const unknown = await executor.execute(
      makeContext({ id: 'c', type: 'custom', input: { handler: 'nope' } }),
    );
    expect(unknown.status).toBe('failed');
    expect(unknown.error).toContain('Unknown custom handler "nope"');

    const missing = await executor.execute(makeContext({ id: 'c', type: 'custom', input: {} }));
    expect(missing.status).toBe('failed');
    expect(missing.error).toContain('"handler"');
  });

  it('uses injected tools and custom handlers, overriding built-ins', async () => {
    const executor = createLocalWorkflowExecutor({
      tools: {
        calculator: (input) => `overridden:${JSON.stringify(input)}`,
        echo: (input, ctx) => ({ input, user: ctx.userId }),
      },
      customHandlers: {
        template: () => 'overridden',
        upper: (input) => String(input).toUpperCase(),
      },
    });
    const calc = await executor.execute(
      makeContext({
        id: 't',
        type: 'tool',
        input: { name: 'calculator', input: { expression: '1+1' } },
      }),
    );
    expect(calc.status).toBe('succeeded');
    expect(calc.output).toBe('overridden:{"expression":"1+1"}');

    const echo = await executor.execute(
      makeContext({ id: 't', type: 'tool', input: { name: 'echo', args: 'hi' } }),
    );
    expect(echo.output).toEqual({ input: 'hi', user: 'user-1' });

    const template = await executor.execute(
      makeContext({
        id: 'c',
        type: 'custom',
        input: { handler: 'template', input: { template: 'x' } },
      }),
    );
    expect(template.output).toBe('overridden');

    const upper = await executor.execute(
      makeContext({ id: 'c', type: 'custom', input: { handler: 'upper', args: 'abc' } }),
    );
    expect(upper.output).toBe('ABC');
  });

  it('runs workflow-defined http tools with interpolation and arg scope', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fetchImpl = (async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      return {
        ok: true,
        status: 200,
        statusText: 'OK',
        headers: {
          get: (k: string) => (k.toLowerCase() === 'content-type' ? 'application/json' : null),
        },
        text: async () => JSON.stringify({ echoed: true }),
      } as unknown as Response;
    }) as unknown as typeof fetch;
    const executor = createLocalWorkflowExecutor({ fetchImpl });
    const context: WorkflowExecutionContext = {
      ...makeContext(
        {
          id: 't',
          type: 'tool',
          input: { name: 'notify', args: { channel: 'ops' } },
        },
        { baseUrl: 'https://x.test', user: { id: 'u-7' } },
      ),
      tools: [
        {
          name: 'notify',
          type: 'http',
          url: '{{baseUrl}}/channels/{{channel}}',
          method: 'post',
          headers: { Authorization: 'Bearer {{token}}', 'x-user': '{{user.id}}' },
          body: { channel: '{{channel}}', text: 'Hi {{user.id}}' },
        },
      ],
    };
    const result = await executor.execute(context);
    expect(result.status).toBe('succeeded');
    expect(result.output).toEqual({ echoed: true });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://x.test/channels/ops');
    expect(calls[0].init?.method).toBe('POST');
    expect(calls[0].init?.headers).toEqual({ Authorization: 'Bearer ', 'x-user': 'u-7' });
    expect(calls[0].init?.body).toBe(JSON.stringify({ channel: 'ops', text: 'Hi u-7' }));
  });

  it('fails workflow-defined http tools on non-2xx and invalid interpolated urls', async () => {
    const executor = createLocalWorkflowExecutor({
      fetchImpl: okFetch('nope', 500, 'text/plain') as unknown as typeof fetch,
    });
    const failed = await executor.execute({
      ...makeContext({ id: 't', type: 'tool', input: { name: 'bad' } }),
      tools: [{ name: 'bad', type: 'http', url: 'https://x.test/fail' }],
    });
    expect(failed.status).toBe('failed');
    expect(failed.error).toContain('500');

    const invalid = await executor.execute({
      ...makeContext({ id: 't', type: 'tool', input: { name: 'scheme' } }, { base: 'file:///etc' }),
      tools: [{ name: 'scheme', type: 'http', url: '{{base}}/passwd' }],
    });
    expect(invalid.status).toBe('failed');
    expect(invalid.error).toContain('http(s)');
  });

  it('resolves injected tools before workflow tools before built-ins', async () => {
    const workflowTool = { name: 'calculator', type: 'http' as const, url: 'https://x.test/calc' };
    const workflowExecutor = createLocalWorkflowExecutor({
      fetchImpl: okFetch({ source: 'workflow' }) as unknown as typeof fetch,
    });
    const fromWorkflow = await workflowExecutor.execute({
      ...makeContext({
        id: 't',
        type: 'tool',
        input: { name: 'calculator', args: { expression: '1+1' } },
      }),
      tools: [workflowTool],
    });
    expect(fromWorkflow.status).toBe('succeeded');
    expect(fromWorkflow.output).toEqual({ source: 'workflow' });

    const injectedExecutor = createLocalWorkflowExecutor({
      tools: { calculator: () => 'injected' },
      fetchImpl: okFetch({ source: 'workflow' }) as unknown as typeof fetch,
    });
    const fromInjected = await injectedExecutor.execute({
      ...makeContext({ id: 't', type: 'tool', input: { name: 'calculator' } }),
      tools: [workflowTool],
    });
    expect(fromInjected.output).toBe('injected');
  });

  it('calls the injected mcpTool seam for workflow-defined mcp tools', async () => {
    const calls: unknown[] = [];
    const executor = createLocalWorkflowExecutor({
      mcpTool: (call) => {
        calls.push(call);
        return { ok: call.server, args: call.args };
      },
    });
    const context: WorkflowExecutionContext = {
      ...makeContext({ id: 't', type: 'tool', input: { name: 'search', args: { q: 'x' } } }),
      tools: [
        {
          name: 'search',
          type: 'mcp',
          server: 'docs',
          tool: 'find',
          args: { limit: 3, q: 'default' },
        },
      ],
    };
    const result = await executor.execute(context);
    expect(result.status).toBe('succeeded');
    expect(result.output).toEqual({ ok: 'docs', args: { limit: 3, q: 'x' } });
    expect(calls).toEqual([{ server: 'docs', tool: 'find', args: { limit: 3, q: 'x' } }]);

    const noRuntime = await createLocalWorkflowExecutor().execute(context);
    expect(noRuntime.status).toBe('failed');
    expect(noRuntime.error).toContain('MCP runtime handler');
  });

  it('turns handler throws into failed step results', async () => {
    const executor = createLocalWorkflowExecutor({
      tools: {
        boom: () => {
          throw new Error('tool exploded');
        },
      },
      customHandlers: { boom: () => Promise.reject(new Error('handler exploded')) },
    });
    const toolResult = await executor.execute(
      makeContext({ id: 't', type: 'tool', input: { name: 'boom' } }),
    );
    expect(toolResult.status).toBe('failed');
    expect(toolResult.error).toBe('tool exploded');

    const customResult = await executor.execute(
      makeContext({ id: 'c', type: 'custom', input: { handler: 'boom' } }),
    );
    expect(customResult.status).toBe('failed');
    expect(customResult.error).toBe('handler exploded');
  });

  it('blocks SSRF targets (private IPs, localhost, credentials, redirects) for http steps and tools', async () => {
    let called = 0;
    const fetchMock = async () => {
      called += 1;
      return okFetch({ secret: true })();
    };
    const executor = createLocalWorkflowExecutor({
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    for (const url of [
      'http://127.0.0.1/admin',
      'http://169.254.169.254/latest/meta-data',
      'http://[::1]/',
      'http://localhost:8080/',
      'http://user:pass@example.com/',
    ]) {
      const result = await executor.execute(
        makeContext({ id: 'fetch', type: 'http', input: { url } }),
      );
      expect(result.status).toBe('failed');
      expect(result.error).toContain('blocked URL');
    }
    expect(called).toBe(0);

    const redirectExecutor = createLocalWorkflowExecutor({
      fetchImpl: (async () =>
        ({
          ok: false,
          status: 302,
          statusText: 'Found',
          type: 'basic',
          headers: { get: () => null },
          text: async () => '',
        }) as unknown as Response) as unknown as typeof fetch,
    });
    const redirected = await redirectExecutor.execute(
      makeContext({ id: 'fetch', type: 'http', input: { url: 'https://example.com/start' } }),
    );
    expect(redirected.status).toBe('failed');
    expect(redirected.error).toContain('blocked redirect');

    const toolContext = makeContext(
      {
        id: 'tool',
        type: 'tool',
        input: { name: 'custom_http', args: { path: '/x' } },
      },
      { base: 'https://example.com' },
    );
    toolContext.tools = [
      {
        name: 'custom_http',
        type: 'http',
        url: 'http://10.0.0.5/{{path}}',
        method: 'GET',
      },
    ];
    const toolResult = await executor.execute(toolContext);
    expect(toolResult.status).toBe('failed');
    expect(toolResult.error).toContain('blocked URL');
    expect(called).toBe(0);
  });
});
