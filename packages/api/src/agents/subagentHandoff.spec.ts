import {
  buildSubagentHandoff,
  collectSubagentHandoffTargets,
  createSubagentHandoffHook,
  SubagentHandoffError,
  SUBAGENT_HANDOFF_LIMITS,
} from './subagentHandoff';

describe('buildSubagentHandoff', () => {
  const from = { id: 'agent-parent', name: 'Planner' };
  const to = { id: 'agent-child', name: 'Researcher' };

  it('renders a deterministic bounded handoff prompt with structured fields', () => {
    const handoff = buildSubagentHandoff({
      from,
      to,
      task: '  Find the top three vendors.  ',
      context: 'Focus on India.\r\nCompare pricing.',
      constraints: ['Cite sources', '  ', 'Keep it under 200 words'],
      expectedOutput: 'A ranked list with links',
      attachments: ['brief.pdf', 'budget.xlsx'],
      conversationId: 'conv-1',
      parentMessageId: 'msg-1',
    });

    expect(handoff).toMatchObject({
      version: 1,
      fromAgentId: 'agent-parent',
      toAgentId: 'agent-child',
      conversationId: 'conv-1',
      parentMessageId: 'msg-1',
      task: 'Find the top three vendors.',
      context: 'Focus on India.\nCompare pricing.',
      constraints: ['Cite sources', 'Keep it under 200 words'],
      expectedOutput: 'A ranked list with links',
      attachments: ['brief.pdf', 'budget.xlsx'],
      truncated: false,
    });
    expect(handoff.prompt).toBe(
      [
        'You are receiving a delegated task from Planner.',
        '',
        'Task:',
        'Find the top three vendors.',
        '',
        'Context:',
        'Focus on India.\nCompare pricing.',
        '',
        'Constraints:',
        '- Cite sources',
        '- Keep it under 200 words',
        '',
        'Expected output:',
        'A ranked list with links',
        '',
        'Attachments:',
        '- brief.pdf',
        '- budget.xlsx',
      ].join('\n'),
    );
    expect(buildSubagentHandoff({ from, to, task: 'Find the top three vendors.' }).prompt).not.toBe(
      handoff.prompt,
    );
  });

  it('is deterministic for identical inputs and omits empty optional sections', () => {
    const input = { from, to, task: 'Summarize the thread' };
    const first = buildSubagentHandoff(input);
    const second = buildSubagentHandoff(input);
    expect(first).toEqual(second);
    expect(first.prompt).toBe(
      [
        'You are receiving a delegated task from Planner.',
        '',
        'Task:',
        'Summarize the thread',
      ].join('\n'),
    );
    expect(first.context).toBe('');
    expect(first.constraints).toEqual([]);
    expect(first.attachments).toEqual([]);
    expect(first.conversationId).toBeNull();
  });

  it('falls back to description or id for endpoint display names', () => {
    const handoff = buildSubagentHandoff({
      from: { id: 'parent' },
      to: { id: 'child', description: 'Data analyst' },
      task: 'Chart the numbers',
    });
    expect(handoff.prompt).toContain('delegated task from parent.');
    expect(
      buildSubagentHandoff({ from: { id: 'p', description: 'Lead' }, to, task: 'x' }).prompt,
    ).toContain('delegated task from Lead.');
  });

  it('clips oversized fields, caps list lengths, and flags truncation', () => {
    const handoff = buildSubagentHandoff({
      from,
      to,
      task: 'a'.repeat(SUBAGENT_HANDOFF_LIMITS.maxTaskChars + 50),
      context: 'b'.repeat(SUBAGENT_HANDOFF_LIMITS.maxContextChars + 50),
      constraints: Array.from(
        { length: SUBAGENT_HANDOFF_LIMITS.maxConstraints + 3 },
        (_, i) => `c${i}`,
      ),
      attachments: Array.from(
        { length: SUBAGENT_HANDOFF_LIMITS.maxAttachments + 2 },
        (_, i) => `f${i}`,
      ),
      expectedOutput: 'd'.repeat(SUBAGENT_HANDOFF_LIMITS.maxExpectedOutputChars + 10),
    });

    expect(handoff.truncated).toBe(true);
    expect(handoff.task.length).toBe(SUBAGENT_HANDOFF_LIMITS.maxTaskChars);
    expect(handoff.task.endsWith('…')).toBe(true);
    expect(handoff.context.length).toBe(SUBAGENT_HANDOFF_LIMITS.maxContextChars);
    expect(handoff.expectedOutput.length).toBe(SUBAGENT_HANDOFF_LIMITS.maxExpectedOutputChars);
    expect(handoff.constraints).toHaveLength(SUBAGENT_HANDOFF_LIMITS.maxConstraints);
    expect(handoff.attachments).toHaveLength(SUBAGENT_HANDOFF_LIMITS.maxAttachments);
  });

  it('rejects missing agent ids or empty task text', () => {
    expect(() => buildSubagentHandoff({ from: { id: '' }, to, task: 'x' })).toThrow(
      SubagentHandoffError,
    );
    expect(() => buildSubagentHandoff({ from, to: { id: '  ' }, task: 'x' })).toThrow(
      /target agent id/,
    );
    expect(() => buildSubagentHandoff({ from, to, task: '   ' })).toThrow(/non-empty task/);
    try {
      buildSubagentHandoff({ from, to, task: '' });
    } catch (error) {
      expect(error).toMatchObject({ code: 'INVALID_HANDOFF' });
    }
  });
});

describe('createSubagentHandoffHook', () => {
  const signal = new AbortController().signal;
  const targets = collectSubagentHandoffTargets([
    { type: 'researcher', name: 'Researcher', description: 'Finds sources' },
    {
      type: 'analyst',
      name: 'Analyst',
      description: 'Analyzes data',
      subagentConfigs: [{ type: 'nested-child', name: 'Nested', description: 'Nested work' }],
    },
  ]);

  it('collects nested subagent descriptors keyed by type', () => {
    expect(targets.get('researcher')).toEqual({
      id: 'researcher',
      name: 'Researcher',
      description: 'Finds sources',
    });
    expect(targets.get('nested-child')?.name).toBe('Nested');
  });

  it('rewrites the subagent description into a structured handoff prompt', async () => {
    const hook = createSubagentHandoffHook(targets, {
      from: { id: 'planner', name: 'Planner' },
    });
    const result = await hook(
      {
        hook_event_name: 'PreToolUse',
        runId: 'run-1',
        threadId: 'conv-1',
        executingAgentId: 'planner',
        toolName: 'subagent',
        toolInput: {
          subagent_type: 'researcher',
          description: 'Find three sources on topic X.',
        },
        toolUseId: 'call-1',
      },
      signal,
    );
    expect(result.updatedInput).toMatchObject({
      subagent_type: 'researcher',
      description: buildSubagentHandoff({
        from: { id: 'planner', name: 'Planner' },
        to: { id: 'researcher', name: 'Researcher', description: 'Finds sources' },
        task: 'Find three sources on topic X.',
        conversationId: 'conv-1',
        parentMessageId: 'call-1',
      }).prompt,
    });
  });

  it('ignores other tools, unknown targets, empty tasks and already-wrapped prompts', async () => {
    const hook = createSubagentHandoffHook(targets, {
      from: (agentId) => ({ id: agentId ?? 'parent', name: 'Lead' }),
    });
    const base = {
      hook_event_name: 'PreToolUse' as const,
      runId: 'run-1',
      executingAgentId: 'lead',
      toolUseId: 'call-1',
    };
    expect(await hook({ ...base, toolName: 'bash', toolInput: {} }, signal)).toEqual({});
    expect(
      await hook(
        {
          ...base,
          toolName: 'subagent',
          toolInput: { subagent_type: 'missing', description: 'x' },
        },
        signal,
      ),
    ).toEqual({});
    expect(
      await hook(
        {
          ...base,
          toolName: 'subagent',
          toolInput: { subagent_type: 'researcher', description: '   ' },
        },
        signal,
      ),
    ).toEqual({});
    expect(
      await hook(
        {
          ...base,
          toolName: 'subagent',
          toolInput: {
            subagent_type: 'researcher',
            description: 'You are receiving a delegated task from Lead.\n\nTask:\nx',
          },
        },
        signal,
      ),
    ).toEqual({});
  });

  it('accepts a plain record of descriptors and resolves source by executing agent id', async () => {
    const hook = createSubagentHandoffHook({
      researcher: { id: 'researcher', name: 'Researcher' },
    });
    const result = await hook(
      {
        hook_event_name: 'PreToolUse',
        runId: 'run-1',
        executingAgentId: 'agent-parent',
        toolName: 'subagent',
        toolInput: { subagent_type: 'researcher', description: 'Do the thing' },
        toolUseId: 'call-2',
      },
      signal,
    );
    expect(result.updatedInput?.description).toContain('delegated task from agent-parent.');
  });
});
