import type { EvalInvokerDeps, EvalModelDbMethods } from './invoker';
import type { ServerRequest } from '~/types';
import {
  DEFAULT_EVAL_MAX_TOOL_ITERATIONS,
  DEFAULT_WORKFLOW_EVAL_TIMEOUT_MS,
  createEvalInvokers,
  parseEvalTimeoutMs,
} from './invoker';

function makeDb(overrides: Partial<EvalModelDbMethods> = {}): EvalModelDbMethods {
  return {
    getUserKey: jest.fn(),
    getUserKeyValues: jest.fn(),
    getAgent: jest.fn().mockResolvedValue(null),
    getWorkflow: jest.fn().mockResolvedValue(null),
    getWorkflowRun: jest.fn().mockResolvedValue(null),
    ...overrides,
  } as unknown as EvalModelDbMethods;
}

function makeDeps(overrides: Partial<EvalInvokerDeps> = {}): EvalInvokerDeps {
  return {
    req: { config: {}, user: { id: 'user-1' }, body: {} } as unknown as ServerRequest,
    db: makeDb(),
    startDetachedRun: jest.fn(),
    newRunId: jest.fn((workflowId: string) => `run-${workflowId}`),
    env: {},
    ...overrides,
  };
}

describe('parseEvalTimeoutMs', () => {
  it('uses positive numeric env values and falls back otherwise', () => {
    expect(parseEvalTimeoutMs('120000', 60000)).toBe(120000);
    expect(parseEvalTimeoutMs('0', 60000)).toBe(60000);
    expect(parseEvalTimeoutMs('-5', 60000)).toBe(60000);
    expect(parseEvalTimeoutMs('abc', 60000)).toBe(60000);
    expect(parseEvalTimeoutMs(undefined, 60000)).toBe(60000);
  });
});

describe('createEvalInvokers - agent', () => {
  it('resolves the agent provider/model and passes its instructions', async () => {
    const db = makeDb({
      getAgent: jest.fn().mockResolvedValue({
        provider: 'openAI',
        model: 'gpt-4o',
        instructions: 'Be terse',
      }),
    });
    const invoke = jest.fn().mockResolvedValue({ content: '4' });
    const buildModel = jest.fn().mockResolvedValue({ run: { invoke } });
    const invokers = createEvalInvokers(makeDeps({ db, buildModel }));

    await expect(
      invokers.invokeAgent({ agentId: 'agent-1', input: 'What is 2+2?' }),
    ).resolves.toEqual({ output: '4' });

    expect(db.getAgent).toHaveBeenCalledWith({ id: 'agent-1' });
    expect(buildModel).toHaveBeenCalledWith(
      expect.objectContaining({ endpoint: 'openAI', model: 'gpt-4o' }),
    );
    const [messages, config] = invoke.mock.calls[0];
    expect(messages).toHaveLength(2);
    expect(messages[0].content).toBe('Be terse');
    expect(messages[1].content).toBe('What is 2+2?');
    expect(config.signal).toBeDefined();
  });

  it('fails explicitly when the configured agent provider is unavailable', async () => {
    const db = makeDb({
      getAgent: jest.fn().mockResolvedValue({
        provider: 'missing-provider',
        model: 'some-model',
        instructions: 'Hi',
      }),
    });
    const buildModel = jest.fn().mockRejectedValue(new Error('Provider not supported'));
    const fetchImpl = jest.fn();
    const invokers = createEvalInvokers(
      makeDeps({ db, buildModel, fetchImpl: fetchImpl as unknown as typeof fetch }),
    );

    await expect(invokers.invokeAgent({ agentId: 'agent-1', input: 'hi' })).rejects.toThrow(
      'agent provider "missing-provider" is not available: Provider not supported',
    );
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('falls back to Cloudflare only when the agent has no provider configured', async () => {
    const db = makeDb({
      getAgent: jest.fn().mockResolvedValue({ instructions: 'Be terse' }),
    });
    const fetchImpl = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ choices: [{ message: { content: 'fallback answer' } }] }),
    });
    const invokers = createEvalInvokers(
      makeDeps({
        db,
        fetchImpl: fetchImpl as unknown as typeof fetch,
        env: { CF_ACCOUNT_ID: 'acct', CF_API_TOKEN: 'token', EVAL_MODEL: 'cf-model' },
      }),
    );

    await expect(invokers.invokeAgent({ agentId: 'agent-1', input: 'hi' })).resolves.toEqual({
      output: 'fallback answer',
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [, init] = fetchImpl.mock.calls[0];
    const body = JSON.parse(String(init.body));
    expect(body.model).toBe('cf-model');
    expect(body.messages).toEqual([
      { role: 'system', content: 'Be terse' },
      { role: 'user', content: 'hi' },
    ]);
  });

  it('errors when no provider is configured and Cloudflare credentials are missing', async () => {
    const db = makeDb({
      getAgent: jest.fn().mockResolvedValue({ instructions: '' }),
    });
    const invokers = createEvalInvokers(makeDeps({ db, env: {} }));

    await expect(invokers.invokeAgent({ agentId: 'agent-1', input: 'hi' })).rejects.toThrow(
      'CF_ACCOUNT_ID / CF_API_TOKEN missing',
    );
  });

  it('errors when the agent is not found', async () => {
    const invokers = createEvalInvokers(makeDeps());
    await expect(invokers.invokeAgent({ agentId: 'missing', input: 'hi' })).rejects.toThrow(
      'agent not found: missing',
    );
  });

  it('loads tools, executes a model tool call, and returns the final answer', async () => {
    const db = makeDb({
      getAgent: jest.fn().mockResolvedValue({
        provider: 'openAI',
        model: 'gpt-4o',
        instructions: 'Use tools when needed',
        tools: ['calculator'],
      }),
    });
    const execute = jest.fn().mockResolvedValue('42');
    const dispose = jest.fn();
    const loadAgentTools = jest.fn().mockResolvedValue({
      tools: [{ name: 'calculator' }],
      execute,
      dispose,
    });
    const invoke = jest
      .fn()
      .mockResolvedValueOnce({
        content: '',
        tool_calls: [{ id: 'call-1', name: 'calculator', args: { expression: '6*7' } }],
      })
      .mockResolvedValueOnce({ content: 'The answer is 42' });
    const buildModel = jest.fn().mockResolvedValue({ run: { invoke } });
    const invokers = createEvalInvokers(makeDeps({ db, buildModel, loadAgentTools }));

    await expect(
      invokers.invokeAgent({ agentId: 'agent-1', input: 'What is 6*7?' }),
    ).resolves.toEqual({ output: 'The answer is 42' });

    expect(loadAgentTools).toHaveBeenCalledWith(
      expect.objectContaining({
        agentId: 'agent-1',
        provider: 'openAI',
        model: 'gpt-4o',
        agent: expect.objectContaining({ tools: ['calculator'] }),
      }),
    );
    expect(buildModel).toHaveBeenCalledWith(
      expect.objectContaining({
        endpoint: 'openAI',
        model: 'gpt-4o',
        tools: [{ name: 'calculator' }],
      }),
    );
    expect(invoke).toHaveBeenCalledTimes(2);
    expect(execute).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'call-1',
        name: 'calculator',
        args: { expression: '6*7' },
        signal: expect.any(AbortSignal),
      }),
    );

    const [firstMessages] = invoke.mock.calls[0];
    expect(firstMessages[0].content).toBe('Use tools when needed');
    expect(firstMessages[1].content).toBe('What is 6*7?');

    const [secondMessages] = invoke.mock.calls[1];
    expect(secondMessages).toHaveLength(4);
    expect(secondMessages[2].tool_calls).toEqual([
      { id: 'call-1', name: 'calculator', args: { expression: '6*7' } },
    ]);
    expect(secondMessages[3].content).toBe('42');
    expect(secondMessages[3].tool_call_id).toBe('call-1');
    expect(secondMessages[3].name).toBe('calculator');
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it('defaults the tool iteration cap to 5', () => {
    expect(DEFAULT_EVAL_MAX_TOOL_ITERATIONS).toBe(5);
  });

  it('fails when the agent configures tools but no tool loader is wired', async () => {
    const db = makeDb({
      getAgent: jest.fn().mockResolvedValue({
        provider: 'openAI',
        model: 'gpt-4o',
        tools: ['calculator'],
      }),
    });
    const buildModel = jest.fn();
    const invokers = createEvalInvokers(makeDeps({ db, buildModel }));

    await expect(invokers.invokeAgent({ agentId: 'agent-1', input: 'hi' })).rejects.toThrow(
      'agent agent-1 is configured with tools but tool execution is not wired for evals',
    );
    expect(buildModel).not.toHaveBeenCalled();
  });

  it('fails when the agent tools cannot be loaded', async () => {
    const db = makeDb({
      getAgent: jest.fn().mockResolvedValue({
        provider: 'openAI',
        model: 'gpt-4o',
        tools: ['calculator'],
      }),
    });
    const loadAgentTools = jest.fn().mockResolvedValue(null);
    const buildModel = jest.fn();
    const invokers = createEvalInvokers(makeDeps({ db, buildModel, loadAgentTools }));

    await expect(invokers.invokeAgent({ agentId: 'agent-1', input: 'hi' })).rejects.toThrow(
      'agent agent-1 is configured with tools but none are available',
    );
    expect(buildModel).not.toHaveBeenCalled();
  });

  it('wraps tool loader failures clearly', async () => {
    const db = makeDb({
      getAgent: jest.fn().mockResolvedValue({
        provider: 'openAI',
        model: 'gpt-4o',
        tools: ['tool_mcp_server'],
      }),
    });
    const loadAgentTools = jest.fn().mockRejectedValue(new Error('MCP server offline'));
    const buildModel = jest.fn();
    const invokers = createEvalInvokers(makeDeps({ db, buildModel, loadAgentTools }));

    await expect(invokers.invokeAgent({ agentId: 'agent-1', input: 'hi' })).rejects.toThrow(
      'agent tools are not available for agent agent-1: MCP server offline',
    );
    expect(buildModel).not.toHaveBeenCalled();
  });

  it('fails explicitly when a tool-enabled agent provider cannot bind tools', async () => {
    const db = makeDb({
      getAgent: jest.fn().mockResolvedValue({
        provider: 'missing-provider',
        model: 'some-model',
        tools: ['calculator'],
      }),
    });
    const loadAgentTools = jest.fn().mockResolvedValue({
      tools: [{ name: 'calculator' }],
      execute: jest.fn(),
    });
    const buildModel = jest.fn().mockRejectedValue(new Error('Provider not supported'));
    const invokers = createEvalInvokers(makeDeps({ db, buildModel, loadAgentTools }));

    await expect(invokers.invokeAgent({ agentId: 'agent-1', input: 'hi' })).rejects.toThrow(
      'agent provider "missing-provider" is not available: Provider not supported',
    );
    expect(buildModel).toHaveBeenCalledWith(
      expect.objectContaining({ tools: [{ name: 'calculator' }] }),
    );
  });

  it('stops after the maximum tool iterations', async () => {
    const db = makeDb({
      getAgent: jest.fn().mockResolvedValue({
        provider: 'openAI',
        model: 'gpt-4o',
        tools: ['loop_tool'],
      }),
    });
    const execute = jest.fn().mockResolvedValue('again');
    const loadAgentTools = jest.fn().mockResolvedValue({
      tools: [{ name: 'loop_tool' }],
      execute,
    });
    const invoke = jest.fn().mockResolvedValue({
      content: '',
      tool_calls: [{ id: 'call-1', name: 'loop_tool', args: {} }],
    });
    const buildModel = jest.fn().mockResolvedValue({ run: { invoke } });
    const invokers = createEvalInvokers(
      makeDeps({ db, buildModel, loadAgentTools, maxToolIterations: 2 }),
    );

    await expect(invokers.invokeAgent({ agentId: 'agent-1', input: 'loop' })).rejects.toThrow(
      'agent exceeded maximum tool iterations (2)',
    );
    expect(invoke).toHaveBeenCalledTimes(3);
    expect(execute).toHaveBeenCalledTimes(2);
  });

  it('surfaces a tool error without faking a result', async () => {
    const db = makeDb({
      getAgent: jest.fn().mockResolvedValue({
        provider: 'openAI',
        model: 'gpt-4o',
        tools: ['calculator'],
      }),
    });
    const execute = jest.fn().mockRejectedValue(new Error('division by zero'));
    const loadAgentTools = jest.fn().mockResolvedValue({
      tools: [{ name: 'calculator' }],
      execute,
    });
    const invoke = jest.fn().mockResolvedValue({
      content: '',
      tool_calls: [{ id: 'call-1', name: 'calculator', args: { expression: '1/0' } }],
    });
    const buildModel = jest.fn().mockResolvedValue({ run: { invoke } });
    const invokers = createEvalInvokers(makeDeps({ db, buildModel, loadAgentTools }));

    await expect(invokers.invokeAgent({ agentId: 'agent-1', input: 'divide' })).rejects.toThrow(
      'agent tool "calculator" failed: division by zero',
    );
    expect(invoke).toHaveBeenCalledTimes(1);
  });

  it('rejects malformed tool call arguments without executing the tool', async () => {
    const db = makeDb({
      getAgent: jest.fn().mockResolvedValue({
        provider: 'openAI',
        model: 'gpt-4o',
        tools: ['calculator'],
      }),
    });
    const execute = jest.fn();
    const loadAgentTools = jest.fn().mockResolvedValue({
      tools: [{ name: 'calculator' }],
      execute,
    });
    const invoke = jest.fn().mockResolvedValue({
      content: '',
      tool_calls: [{ id: 'call-1', name: 'calculator', args: '{not-json' }],
    });
    const buildModel = jest.fn().mockResolvedValue({ run: { invoke } });
    const invokers = createEvalInvokers(makeDeps({ db, buildModel, loadAgentTools }));

    await expect(invokers.invokeAgent({ agentId: 'agent-1', input: 'hi' })).rejects.toThrow(
      'agent tool call "calculator" has invalid JSON arguments',
    );
    expect(execute).not.toHaveBeenCalled();
  });

  it('times out when the model invocation hangs', async () => {
    const db = makeDb({
      getAgent: jest.fn().mockResolvedValue({
        provider: 'openAI',
        model: 'gpt-4o',
      }),
    });
    const invoke = jest.fn().mockReturnValue(new Promise(() => {}));
    const buildModel = jest.fn().mockResolvedValue({ run: { invoke } });
    const invokers = createEvalInvokers(makeDeps({ db, buildModel, agentTimeoutMs: 20 }));

    await expect(invokers.invokeAgent({ agentId: 'agent-1', input: 'hi' })).rejects.toThrow(
      'agent eval timed out after 20ms',
    );
  });

  it('times out when a tool execution hangs', async () => {
    const db = makeDb({
      getAgent: jest.fn().mockResolvedValue({
        provider: 'openAI',
        model: 'gpt-4o',
        tools: ['slow_tool'],
      }),
    });
    const execute = jest.fn().mockReturnValue(new Promise(() => {}));
    const loadAgentTools = jest.fn().mockResolvedValue({
      tools: [{ name: 'slow_tool' }],
      execute,
    });
    const invoke = jest.fn().mockResolvedValue({
      content: '',
      tool_calls: [{ id: 'call-1', name: 'slow_tool', args: {} }],
    });
    const buildModel = jest.fn().mockResolvedValue({ run: { invoke } });
    const invokers = createEvalInvokers(
      makeDeps({ db, buildModel, loadAgentTools, agentTimeoutMs: 20 }),
    );

    await expect(invokers.invokeAgent({ agentId: 'agent-1', input: 'hi' })).rejects.toThrow(
      'agent eval timed out after 20ms',
    );
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it('fails when a tool-enabled agent has no provider configured', async () => {
    const db = makeDb({
      getAgent: jest.fn().mockResolvedValue({
        instructions: 'Be terse',
        tools: ['calculator'],
      }),
    });
    const fetchImpl = jest.fn();
    const invokers = createEvalInvokers(
      makeDeps({ db, fetchImpl: fetchImpl as unknown as typeof fetch }),
    );

    await expect(invokers.invokeAgent({ agentId: 'agent-1', input: 'hi' })).rejects.toThrow(
      'agent agent-1 is configured with tools but has no provider or model configured',
    );
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe('createEvalInvokers - workflow', () => {
  it('honors EVAL_WORKFLOW_TIMEOUT_MS when polling', async () => {
    let clock = 0;
    const sleep = jest.fn(async (ms: number) => {
      clock += ms;
    });
    const db = makeDb({
      getWorkflow: jest.fn().mockResolvedValue({ enabled: true, createdBy: 'user-1' }),
      getWorkflowRun: jest.fn().mockResolvedValue(null),
    });
    const startDetachedRun = jest.fn();
    const invokers = createEvalInvokers(
      makeDeps({
        db,
        startDetachedRun,
        env: { EVAL_WORKFLOW_TIMEOUT_MS: '1000' },
        pollIntervalMs: 400,
        now: () => clock,
        sleep,
      }),
    );

    await expect(invokers.invokeWorkflow({ workflowId: 'wf-1', input: 'go' })).rejects.toThrow(
      'workflow run timed out',
    );
    expect(startDetachedRun).toHaveBeenCalledTimes(1);
    expect(db.getWorkflowRun).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenCalledWith(400);
  });

  it('defaults the workflow timeout to 60s', () => {
    expect(DEFAULT_WORKFLOW_EVAL_TIMEOUT_MS).toBe(60000);
  });

  it('returns the workflow output variable when the run succeeds', async () => {
    const db = makeDb({
      getWorkflow: jest.fn().mockResolvedValue({ enabled: true, createdBy: 'user-1' }),
      getWorkflowRun: jest
        .fn()
        .mockResolvedValue({ status: 'succeeded', variables: { output: 'done' } }),
    });
    const invokers = createEvalInvokers(
      makeDeps({ db, sleep: jest.fn().mockResolvedValue(undefined) }),
    );

    await expect(invokers.invokeWorkflow({ workflowId: 'wf-1', input: 'go' })).resolves.toEqual({
      output: 'done',
    });
  });
});
