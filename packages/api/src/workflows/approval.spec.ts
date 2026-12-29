import type {
  CreateRunInput,
  StepResult,
  WorkflowEvent,
  WorkflowExecutionContext,
  WorkflowRunRecord,
  WorkflowRunTransition,
} from './types';
import { createWorkflowEngine, parseWorkflowDefinition } from './engine';

function makeRuns() {
  const transitions: WorkflowRunTransition[] = [];
  let record: WorkflowRunRecord = {
    runId: 'r1',
    workflowId: 'wf-1',
    userId: 'u1',
    state: 'queued',
    steps: {},
  };
  return {
    transitions,
    async createRun(input: CreateRunInput) {
      record = { ...record, ...input, state: 'queued' };
      return record;
    },
    async getRun() {
      return record;
    },
    async transition(input: WorkflowRunTransition) {
      transitions.push(input);
      record = { ...record, state: input.to };
      return record;
    },
    async recordStep() {
      return undefined;
    },
  };
}

function workflow(definition: Record<string, unknown>) {
  return {
    async getWorkflow() {
      return { id: 'wf-1', enabled: true, definition };
    },
  };
}

const ok = async (ctx: WorkflowExecutionContext): Promise<StepResult> => ({
  stepId: ctx.step.id,
  status: 'succeeded',
  output: { ran: ctx.step.id },
  attempts: ctx.attempt,
  startedAt: '2026-01-01T00:00:00.000Z',
  finishedAt: '2026-01-01T00:00:01.000Z',
  durationMs: 1000,
});

async function waitFor(predicate: () => boolean, timeoutMs = 1000): Promise<void> {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('waitFor timed out');
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

describe('workflow approval gate step', () => {
  it('accepts an approval step in the definition', () => {
    const parsed = parseWorkflowDefinition({
      steps: [
        { id: 'gate', type: 'approval', input: { prompt: 'Ship?' } },
        { id: 'after', type: 'transform' },
      ],
    });
    expect(parsed.steps[0]).toMatchObject({ id: 'gate', type: 'approval' });
  });

  it('pauses until approved, then continues to the next step', async () => {
    const runs = makeRuns();
    const events: WorkflowEvent[] = [];
    const started: string[] = [];
    const engine = createWorkflowEngine({
      workflows: workflow({
        steps: [
          { id: 'gate', type: 'approval', input: { prompt: 'Deploy?' } },
          { id: 'after', type: 'transform' },
        ],
      }),
      runs,
      executor: {
        execute: async (ctx) => {
          started.push(ctx.step.id);
          return ok(ctx);
        },
      },
      onEvent: (event) => events.push(event),
      clock: () => new Date('2026-01-01T00:00:00.000Z'),
    });

    const handle = engine.start({ runId: 'r1', workflowId: 'wf-1', userId: 'u1' });
    await waitFor(() => events.some((event) => event.type === 'run.approval_requested'));
    expect(events.find((event) => event.type === 'run.approval_requested')?.data).toMatchObject({
      stepId: 'gate',
      stepInput: { prompt: 'Deploy?' },
    });
    expect(handle.controller.isPaused()).toBe(false);
    expect(started).toEqual([]);
    expect(runs.transitions.map((t) => t.to)).toContain('paused');

    expect(handle.controller.approve?.()).toBe(true);
    const result = await handle.completion;
    expect(result.state).toBe('completed');
    expect(result.steps.gate).toMatchObject({
      status: 'succeeded',
      output: { approved: true, stepId: 'gate' },
    });
    expect(started).toEqual(['after']);
    expect(events.map((event) => event.type)).toEqual(
      expect.arrayContaining([
        'run.approval_requested',
        'run.approval_resolved',
        'run.resumed',
        'run.completed',
      ]),
    );
  });

  it('fails the run when rejected and carries the rejection reason', async () => {
    const runs = makeRuns();
    const events: WorkflowEvent[] = [];
    const engine = createWorkflowEngine({
      workflows: workflow({
        steps: [
          { id: 'gate', type: 'approval' },
          { id: 'after', type: 'transform' },
        ],
      }),
      runs,
      executor: { execute: ok },
      onEvent: (event) => events.push(event),
      clock: () => new Date('2026-01-01T00:00:00.000Z'),
    });

    const handle = engine.start({ runId: 'r1', workflowId: 'wf-1', userId: 'u1' });
    await waitFor(() => events.some((event) => event.type === 'run.approval_requested'));
    expect(handle.controller.reject?.('budget too high')).toBe(true);
    const result = await handle.completion;
    expect(result.state).toBe('failed');
    expect(result.error).toContain('approval_rejected: budget too high');
    expect(result.steps.after).toBeUndefined();
  });

  it('cancels while waiting for approval', async () => {
    const runs = makeRuns();
    const events: WorkflowEvent[] = [];
    const engine = createWorkflowEngine({
      workflows: workflow({ steps: [{ id: 'gate', type: 'approval' }] }),
      runs,
      executor: { execute: ok },
      onEvent: (event) => events.push(event),
      clock: () => new Date('2026-01-01T00:00:00.000Z'),
    });
    const handle = engine.start({ runId: 'r1', workflowId: 'wf-1', userId: 'u1' });
    await waitFor(() => events.some((event) => event.type === 'run.approval_requested'));
    handle.controller.cancel('user cancelled');
    const result = await handle.completion;
    expect(result.state).toBe('cancelled');
  });

  it('rejects after the approval timeout', async () => {
    const runs = makeRuns();
    const events: WorkflowEvent[] = [];
    const engine = createWorkflowEngine({
      workflows: workflow({
        steps: [{ id: 'gate', type: 'approval', timeoutMs: 10 }],
      }),
      runs,
      executor: { execute: ok },
      onEvent: (event) => events.push(event),
      clock: () => new Date('2026-01-01T00:00:00.000Z'),
    });
    const result = await engine.run({ runId: 'r1', workflowId: 'wf-1', userId: 'u1' });
    expect(result.state).toBe('failed');
    expect(result.error).toContain('timed out');
    expect(events.some((event) => event.type === 'run.approval_resolved')).toBe(true);
  });
});
