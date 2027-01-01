import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { CreateWorkflowTriggerInput, WorkflowManagementApi } from '../managementApi';
import WorkflowApprovalsInbox from '../WorkflowApprovalsInbox';
import { WORKFLOW_LABELS as L, formatLabel } from '../labels';
import WorkflowTriggersPanel from '../WorkflowTriggersPanel';
import WorkflowRunsHistory from '../WorkflowRunsHistory';

function createFakeApi(overrides: Partial<WorkflowManagementApi> = {}): WorkflowManagementApi {
  return {
    updateWorkflow: jest.fn(async () => undefined),
    deleteWorkflow: jest.fn(async () => undefined),
    listPendingApprovals: jest.fn(async () => []),
    listRuns: jest.fn(async () => []),
    listTriggers: jest.fn(async () => []),
    createTrigger: jest.fn(async (_workflowId: string, input: CreateWorkflowTriggerInput) => ({
      trigger: {
        _id: 't-new',
        workflowId: 'wf-1',
        type: input.type,
        enabled: true,
      },
    })),
    updateTrigger: jest.fn(async () => ({
      trigger: { _id: 't-1', workflowId: 'wf-1', type: 'once' as const, enabled: true },
    })),
    deleteTrigger: jest.fn(async () => undefined),
    approveRun: jest.fn(async () => undefined),
    rejectRun: jest.fn(async () => undefined),
    ...overrides,
  };
}

describe('WorkflowApprovalsInbox', () => {
  it('lists pending approvals across runs and approves one', async () => {
    const api = createFakeApi({
      listPendingApprovals: jest.fn(async () => [
        {
          runId: 'run-1',
          workflowId: 'wf-1',
          workflowName: 'Release',
          stepId: 'gate',
          prompt: 'Ship it?',
          requestedAt: '2026-01-01T00:00:00Z',
          state: 'awaiting_approval',
        },
        { runId: 'run-2', stepId: 'review' },
      ]),
    });
    const onResolved = jest.fn();
    render(<WorkflowApprovalsInbox api={api} onResolved={onResolved} />);

    await waitFor(() => expect(screen.getByTestId('workflow-approval-run-1')).toBeInTheDocument());
    expect(
      screen.getByText(formatLabel(L.approvalsInboxWorkflow, { workflow: 'Release' })),
    ).toBeInTheDocument();
    expect(screen.getByText('Ship it?')).toBeInTheDocument();
    expect(screen.getByTestId('workflow-approval-run-2')).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: L.approvalApprove })[0]);
    await waitFor(() => expect(api.approveRun).toHaveBeenCalledWith('run-1'));
    expect(onResolved).toHaveBeenCalledWith('run-1', true);
    expect(screen.queryByTestId('workflow-approval-run-1')).not.toBeInTheDocument();
  });

  it('sends the typed reject reason and shows empty/error states', async () => {
    const api = createFakeApi({
      listPendingApprovals: jest.fn(async () => [
        { runId: 'run-1', stepId: 'gate', prompt: 'Ship it?' },
      ]),
    });
    render(<WorkflowApprovalsInbox api={api} />);
    await waitFor(() => expect(screen.getByTestId('workflow-approval-run-1')).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText(L.approvalRejectReasonLabel), {
      target: { value: 'not ready' },
    });
    fireEvent.click(screen.getByRole('button', { name: L.approvalReject }));
    await waitFor(() => expect(api.rejectRun).toHaveBeenCalledWith('run-1', 'not ready'));
    await waitFor(() => expect(screen.getByText(L.approvalsInboxEmpty)).toBeInTheDocument());

    const failing = createFakeApi({
      listPendingApprovals: jest.fn(async () => {
        throw new Error('down');
      }),
    });
    render(<WorkflowApprovalsInbox api={failing} />);
    await waitFor(() => expect(screen.getByText(L.approvalsInboxError)).toBeInTheDocument());
  });
});

describe('WorkflowRunsHistory', () => {
  it('lists persisted runs and selects one', async () => {
    const runs = [
      {
        runId: 'run-1',
        workflowId: 'wf-1',
        status: 'succeeded' as const,
        startedAt: '2026-01-01T00:00:00Z',
        finishedAt: '2026-01-01T00:00:05Z',
      },
      { runId: 'run-2', workflowId: 'wf-1', status: 'failed' as const, error: 'boom' },
    ];
    const api = createFakeApi({ listRuns: jest.fn(async () => runs) });
    const onSelectRun = jest.fn();
    render(<WorkflowRunsHistory api={api} limit={10} onSelectRun={onSelectRun} />);

    await waitFor(() =>
      expect(screen.getByTestId('workflow-history-run-run-1')).toBeInTheDocument(),
    );
    expect(api.listRuns).toHaveBeenCalledWith({ limit: 10 });
    expect(screen.getByText(L.runStatusCompleted)).toBeInTheDocument();
    expect(screen.getByText('boom')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('workflow-history-run-run-2').querySelector('button')!);
    expect(onSelectRun).toHaveBeenCalledWith(runs[1]);
  });

  it('shows empty and error states', async () => {
    const emptyApi = createFakeApi();
    const { unmount } = render(<WorkflowRunsHistory api={emptyApi} />);
    await waitFor(() => expect(screen.getByText(L.runsHistoryEmpty)).toBeInTheDocument());
    unmount();

    const failing = createFakeApi({
      listRuns: jest.fn(async () => {
        throw new Error('down');
      }),
    });
    render(<WorkflowRunsHistory api={failing} />);
    await waitFor(() => expect(screen.getByText(L.runsHistoryError)).toBeInTheDocument());
  });
});

describe('WorkflowTriggersPanel', () => {
  it('lists triggers, creates a once trigger and deletes a trigger', async () => {
    const api = createFakeApi({
      listTriggers: jest.fn(async () => [
        {
          _id: 't-1',
          workflowId: 'wf-1',
          name: 'Existing',
          type: 'cron' as const,
          enabled: true,
          expression: '0 9 * * *',
          timezone: 'UTC',
          nextRunAt: '2026-01-02T09:00:00Z',
        },
      ]),
    });
    render(<WorkflowTriggersPanel api={api} workflowId="wf-1" />);

    await waitFor(() => expect(screen.getByTestId('workflow-trigger-t-1')).toBeInTheDocument());
    expect(api.listTriggers).toHaveBeenCalledWith('wf-1');
    expect(screen.getByText(/0 9 \* \* \*/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(L.triggerNameLabel), { target: { value: 'Nightly' } });
    fireEvent.change(screen.getByLabelText(L.triggerAtLabel), {
      target: { value: '2026-01-01T05:00:00Z' },
    });
    fireEvent.click(screen.getByRole('button', { name: L.triggerCreate }));
    await waitFor(() =>
      expect(api.createTrigger).toHaveBeenCalledWith('wf-1', {
        type: 'once',
        name: 'Nightly',
        at: '2026-01-01T05:00:00Z',
      }),
    );
    await waitFor(() => expect(screen.getByTestId('workflow-trigger-t-new')).toBeInTheDocument());

    fireEvent.click(
      screen.getByRole('button', {
        name: formatLabel(L.triggerDeleteFor, { trigger: 'Existing' }),
      }),
    );
    await waitFor(() => expect(api.deleteTrigger).toHaveBeenCalledWith('t-1'));
    expect(screen.queryByTestId('workflow-trigger-t-1')).not.toBeInTheDocument();
  });

  it('creates interval/cron/webhook triggers and shows a webhook token once', async () => {
    const createTrigger = jest.fn(
      async (_workflowId: string, input: CreateWorkflowTriggerInput) => {
        if (input.type === 'webhook') {
          return {
            trigger: { _id: 't-hook', workflowId: 'wf-1', type: 'webhook' as const, enabled: true },
            token: 'secret-token',
            webhookPath: '/api/workflows/hooks/t-hook',
          };
        }
        return {
          trigger: { _id: `t-${input.type}`, workflowId: 'wf-1', type: input.type, enabled: true },
        };
      },
    );
    const api = createFakeApi({ createTrigger });
    render(<WorkflowTriggersPanel api={api} workflowId="wf-1" />);
    await waitFor(() => expect(screen.getByText(L.triggersEmpty)).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText(L.triggerTypeLabel), { target: { value: 'interval' } });
    fireEvent.change(screen.getByLabelText(L.triggerEveryMsLabel), { target: { value: '60000' } });
    fireEvent.click(screen.getByRole('button', { name: L.triggerCreate }));
    await waitFor(() =>
      expect(createTrigger).toHaveBeenCalledWith('wf-1', { type: 'interval', everyMs: 60000 }),
    );

    fireEvent.change(screen.getByLabelText(L.triggerTypeLabel), { target: { value: 'cron' } });
    fireEvent.change(screen.getByLabelText(L.triggerCronLabel), {
      target: { value: '0 9 * * *' },
    });
    fireEvent.change(screen.getByLabelText(L.triggerTimezoneLabel), { target: { value: 'UTC' } });
    fireEvent.click(screen.getByRole('button', { name: L.triggerCreate }));
    await waitFor(() =>
      expect(createTrigger).toHaveBeenCalledWith('wf-1', {
        type: 'cron',
        expression: '0 9 * * *',
        timezone: 'UTC',
      }),
    );

    fireEvent.change(screen.getByLabelText(L.triggerTypeLabel), { target: { value: 'webhook' } });
    fireEvent.click(screen.getByRole('button', { name: L.triggerCreate }));
    await waitFor(() => expect(screen.getByText('secret-token')).toBeInTheDocument());
    expect(screen.getByText(/\/api\/workflows\/hooks\/t-hook/)).toBeInTheDocument();
  });

  it('shows an error when loading or saving triggers fails', async () => {
    const api = createFakeApi({
      listTriggers: jest.fn(async () => []),
      createTrigger: jest.fn(async () => {
        throw new Error('bad cron');
      }),
    });
    render(<WorkflowTriggersPanel api={api} workflowId="wf-1" />);
    await waitFor(() => expect(screen.getByText(L.triggersEmpty)).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText(L.triggerAtLabel), { target: { value: 'x' } });
    fireEvent.click(screen.getByRole('button', { name: L.triggerCreate }));
    await waitFor(() => expect(screen.getByText(L.triggerError)).toBeInTheDocument());
  });
});
