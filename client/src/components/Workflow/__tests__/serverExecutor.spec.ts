jest.mock('librechat-data-provider', () => ({
  apiBaseUrl: () => '',
  request: { get: jest.fn(), post: jest.fn() },
}));

import { request } from 'librechat-data-provider';
import type { WorkflowStartInput } from '../types';
import { createServerExecutor } from '../serverExecutor';

const mockGet = request.get as jest.Mock;
const mockPost = request.post as jest.Mock;

function workflow(): WorkflowStartInput {
  return {
    id: 'flow-1',
    name: 'Flow',
    definition: { steps: [{ id: 'a', type: 'custom', input: {} }] },
  };
}

describe('createServerExecutor', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('pauses, resumes and keeps polling until the run settles', async () => {
    mockPost.mockImplementation(async (url: string) => {
      if (url === '/api/workflows') {
        return { workflow: { _id: 'wf-1' } };
      }
      if (url.endsWith('/runs')) {
        return { runId: 'run-1' };
      }
      if (url.endsWith('/pause')) {
        return { paused: true };
      }
      if (url.endsWith('/resume')) {
        return { resumed: true };
      }
      return {};
    });
    const responses = [
      { run: { runId: 'run-1', status: 'paused', steps: {} } },
      {
        run: {
          runId: 'run-1',
          status: 'running',
          steps: { a: { status: 'succeeded', attempts: 1 } },
        },
      },
      { run: { runId: 'run-1', status: 'succeeded', steps: { a: { status: 'succeeded' } } } },
    ];
    mockGet.mockImplementation(async () => responses.shift());

    const callbacks = {
      onStepSucceeded: jest.fn(),
      onRunPaused: jest.fn(),
      onRunResumed: jest.fn(),
      onRunCompleted: jest.fn(),
      onRunFailed: jest.fn(),
    };
    const handle = createServerExecutor(5).startRun(workflow(), callbacks);

    await new Promise((resolve) => setTimeout(resolve, 30));
    handle.pause();
    handle.resume();

    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(mockPost).toHaveBeenCalledWith('/api/workflows/runs/run-1/pause', {});
    expect(mockPost).toHaveBeenCalledWith('/api/workflows/runs/run-1/resume', {});
    expect(callbacks.onRunPaused).toHaveBeenCalled();
    expect(callbacks.onRunResumed).toHaveBeenCalled();
    expect(callbacks.onStepSucceeded).toHaveBeenCalled();
    expect(callbacks.onRunCompleted).toHaveBeenCalled();
    expect(callbacks.onRunFailed).not.toHaveBeenCalled();
  });
});
