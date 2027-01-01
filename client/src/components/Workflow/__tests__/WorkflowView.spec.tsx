import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { WorkflowManagementApi } from '../managementApi';
import type { WorkflowDraft, WorkflowStep } from '../types';
import type { WorkflowExecutor } from '../api';
import { WORKFLOW_LABELS as L, formatLabel } from '../labels';
import { createInMemoryExecutor } from '../api';
import WorkflowView from '../WorkflowView';

function documentWithSteps(): WorkflowDraft {
  return {
    id: 'flow-1',
    name: 'Flow',
    description: '',
    definition: {
      steps: [{ id: 'a', type: 'custom', name: 'First step', input: {} }],
    },
  };
}

function documentWith(steps: WorkflowStep[]): WorkflowDraft {
  return { id: 'flow-1', name: 'Flow', description: '', definition: { steps } };
}

function stepSelectLabel(step: WorkflowStep, index: number): string {
  return formatLabel(L.selectStep, {
    step: step.name?.trim() || step.id || `${L.stepHeader} ${index + 1}`,
  });
}

describe('WorkflowView', () => {
  it('renders the editor and the run panel', () => {
    render(<WorkflowView executor={createInMemoryExecutor()} />);

    expect(screen.getByTestId('workflow-editor')).toBeInTheDocument();
    expect(screen.getByTestId('workflow-run-panel')).toBeInTheDocument();
  });

  it('seeds the editor from the initial workflow and blocks save until named', () => {
    render(<WorkflowView executor={createInMemoryExecutor()} />);
    expect(screen.getByRole('button', { name: L.saveWorkflow })).toBeDisabled();
    expect(screen.getByText(L.noStepsTitle)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: L.addStep }));
    expect(screen.getByTestId('workflow-step')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(L.workflowNameLabel), { target: { value: 'Flow' } });
    expect(screen.getByRole('button', { name: L.saveWorkflow })).toBeEnabled();
  });

  it('offers built-in tool names and custom handlers in the step editor', () => {
    render(<WorkflowView executor={createInMemoryExecutor()} />);
    fireEvent.click(screen.getByRole('button', { name: L.addStep }));

    const customHandler = screen.getByLabelText(L.stepCustomHandlerLabel);
    expect(screen.getByText(L.stepCustomInputHint)).toBeInTheDocument();
    const customOptions = Array.from(document.querySelectorAll('datalist option')).map((option) =>
      option.getAttribute('value'),
    );
    expect(customOptions).toEqual(['template']);
    fireEvent.change(customHandler, { target: { value: 'template' } });
    expect(screen.getByLabelText(L.stepInputLabel)).toHaveValue(
      JSON.stringify({ handler: 'template' }, null, 2),
    );

    fireEvent.change(screen.getByLabelText(L.stepTypeLabel), { target: { value: 'tool' } });
    const toolName = screen.getByLabelText(L.stepToolNameLabel);
    const toolOptions = Array.from(document.querySelectorAll('datalist option')).map((option) =>
      option.getAttribute('value'),
    );
    expect(toolOptions).toEqual([
      'calculator',
      'http_request',
      'json_extract',
      'date_format',
      'template',
    ]);
    fireEvent.change(toolName, { target: { value: 'http_request' } });
    expect(screen.getByLabelText(L.stepInputLabel)).toHaveValue(
      JSON.stringify({ handler: 'template', name: 'http_request' }, null, 2),
    );
  });

  it('adds and edits a custom HTTP tool, lists it for tool steps and saves it', () => {
    const onSave = jest.fn();
    render(
      <WorkflowView
        initialWorkflow={documentWithSteps()}
        onSave={onSave}
        executor={createInMemoryExecutor()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: L.addTool }));
    expect(screen.getByTestId('workflow-tool')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: L.saveWorkflow })).toBeDisabled();

    fireEvent.change(screen.getByLabelText(L.toolNameLabel), { target: { value: 'notify' } });
    fireEvent.change(screen.getByLabelText(L.toolUrlLabel), {
      target: { value: 'https://x.test/hook' },
    });
    fireEvent.change(screen.getByLabelText(L.toolMethodLabel), { target: { value: 'POST' } });
    fireEvent.change(screen.getByLabelText(L.toolHeadersLabel), {
      target: { value: '{"x-test":"1"}' },
    });
    fireEvent.change(screen.getByLabelText(L.toolBodyLabel), {
      target: { value: '{"hello":"world"}' },
    });
    expect(screen.getByRole('button', { name: L.saveWorkflow })).toBeEnabled();

    fireEvent.change(screen.getByLabelText(L.stepTypeLabel), { target: { value: 'tool' } });
    const toolOptions = Array.from(document.querySelectorAll('datalist option')).map((option) =>
      option.getAttribute('value'),
    );
    expect(toolOptions).toEqual([
      'calculator',
      'http_request',
      'json_extract',
      'date_format',
      'template',
      'notify',
    ]);

    fireEvent.click(screen.getByRole('button', { name: L.saveWorkflow }));
    expect(onSave.mock.calls[0][0].definition.tools).toEqual([
      {
        name: 'notify',
        type: 'http',
        url: 'https://x.test/hook',
        method: 'POST',
        headers: { 'x-test': '1' },
        body: { hello: 'world' },
      },
    ]);
  });

  it('reports invalid tool JSON and removes custom tools', () => {
    render(
      <WorkflowView executor={createInMemoryExecutor()} initialWorkflow={documentWithSteps()} />,
    );

    fireEvent.click(screen.getByRole('button', { name: L.addTool }));
    fireEvent.change(screen.getByLabelText(L.toolNameLabel), { target: { value: 'notify' } });
    fireEvent.change(screen.getByLabelText(L.toolUrlLabel), {
      target: { value: 'https://x.test/hook' },
    });
    fireEvent.change(screen.getByLabelText(L.toolBodyLabel), { target: { value: '{' } });
    expect(screen.getByText(L.toolBodyInvalidJson)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: L.saveWorkflow })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: L.removeTool }));
    expect(screen.queryByTestId('workflow-tool')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: L.saveWorkflow })).toBeEnabled();
  });

  it('saves the validated document and confirms', () => {
    const onSave = jest.fn();
    render(
      <WorkflowView
        initialWorkflow={documentWithSteps()}
        onSave={onSave}
        executor={createInMemoryExecutor()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: L.saveWorkflow }));

    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0][0]).toEqual({
      id: 'flow-1',
      name: 'Flow',
      description: '',
      definition: {
        steps: [{ id: 'a', type: 'custom', name: 'First step', input: {} }],
      },
    });
    expect(screen.getByText(L.savedMessage)).toBeInTheDocument();
  });

  it('reports invalid step input and gates save', () => {
    render(
      <WorkflowView executor={createInMemoryExecutor()} initialWorkflow={documentWithSteps()} />,
    );

    fireEvent.change(screen.getByLabelText(L.stepInputLabel), { target: { value: '{' } });

    expect(screen.getByText(L.stepInputInvalidJson)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: L.saveWorkflow })).toBeDisabled();
  });

  it('runs the workflow through the injected executor and shows completion', async () => {
    render(
      <WorkflowView
        executor={createInMemoryExecutor({ stepDelayMs: 0 })}
        initialWorkflow={documentWithSteps()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: L.runStart }));

    await waitFor(() =>
      expect(screen.getByTestId('workflow-run-status')).toHaveTextContent(L.runStatusCompleted),
    );
    expect(screen.getByTestId('workflow-progress')).toHaveTextContent('1 of 1 steps completed');
    expect(screen.getByTestId('workflow-run-history')).toBeInTheDocument();
  });

  it('shows the workflow name, slug, status and primary actions in the shell header', () => {
    render(
      <WorkflowView executor={createInMemoryExecutor()} initialWorkflow={documentWithSteps()} />,
    );

    expect(screen.getByRole('heading', { name: 'Flow' })).toBeInTheDocument();
    expect(screen.getByText(`${L.slugLabel}: flow-1 · ${L.statusReady}`)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: L.saveWorkflow })).toBeEnabled();
    expect(screen.getByRole('button', { name: L.runStart })).toBeEnabled();
    expect(screen.getByText(L.runEmptyDescription)).toBeInTheDocument();
  });

  it('applies starter templates into a runnable draft', () => {
    render(<WorkflowView executor={createInMemoryExecutor()} />);

    fireEvent.click(screen.getByTestId('workflow-template-http-transform'));
    expect(screen.getAllByTestId('workflow-step')).toHaveLength(2);
    expect(screen.getByLabelText(L.workflowNameLabel)).toHaveValue(L.templateHttpTransform);
    expect(screen.getByLabelText(L.stepIdLabel)).toHaveValue('check');
    expect(screen.getByLabelText(L.stepTypeLabel)).toHaveValue('http');
    expect(screen.getByLabelText(L.stepInputLabel)).toHaveValue(
      JSON.stringify({ url: 'https://example.com/health', method: 'GET', json: true }, null, 2),
    );
    expect(screen.getByRole('button', { name: L.saveWorkflow })).toBeEnabled();

    fireEvent.click(screen.getByTestId('workflow-template-branch-demo'));
    expect(screen.getAllByTestId('workflow-step')).toHaveLength(4);
    fireEvent.click(
      screen.getByRole('button', {
        name: stepSelectLabel({ id: 'decide', type: 'branch', name: 'Healthy?' }, 1),
      }),
    );
    expect(screen.getByLabelText(L.stepIdLabel)).toHaveValue('decide');
    expect(screen.getByLabelText(L.stepOnTrueLabel)).toHaveValue('on-ok');
    expect(screen.getByLabelText(L.stepOnFalseLabel)).toHaveValue('on-fail');
    expect(screen.getByRole('button', { name: L.saveWorkflow })).toBeEnabled();
  });

  it('selects, reorders, adds and removes steps in the timeline builder', () => {
    const steps: WorkflowStep[] = [
      { id: 'a', type: 'custom', name: 'First step', input: {} },
      { id: 'b', type: 'custom', name: 'Second step', input: {} },
    ];
    render(
      <WorkflowView executor={createInMemoryExecutor()} initialWorkflow={documentWith(steps)} />,
    );

    expect(screen.getAllByTestId('workflow-step')).toHaveLength(2);
    expect(screen.getByLabelText(L.stepIdLabel)).toHaveValue('a');

    fireEvent.click(screen.getByRole('button', { name: stepSelectLabel(steps[1], 1) }));
    expect(screen.getByLabelText(L.stepIdLabel)).toHaveValue('b');

    fireEvent.click(screen.getAllByRole('button', { name: L.moveStepUp })[1]);
    expect(screen.getByLabelText(L.stepIdLabel)).toHaveValue('b');
    expect(screen.getByRole('button', { name: stepSelectLabel(steps[0], 1) })).toHaveAttribute(
      'aria-pressed',
      'false',
    );

    fireEvent.click(screen.getByRole('button', { name: L.addStep }));
    expect(screen.getAllByTestId('workflow-step')).toHaveLength(3);
    expect(screen.getByLabelText(L.stepIdLabel)).toHaveValue('step-2');

    fireEvent.click(screen.getAllByRole('button', { name: L.removeStep })[2]);
    expect(screen.getAllByTestId('workflow-step')).toHaveLength(2);
    expect(screen.getByLabelText(L.stepIdLabel)).toHaveValue('a');
  });

  it('summarizes validation issues and jumps to the step with the issue', () => {
    const steps: WorkflowStep[] = [
      { id: 'a', type: 'custom', name: 'First step', input: {} },
      { id: 'b', type: 'delay', name: 'Wait' },
    ];
    render(
      <WorkflowView executor={createInMemoryExecutor()} initialWorkflow={documentWith(steps)} />,
    );

    const summary = screen.getByTestId('workflow-validation-summary');
    expect(summary).toHaveTextContent(L.validationSummary);
    expect(summary).toHaveTextContent('Step 2 (Wait): ' + L.delayNeedsValueError);
    expect(screen.queryByText(L.delayNeedsValueError)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Step 2 \(Wait\)/ }));
    expect(screen.getByLabelText(L.stepIdLabel)).toHaveValue('b');
    expect(screen.getByLabelText(L.stepDelayLabel)).toBeInTheDocument();
    expect(screen.getByText(L.delayNeedsValueError)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: L.saveWorkflow })).toBeDisabled();
  });

  it('pauses, resumes and cancels a run from the header actions', async () => {
    render(
      <WorkflowView
        executor={createInMemoryExecutor({ stepDelayMs: 500 })}
        initialWorkflow={documentWithSteps()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: L.runStart }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: L.runPause })).toBeInTheDocument(),
    );

    fireEvent.click(screen.getByRole('button', { name: L.runPause }));
    await waitFor(() =>
      expect(screen.getByTestId('workflow-run-status')).toHaveTextContent(L.runStatusPaused),
    );
    expect(screen.getByText(L.runPausedHint)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: L.runResume }));
    await waitFor(() =>
      expect(screen.getByTestId('workflow-run-status')).toHaveTextContent(L.runStatusRunning),
    );

    fireEvent.click(screen.getByRole('button', { name: L.runCancel }));
    await waitFor(() =>
      expect(screen.getByTestId('workflow-run-status')).toHaveTextContent(L.runStatusCancelled),
    );
    expect(screen.queryByRole('button', { name: L.runPause })).not.toBeInTheDocument();
  });

  it('shows queued loading state, step durations, attempts and output details', async () => {
    let capturedCallbacks: Parameters<WorkflowExecutor['startRun']>[1] | undefined;
    const queuedExecutor: WorkflowExecutor = {
      startRun(_workflow, callbacks) {
        capturedCallbacks = callbacks;
        return { pause() {}, resume() {}, cancel() {} };
      },
    };
    const { unmount } = render(
      <WorkflowView executor={queuedExecutor} initialWorkflow={documentWithSteps()} />,
    );

    fireEvent.click(screen.getByRole('button', { name: L.runStart }));
    expect(screen.getByTestId('workflow-run-loading')).toHaveTextContent(L.runQueuedHint);
    expect(screen.getByTestId('workflow-run-status')).toHaveTextContent(L.runStatusQueued);
    unmount();

    const outputExecutor: WorkflowExecutor = {
      startRun(_workflow, callbacks) {
        callbacks.onStepStarted?.({ id: 'a', type: 'custom', name: 'First step', input: {} });
        callbacks.onStepSucceeded?.({
          stepId: 'a',
          status: 'succeeded',
          output: { ok: true },
          attempts: 2,
          startedAt: '2026-01-01T00:00:00.000Z',
          finishedAt: '2026-01-01T00:00:01.500Z',
          durationMs: 1500,
        });
        callbacks.onRunCompleted?.();
        return { pause() {}, resume() {}, cancel() {} };
      },
    };
    render(<WorkflowView executor={outputExecutor} initialWorkflow={documentWithSteps()} />);
    fireEvent.click(screen.getByRole('button', { name: L.runStart }));

    await waitFor(() =>
      expect(screen.getByTestId('workflow-run-status')).toHaveTextContent(L.runStatusCompleted),
    );
    expect(screen.getByTestId('step-status-a')).toHaveTextContent(L.runStatusCompleted);
    expect(screen.getByTestId('step-duration-a')).toHaveTextContent('1.5 s');
    expect(screen.getByText('Attempts: 2')).toBeInTheDocument();
    expect(screen.getByTestId('step-output-a')).toHaveTextContent('"ok": true');
    expect(capturedCallbacks).toBeDefined();
  });

  it('shows a pending approval gate and approves it to continue', async () => {
    const approvalWorkflow: WorkflowDraft = {
      id: 'flow-approval',
      name: 'Approval flow',
      description: '',
      definition: {
        steps: [
          { id: 'gate', type: 'approval', name: 'Release gate', input: { prompt: 'Ship it?' } },
          { id: 'after', type: 'custom', name: 'After', input: {} },
        ],
      },
    };
    render(
      <WorkflowView
        executor={createInMemoryExecutor({ stepDelayMs: 0 })}
        initialWorkflow={approvalWorkflow}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: L.runStart }));
    await waitFor(() =>
      expect(screen.getByTestId('workflow-approval-pending')).toBeInTheDocument(),
    );
    expect(screen.getByText('Ship it?')).toBeInTheDocument();
    expect(screen.getByTestId('workflow-run-status')).toHaveTextContent(L.runStatusPaused);

    fireEvent.click(screen.getByRole('button', { name: L.approvalApprove }));
    await waitFor(() =>
      expect(screen.getByTestId('workflow-run-status')).toHaveTextContent(L.runStatusCompleted),
    );
    expect(screen.queryByTestId('workflow-approval-pending')).not.toBeInTheDocument();
  });

  it('rejects a pending approval gate and fails the run', async () => {
    const approvalWorkflow: WorkflowDraft = {
      id: 'flow-approval',
      name: 'Approval flow',
      description: '',
      definition: {
        steps: [
          { id: 'gate', type: 'approval', name: 'Release gate', input: { prompt: 'Ship it?' } },
        ],
      },
    };
    render(
      <WorkflowView
        executor={createInMemoryExecutor({ stepDelayMs: 0 })}
        initialWorkflow={approvalWorkflow}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: L.runStart }));
    await waitFor(() =>
      expect(screen.getByTestId('workflow-approval-pending')).toBeInTheDocument(),
    );

    fireEvent.click(screen.getByRole('button', { name: L.approvalReject }));
    await waitFor(() =>
      expect(screen.getByTestId('workflow-run-status')).toHaveTextContent(L.runStatusFailed),
    );
    expect(screen.getAllByText(/approval_rejected/).length).toBeGreaterThan(0);
  });

  it('forwards a typed reject reason from the pending approval panel', async () => {
    const reject = jest.fn();
    const executor: WorkflowExecutor = {
      startRun(_workflow, callbacks) {
        callbacks.onApprovalRequested?.({
          id: 'gate',
          type: 'approval',
          input: { prompt: 'Proceed?' },
        });
        return { pause() {}, resume() {}, cancel() {}, approve: jest.fn(), reject };
      },
    };
    render(
      <WorkflowView
        executor={executor}
        initialWorkflow={documentWith([{ id: 'gate', type: 'approval', input: {} }])}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: L.runStart }));
    fireEvent.change(screen.getByLabelText(L.approvalRejectReasonLabel), {
      target: { value: 'not ready' },
    });
    fireEvent.click(screen.getByRole('button', { name: L.approvalReject }));
    expect(reject).toHaveBeenCalledWith('not ready');
  });

  it('calls approve/reject on the injected handle from the pending approval panel', async () => {
    const approve = jest.fn();
    const reject = jest.fn();
    const executor: WorkflowExecutor = {
      startRun(_workflow, callbacks) {
        callbacks.onApprovalRequested?.({
          id: 'gate',
          type: 'approval',
          input: { prompt: 'Proceed?' },
        });
        return { pause() {}, resume() {}, cancel() {}, approve, reject };
      },
    };
    render(
      <WorkflowView
        executor={executor}
        initialWorkflow={documentWith([{ id: 'gate', type: 'approval', input: {} }])}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: L.runStart }));
    expect(screen.getByTestId('workflow-approval-pending')).toHaveTextContent('Proceed?');

    fireEvent.click(screen.getByRole('button', { name: L.approvalApprove }));
    expect(approve).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: L.approvalReject }));
    expect(reject).toHaveBeenCalledTimes(1);
  });

  it('shows step errors and the failed run state', async () => {
    const failingExecutor: WorkflowExecutor = {
      startRun(_workflow, callbacks) {
        callbacks.onStepStarted?.({ id: 'a', type: 'custom', name: 'First step', input: {} });
        callbacks.onStepFailed?.({
          stepId: 'a',
          status: 'failed',
          error: 'boom',
          attempts: 1,
          startedAt: '2026-01-01T00:00:00.000Z',
          finishedAt: '2026-01-01T00:00:00.020Z',
          durationMs: 20,
        });
        callbacks.onRunFailed?.('boom');
        return { pause() {}, resume() {}, cancel() {} };
      },
    };
    render(<WorkflowView executor={failingExecutor} initialWorkflow={documentWithSteps()} />);
    fireEvent.click(screen.getByRole('button', { name: L.runStart }));

    await waitFor(() =>
      expect(screen.getByTestId('workflow-run-status')).toHaveTextContent(L.runStatusFailed),
    );
    expect(screen.getByTestId('step-status-a')).toHaveTextContent(L.runStatusFailed);
    expect(screen.getByTestId('step-duration-a')).toHaveTextContent('20 ms');
    expect(screen.getByText('Error: boom')).toBeInTheDocument();
    expect(screen.getByText('boom')).toBeInTheDocument();
  });

  it('persists edits through the management API and deletes the workflow', async () => {
    const managementApi: WorkflowManagementApi = {
      updateWorkflow: jest.fn(async () => undefined),
      deleteWorkflow: jest.fn(async () => undefined),
      listPendingApprovals: jest.fn(async () => []),
      listRuns: jest.fn(async () => []),
      listTriggers: jest.fn(async () => []),
      createTrigger: jest.fn(),
      updateTrigger: jest.fn(),
      deleteTrigger: jest.fn(async () => undefined),
      approveRun: jest.fn(async () => undefined),
      rejectRun: jest.fn(async () => undefined),
    };
    const onDeleted = jest.fn();
    render(
      <WorkflowView
        executor={createInMemoryExecutor()}
        initialWorkflow={documentWithSteps()}
        managementApi={managementApi}
        workflowId="wf-1"
        onDeleted={onDeleted}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: L.saveWorkflow }));
    await waitFor(() =>
      expect(managementApi.updateWorkflow).toHaveBeenCalledWith('wf-1', {
        name: 'Flow',
        description: '',
        definition: documentWithSteps().definition,
      }),
    );
    expect(screen.getByText(L.savedMessage)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: L.deleteWorkflow }));
    await waitFor(() => expect(managementApi.deleteWorkflow).toHaveBeenCalledWith('wf-1'));
    expect(onDeleted).toHaveBeenCalledWith('wf-1');
  });
});
