jest.mock('librechat-data-provider', () => ({
  apiBaseUrl: () => '',
  request: { get: jest.fn(), post: jest.fn(), patch: jest.fn(), delete: jest.fn() },
}));

import { request } from 'librechat-data-provider';
import type { WorkflowStartInput } from '../types';
import { createServerExecutor } from '../serverExecutor';

const mockGet = request.get as jest.Mock;
const mockPost = request.post as jest.Mock;
const mockPatch = request.patch as jest.Mock;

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
    mockGet.mockImplementation(async (url: string) =>
      url === '/api/workflows' ? { workflows: [] } : responses.shift(),
    );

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

  it('detects a pending approval step and posts approve/reject to the run endpoints', async () => {
    const approvalWorkflow: WorkflowStartInput = {
      id: 'flow-1',
      name: 'Flow',
      definition: {
        steps: [{ id: 'gate', type: 'approval', input: { prompt: 'Ship it?' } }],
      },
    };
    let runCounter = 0;
    mockPost.mockImplementation(async (url: string) => {
      if (url === '/api/workflows') {
        return { workflow: { _id: 'wf-1' } };
      }
      if (url.endsWith('/runs')) {
        runCounter += 1;
        return { runId: `run-${runCounter}` };
      }
      if (url.endsWith('/approve')) {
        return { approved: true };
      }
      if (url.endsWith('/reject')) {
        return { rejected: true };
      }
      return {};
    });
    const responses = [
      { run: { runId: 'run-1', status: 'paused', nextStepId: 'gate', steps: {} } },
      { run: { runId: 'run-1', status: 'running', steps: {} } },
      { run: { runId: 'run-1', status: 'succeeded', steps: {} } },
    ];
    mockGet.mockImplementation(async (url: string) =>
      url === '/api/workflows' ? { workflows: [] } : responses.shift(),
    );

    const callbacks = {
      onApprovalRequested: jest.fn(),
      onApprovalResolved: jest.fn(),
      onRunPaused: jest.fn(),
      onRunCompleted: jest.fn(),
      onRunFailed: jest.fn(),
    };
    const handle = createServerExecutor(5).startRun(approvalWorkflow, callbacks);

    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(callbacks.onApprovalRequested).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'gate', type: 'approval' }),
    );
    expect(callbacks.onRunPaused).not.toHaveBeenCalled();
    handle.approve?.();

    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(mockPost).toHaveBeenCalledWith('/api/workflows/runs/run-1/approve', {});
    expect(callbacks.onApprovalResolved).toHaveBeenCalledWith(true);
    expect(callbacks.onRunCompleted).toHaveBeenCalled();

    // Reject path on a fresh run.
    mockGet.mockImplementation(async (url: string) =>
      url === '/api/workflows'
        ? { workflows: [] }
        : { run: { runId: 'run-2', status: 'paused', nextStepId: 'gate', steps: {} } },
    );
    const rejectCallbacks = {
      onApprovalRequested: jest.fn(),
      onApprovalResolved: jest.fn(),
    };
    const rejectHandle = createServerExecutor(5).startRun(approvalWorkflow, rejectCallbacks);
    await new Promise((resolve) => setTimeout(resolve, 30));
    rejectHandle.reject?.('not ready');
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(mockPost).toHaveBeenCalledWith('/api/workflows/runs/run-2/reject', {
      reason: 'not ready',
    });
    expect(rejectCallbacks.onApprovalResolved).toHaveBeenCalledWith(false);
    rejectHandle.cancel?.();
    handle.cancel?.();
  });

  it('updates an existing workflow via PATCH instead of creating a duplicate', async () => {
    mockGet.mockImplementation(async (url: string) => {
      if (url === '/api/workflows') {
        return { workflows: [{ _id: 'wf-existing', slug: 'flow-1' }] };
      }
      return { run: { runId: 'run-1', status: 'succeeded', steps: {} } };
    });
    mockPatch.mockResolvedValue({ workflow: { _id: 'wf-existing' } });
    mockPost.mockImplementation(async (url: string) => {
      if (url.endsWith('/runs')) {
        return { runId: 'run-1' };
      }
      return {};
    });
    const callbacks = { onRunCompleted: jest.fn(), onRunFailed: jest.fn() };

    const handle = createServerExecutor(5).startRun(workflow(), callbacks);
    await new Promise((resolve) => setTimeout(resolve, 40));

    expect(mockPatch).toHaveBeenCalledWith('/api/workflows/wf-existing', {
      name: 'Flow',
      slug: 'flow-1',
      definition: workflow().definition,
      enabled: true,
    });
    expect(mockPost).not.toHaveBeenCalledWith('/api/workflows', expect.anything());
    expect(mockPost).toHaveBeenCalledWith('/api/workflows/wf-existing/runs', {});
    handle.cancel?.();
  });
});
