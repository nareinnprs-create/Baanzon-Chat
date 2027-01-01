import type { EvalInvokerDeps, EvalModelDbMethods } from './invoker';
import type { ServerRequest } from '~/types';
import { createEvalInvokers } from './invoker';

function makeDb(agent: Record<string, unknown>): EvalModelDbMethods {
  return {
    getUserKey: jest.fn(),
    getUserKeyValues: jest.fn(),
    getAgent: jest.fn().mockResolvedValue(agent),
    getWorkflow: jest.fn().mockResolvedValue(null),
    getWorkflowRun: jest.fn().mockResolvedValue(null),
  } as unknown as EvalModelDbMethods;
}

function makeDeps(overrides: Partial<EvalInvokerDeps> = {}): EvalInvokerDeps {
  return {
    req: { config: {}, user: { id: 'user-1' }, body: {} } as unknown as ServerRequest,
    db: makeDb({ provider: 'openAI', model: 'gpt-4o', instructions: 'Be terse' }),
    startDetachedRun: jest.fn(),
    newRunId: jest.fn((workflowId: string) => `run-${workflowId}`),
    env: {},
    agentTimeoutMs: 1000,
    ...overrides,
  };
}

describe('createEvalInvokers - traces and capabilities', () => {
  it('returns tool trace steps only when includeTrace is requested', async () => {
    const db = makeDb({
      provider: 'openAI',
      model: 'gpt-4o',
      instructions: 'Use tools',
      tools: ['calculator'],
    });
    const execute = jest.fn().mockResolvedValue('42');
    const loadAgentTools = jest.fn().mockResolvedValue({
      tools: [{ name: 'calculator' }],
      execute,
    });
    const invoke = jest
      .fn()
      .mockResolvedValueOnce({
        content: '',
        tool_calls: [{ id: 'call-1', name: 'calculator', args: { expression: '6*7' } }],
      })
      .mockResolvedValueOnce({ content: '42' });
    const buildModel = jest.fn().mockResolvedValue({ run: { invoke } });
    const invokers = createEvalInvokers(makeDeps({ db, buildModel, loadAgentTools }));

    const plain = await invokers.invokeAgent({ agentId: 'agent-1', input: '6*7?' });
    expect(plain).toEqual({ output: '42' });

    const invoke2 = jest
      .fn()
      .mockResolvedValueOnce({
        content: '',
        tool_calls: [{ id: 'call-1', name: 'calculator', args: { expression: '6*7' } }],
      })
      .mockResolvedValueOnce({ content: '42' });
    const invokers2 = createEvalInvokers(
      makeDeps({
        db,
        buildModel: jest.fn().mockResolvedValue({ run: { invoke: invoke2 } }),
        loadAgentTools,
      }),
    );
    const traced = await invokers2.invokeAgent({
      agentId: 'agent-1',
      input: '6*7?',
      includeTrace: true,
    });
    expect(traced.output).toBe('42');
    expect(traced.steps).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: 'model', iteration: 0 }),
        expect.objectContaining({
          type: 'tool',
          name: 'calculator',
          args: { expression: '6*7' },
          result: '42',
          iteration: 0,
        }),
        expect.objectContaining({ type: 'model', iteration: 1 }),
      ]),
    );
    expect(typeof traced.steps?.[0].durationMs).toBe('number');
  });

  it('loads skills and memory context into system messages and traces', async () => {
    const db = makeDb({
      provider: 'openAI',
      model: 'gpt-4o',
      instructions: 'Be terse',
      skills: ['code-review'],
      memory: true,
    });
    const invoke = jest.fn().mockResolvedValue({ content: 'done' });
    const buildModel = jest.fn().mockResolvedValue({ run: { invoke } });
    const loadAgentSkills = jest
      .fn()
      .mockResolvedValue([{ name: 'code-review', instructions: 'Check edge cases.' }]);
    const loadAgentMemories = jest.fn().mockResolvedValue([{ content: 'Prefers TypeScript.' }]);
    const invokers = createEvalInvokers(
      makeDeps({ db, buildModel, loadAgentSkills, loadAgentMemories }),
    );

    const result = await invokers.invokeAgent({
      agentId: 'agent-1',
      input: 'review this',
      includeTrace: true,
    });
    expect(result.output).toBe('done');
    const [messages] = invoke.mock.calls[0];
    const contents = messages.map((message: { content: string }) => message.content);
    expect(contents).toContain('Skill: code-review\nCheck edge cases.');
    expect(contents).toContain('Memory:\nPrefers TypeScript.');
    expect(contents).toContain('Be terse');
    expect(result.steps).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: 'skill', name: 'code-review' }),
        expect.objectContaining({ type: 'memory', result: 'Prefers TypeScript.' }),
      ]),
    );
  });

  it('fails explicitly when skills or memory are configured but hooks are missing', async () => {
    const buildModel = jest.fn();
    const skillsInvokers = createEvalInvokers(
      makeDeps({
        db: makeDb({ provider: 'openAI', model: 'gpt-4o', skills: ['s1'] }),
        buildModel,
      }),
    );
    await expect(skillsInvokers.invokeAgent({ agentId: 'a', input: 'hi' })).rejects.toThrow(
      'configures skills but skill loading is not wired for evals',
    );

    const memoryInvokers = createEvalInvokers(
      makeDeps({
        db: makeDb({ provider: 'openAI', model: 'gpt-4o', memory: true }),
        buildModel,
      }),
    );
    await expect(memoryInvokers.invokeAgent({ agentId: 'a', input: 'hi' })).rejects.toThrow(
      'has memory enabled but memory loading is not wired for evals',
    );
    expect(buildModel).not.toHaveBeenCalled();
  });

  it('resolves HITL ask_user_question through the injected resolver', async () => {
    const db = makeDb({
      provider: 'openAI',
      model: 'gpt-4o',
      ask_user_question: true,
    });
    const invoke = jest
      .fn()
      .mockResolvedValueOnce({
        content: '',
        tool_calls: [{ id: 'ask-1', name: 'ask_user_question', args: { question: 'Which?' } }],
      })
      .mockResolvedValueOnce({ content: 'You chose A' });
    const resolveHitl = jest.fn().mockResolvedValue({ answer: 'A' });
    const invokers = createEvalInvokers(
      makeDeps({
        db,
        buildModel: jest.fn().mockResolvedValue({ run: { invoke } }),
        resolveHitl,
      }),
    );

    const result = await invokers.invokeAgent({
      agentId: 'agent-1',
      input: 'do it',
      includeTrace: true,
    });
    expect(result.output).toBe('You chose A');
    expect(resolveHitl).toHaveBeenCalledWith(
      expect.objectContaining({
        agentId: 'agent-1',
        toolName: 'ask_user_question',
        args: { question: 'Which?' },
      }),
    );
    expect(result.steps).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: 'hitl', name: 'ask_user_question', result: 'A' }),
      ]),
    );
  });

  it('fails explicitly when HITL is requested but no resolver is wired', async () => {
    const db = makeDb({
      provider: 'openAI',
      model: 'gpt-4o',
      ask_user_question: true,
    });
    const invoke = jest.fn().mockResolvedValue({
      content: '',
      tool_calls: [{ id: 'ask-1', name: 'ask_user_question', args: { question: 'Which?' } }],
    });
    const invokers = createEvalInvokers(
      makeDeps({ db, buildModel: jest.fn().mockResolvedValue({ run: { invoke } }) }),
    );
    await expect(invokers.invokeAgent({ agentId: 'agent-1', input: 'do it' })).rejects.toThrow(
      'requested human input via "ask_user_question" but HITL resolution is not wired for evals',
    );
  });

  it('runs background tool calls through the injected background hook', async () => {
    const db = makeDb({ provider: 'openAI', model: 'gpt-4o' });
    const invoke = jest
      .fn()
      .mockResolvedValueOnce({
        content: '',
        tool_calls: [{ id: 'bg-1', name: 'run_in_background', args: { task: 'index' } }],
      })
      .mockResolvedValueOnce({ content: 'queued' });
    const runBackgroundTask = jest.fn().mockResolvedValue({ taskId: 'bg-123', status: 'queued' });
    const invokers = createEvalInvokers(
      makeDeps({
        db,
        buildModel: jest.fn().mockResolvedValue({ run: { invoke } }),
        runBackgroundTask,
      }),
    );
    const result = await invokers.invokeAgent({
      agentId: 'agent-1',
      input: 'index it',
      includeTrace: true,
    });
    expect(result.output).toBe('queued');
    expect(runBackgroundTask).toHaveBeenCalledWith(
      expect.objectContaining({ agentId: 'agent-1', toolName: 'run_in_background' }),
    );
    expect(result.steps).toEqual(
      expect.arrayContaining([expect.objectContaining({ type: 'background' })]),
    );
  });

  it('routes run_in_background tool arguments through the injected background hook', async () => {
    const db = makeDb({ provider: 'openAI', model: 'gpt-4o', tools: ['slow_tool'] });
    const execute = jest.fn();
    const loadAgentTools = jest.fn().mockResolvedValue({
      tools: [{ name: 'slow_tool' }],
      execute,
    });
    const invoke = jest
      .fn()
      .mockResolvedValueOnce({
        content: '',
        tool_calls: [
          {
            id: 'bg-arg-1',
            name: 'slow_tool',
            args: { run_in_background: true, value: 1 },
          },
        ],
      })
      .mockResolvedValueOnce({ content: 'done' });
    const runBackgroundTask = jest.fn().mockResolvedValue('background result');
    const invokers = createEvalInvokers(
      makeDeps({
        db,
        buildModel: jest.fn().mockResolvedValue({ run: { invoke } }),
        loadAgentTools,
        runBackgroundTask,
      }),
    );
    const result = await invokers.invokeAgent({
      agentId: 'agent-1',
      input: 'run it',
      includeTrace: true,
    });
    expect(result.output).toBe('done');
    expect(runBackgroundTask).toHaveBeenCalledWith(
      expect.objectContaining({
        agentId: 'agent-1',
        toolName: 'slow_tool',
        args: { run_in_background: true, value: 1 },
      }),
    );
    expect(execute).not.toHaveBeenCalled();
    expect(result.steps).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'background',
          name: 'slow_tool',
          result: 'background result',
        }),
      ]),
    );
  });

  it('loads the full accessible skill catalog when skills are enabled without an allowlist', async () => {
    const db = makeDb({
      provider: 'openAI',
      model: 'gpt-4o',
      skills_enabled: true,
    });
    const invoke = jest.fn().mockResolvedValue({ content: 'done' });
    const loadAgentSkills = jest
      .fn()
      .mockResolvedValue([{ name: 'always', instructions: 'Use it.' }]);
    const invokers = createEvalInvokers(
      makeDeps({
        db,
        buildModel: jest.fn().mockResolvedValue({ run: { invoke } }),
        loadAgentSkills,
      }),
    );
    await expect(invokers.invokeAgent({ agentId: 'agent-1', input: 'hi' })).resolves.toEqual({
      output: 'done',
    });
    expect(loadAgentSkills).toHaveBeenCalledWith(expect.objectContaining({ agentId: 'agent-1' }));
  });

  it('routes subagent-capable agents through the graph transport and fails when unwired', async () => {
    const subagentAgent = {
      provider: 'openAI',
      model: 'gpt-4o',
      subagents: { enabled: true, agent_ids: ['helper'] },
    };
    const unwired = createEvalInvokers(makeDeps({ db: makeDb(subagentAgent) }));
    await expect(unwired.invokeAgent({ agentId: 'agent-1', input: 'hi' })).rejects.toThrow(
      'requires graph execution (subagents) but graph transport is not wired for evals',
    );

    const runAgentGraph = jest.fn().mockResolvedValue({
      output: 'graph answer',
      steps: [{ type: 'subagent', name: 'helper', result: 'ok' }],
    });
    const wired = createEvalInvokers(makeDeps({ db: makeDb(subagentAgent), runAgentGraph }));
    const result = await wired.invokeAgent({
      agentId: 'agent-1',
      input: 'hi',
      includeTrace: true,
    });
    expect(runAgentGraph).toHaveBeenCalledWith(
      expect.objectContaining({ agentId: 'agent-1', input: 'hi' }),
    );
    expect(result.output).toBe('graph answer');
    expect(result.steps).toEqual([{ type: 'subagent', name: 'helper', result: 'ok' }]);
  });
});
