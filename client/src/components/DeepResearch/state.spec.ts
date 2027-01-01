import type { DeepResearchState } from './state';
import type { ResearchPlan } from './types';
import { createInitialState, deepResearchReducer } from './state';

describe('deepResearchReducer restore_run', () => {
  it('restores a paused plan at the saved step cursor and resumes from it', () => {
    const plan: ResearchPlan = {
      id: 'p1',
      topic: 'EV charging',
      steps: [
        { id: 's1', title: 'Demand', query: 'q1', status: 'completed', progress: 1 },
        { id: 's2', title: 'Risks', query: 'q2', status: 'running', progress: 0 },
        { id: 's3', title: 'Outlook', query: 'q3', status: 'pending', progress: 0 },
      ],
    };
    const restored = deepResearchReducer(createInitialState(), {
      type: 'restore_run',
      plan,
      stepCursor: { activeStepId: 's2', completedStepIds: ['s1'] },
    });
    expect(restored.status).toBe('paused');
    expect(restored.activeStepId).toBe('s2');
    expect(restored.plan?.steps.map((step) => step.status)).toEqual([
      'completed',
      'paused',
      'pending',
    ]);

    const resumed = deepResearchReducer(restored, { type: 'resume' });
    expect(resumed.status).toBe('running');
    expect(resumed.activeStepId).toBe('s2');
  });
});

function failedState(): DeepResearchState {
  const plan: ResearchPlan = {
    id: 'p1',
    topic: 'EV charging',
    steps: [
      { id: 's1', title: 'Demand', query: 'q1', status: 'completed', progress: 1 },
      { id: 's2', title: 'Risks', query: 'q2', status: 'failed', progress: 0, error: 'timeout' },
      { id: 's3', title: 'Outlook', query: 'q3', status: 'pending', progress: 0 },
    ],
  };
  return {
    ...createInitialState(),
    status: 'failed',
    topic: 'EV charging',
    plan,
    error: 'timeout',
  };
}

describe('deepResearchReducer retry_step', () => {
  it('re-runs only the failed step and keeps completed work', () => {
    const next = deepResearchReducer(failedState(), { type: 'retry_step', stepId: 's2' });

    expect(next.status).toBe('running');
    expect(next.error).toBeNull();
    expect(next.activeStepId).toBe('s2');
    expect(next.plan?.steps.map((step) => step.status)).toEqual([
      'completed',
      'running',
      'pending',
    ]);
    expect(next.plan?.steps[1].error).toBeUndefined();
    expect(next.events.at(-1)).toMatchObject({ kind: 'status', code: 'step_retry', stepId: 's2' });
  });

  it('ignores a step that is not the failed one', () => {
    const before = failedState();
    const next = deepResearchReducer(before, { type: 'retry_step', stepId: 's1' });
    expect(next).toBe(before);
  });

  it('ignores a retry while the flow is not failed', () => {
    const before: DeepResearchState = { ...failedState(), status: 'running' };
    const next = deepResearchReducer(before, { type: 'retry_step', stepId: 's2' });
    expect(next).toBe(before);
  });
});
