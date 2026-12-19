import { RESEARCH_ERROR_UNAVAILABLE } from '../state';

const mockCreateDeepResearchPlan = jest.fn();
const mockBuildDeepResearchReport = jest.fn();
const mockAskDeepResearchReport = jest.fn();
const mockDeepResearchStepRunUrl = jest.fn(() => '/api/deep-research/run');

jest.mock('librechat-data-provider', () => ({
  DEEP_RESEARCH_STREAM_EVENT: 'deep_research',
  DEEP_RESEARCH_UNAVAILABLE_CODE: 'deep_research_unavailable',
  dataService: {
    createDeepResearchPlan: (payload: unknown) => mockCreateDeepResearchPlan(payload),
    buildDeepResearchReport: (payload: unknown) => mockBuildDeepResearchReport(payload),
    askDeepResearchReport: (payload: unknown) => mockAskDeepResearchReport(payload),
    deepResearchStepRunUrl: () => mockDeepResearchStepRunUrl(),
  },
}));

import { createBackendDeepResearchExecutor, isDeepResearchDemoFallbackEnabled } from '../backend';

const ORIGINAL_NODE_ENV = process.env.NODE_ENV;
const ORIGINAL_DEMO_FLAG = process.env.VITE_DEEP_RESEARCH_DEMO;

function setEnv(nodeEnv: string, demoFlag?: string) {
  process.env.NODE_ENV = nodeEnv;
  if (demoFlag === undefined) {
    delete process.env.VITE_DEEP_RESEARCH_DEMO;
  } else {
    process.env.VITE_DEEP_RESEARCH_DEMO = demoFlag;
  }
}

function unavailableError(status = 503) {
  return { response: { status } };
}

describe('createBackendDeepResearchExecutor', () => {
  afterEach(() => {
    if (ORIGINAL_NODE_ENV === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = ORIGINAL_NODE_ENV;
    }
    if (ORIGINAL_DEMO_FLAG === undefined) {
      delete process.env.VITE_DEEP_RESEARCH_DEMO;
    } else {
      process.env.VITE_DEEP_RESEARCH_DEMO = ORIGINAL_DEMO_FLAG;
    }
    mockCreateDeepResearchPlan.mockReset();
    mockBuildDeepResearchReport.mockReset();
    mockAskDeepResearchReport.mockReset();
  });

  it('rejects with unavailable instead of demo results in production', async () => {
    setEnv('production');
    mockCreateDeepResearchPlan.mockRejectedValue(unavailableError(503));
    const executor = createBackendDeepResearchExecutor();

    await expect(
      executor.createPlan('Quantum', new AbortController().signal),
    ).rejects.toMatchObject({
      message: RESEARCH_ERROR_UNAVAILABLE,
      name: 'DeepResearchUnavailableError',
    });
    expect(mockCreateDeepResearchPlan).toHaveBeenCalledTimes(1);
  });

  it('does not make the unavailable failure sticky without a fallback, so retry hits the backend', async () => {
    setEnv('production');
    mockCreateDeepResearchPlan.mockRejectedValueOnce(unavailableError(404)).mockResolvedValueOnce({
      id: 'plan-1',
      topic: 'Quantum',
      steps: [{ id: 'step-1', title: 'Step', query: 'q' }],
    });
    const executor = createBackendDeepResearchExecutor();
    const signal = new AbortController().signal;

    await expect(executor.createPlan('Quantum', signal)).rejects.toMatchObject({
      message: RESEARCH_ERROR_UNAVAILABLE,
    });
    const plan = await executor.createPlan('Quantum', signal);
    expect(plan.topic).toBe('Quantum');
    expect(mockCreateDeepResearchPlan).toHaveBeenCalledTimes(2);
  });

  it('falls back to the in-memory executor when the demo flag is explicitly enabled in production', async () => {
    setEnv('production', 'true');
    expect(isDeepResearchDemoFallbackEnabled()).toBe(true);
    mockCreateDeepResearchPlan.mockRejectedValue(unavailableError(501));
    const executor = createBackendDeepResearchExecutor();

    const plan = await executor.createPlan('Quantum', new AbortController().signal);
    expect(plan.topic).toBe('Quantum');
    expect(plan.steps.length).toBeGreaterThan(0);
  });

  it('keeps the demo fallback in development unless the flag explicitly disables it', async () => {
    setEnv('development');
    expect(isDeepResearchDemoFallbackEnabled()).toBe(true);

    setEnv('development', 'false');
    expect(isDeepResearchDemoFallbackEnabled()).toBe(false);
    mockCreateDeepResearchPlan.mockRejectedValue(unavailableError(503));
    const executor = createBackendDeepResearchExecutor();

    await expect(
      executor.createPlan('Quantum', new AbortController().signal),
    ).rejects.toMatchObject({ message: RESEARCH_ERROR_UNAVAILABLE });
  });

  it('falls back for unavailable responses when demoFallback is enabled for a test', async () => {
    mockCreateDeepResearchPlan.mockRejectedValue(unavailableError(503));
    const executor = createBackendDeepResearchExecutor({ demoFallback: true });

    const plan = await executor.createPlan('Quantum', new AbortController().signal);
    expect(plan.topic).toBe('Quantum');
  });

  it('propagates non-unavailable backend errors in production', async () => {
    setEnv('production');
    mockCreateDeepResearchPlan.mockRejectedValue({ response: { status: 500 } });
    const executor = createBackendDeepResearchExecutor();

    await expect(executor.createPlan('Quantum', new AbortController().signal)).rejects.toThrow(
      'Deep research request failed',
    );
  });
});
