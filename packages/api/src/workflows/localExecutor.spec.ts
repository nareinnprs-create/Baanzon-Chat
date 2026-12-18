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
});
