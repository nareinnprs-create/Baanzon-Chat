import { MemoryRouter } from 'react-router-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import ChatFirstToolCard from '../ChatFirstToolCard';

const mockNavigate = jest.fn();
jest.mock('react-router-dom', () => ({
  ...jest.requireActual('react-router-dom'),
  useNavigate: () => mockNavigate,
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

describe('ChatFirstToolCard', () => {
  beforeEach(() => {
    mockNavigate.mockReset();
  });

  it('renders a structured result and opens the workspace with its record id', () => {
    render(
      <MemoryRouter>
        <ChatFirstToolCard
          name="study_create_set"
          args={{ topic: 'Photosynthesis' }}
          output={JSON.stringify({
            ok: true,
            toolId: 'study',
            title: 'Photosynthesis basics',
            summary: 'Created a study set with 4 steps.',
            data: { setId: 'set-123', steps: 4 },
          })}
        />
      </MemoryRouter>,
    );

    expect(screen.getByTestId('chat-first-tool-card-study')).toBeInTheDocument();
    expect(screen.getByText('Photosynthesis basics')).toBeInTheDocument();
    expect(screen.getByText('Created a study set with 4 steps.')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('chat-first-open-workspace-study'));
    expect(mockNavigate).toHaveBeenCalledWith('/study?setId=set-123');
  });

  it('shows an error result and approval category', () => {
    render(
      <MemoryRouter>
        <ChatFirstToolCard
          name="task_delete"
          args={{ taskId: '1' }}
          output={JSON.stringify({ ok: false, error: 'Task not found.' })}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText('Task not found.')).toBeInTheDocument();
    expect(screen.getByText('Destructive action')).toBeInTheDocument();
  });

  it('shows a running state before output arrives', () => {
    render(
      <MemoryRouter>
        <ChatFirstToolCard
          name="browser_navigate"
          args={{ url: 'https://example.com' }}
          isSubmitting
        />
      </MemoryRouter>,
    );

    expect(screen.getAllByText('Running...').length).toBeGreaterThan(0);
  });

  it('opens the new workspaces with their record ids', () => {
    const { unmount } = render(
      <MemoryRouter>
        <ChatFirstToolCard
          toolId="canvas"
          name="canvas_create_draft"
          output={JSON.stringify({
            ok: true,
            toolId: 'canvas',
            title: 'Blog intro',
            summary: 'Created a canvas draft.',
            data: { draftId: 'draft-9' },
          })}
        />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId('chat-first-open-workspace-canvas'));
    expect(mockNavigate).toHaveBeenLastCalledWith('/canvas?draftId=draft-9');
    unmount();

    render(
      <MemoryRouter>
        <ChatFirstToolCard
          toolId="developer"
          name="developer_list_api_keys"
          output={JSON.stringify({
            ok: true,
            toolId: 'developer',
            title: 'API keys',
            summary: 'Found 1 API key.',
            data: { keys: [] },
          })}
        />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId('chat-first-open-workspace-developer'));
    expect(mockNavigate).toHaveBeenLastCalledWith('/developer?tab=keys');
  });

  it('renders approval metadata supplied by a slash execution result', () => {
    render(
      <MemoryRouter>
        <ChatFirstToolCard
          toolId="browser-agent"
          name="browser_navigate"
          approval={{
            category: 'browser',
            requiresApproval: true,
            allowedDecisions: ['approve', 'reject', 'edit'],
            labelKey: 'com_ui_approval_category_browser',
            fallbackLabel: 'Browser action',
            reason: 'Browser actions need approval.',
          }}
          output={JSON.stringify({
            ok: true,
            toolId: 'browser-agent',
            title: 'Browser plan',
            summary: 'Awaiting approval.',
            data: { runId: 'run-1' },
          })}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText('Browser action')).toBeInTheDocument();
    expect(screen.queryByTestId('chat-first-approve')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('chat-first-open-workspace-browser-agent'));
    expect(mockNavigate).toHaveBeenLastCalledWith('/browser-agent?runId=run-1');
  });

  it('opens every action-catalog workspace with its record id', () => {
    const cases: Array<{
      toolId: string;
      data: Record<string, string>;
      expected: string;
    }> = [
      { toolId: 'projects', data: { projectId: 'p1' }, expected: '/projects?projectId=p1' },
      { toolId: 'knowledge', data: { collectionId: 'c1' }, expected: '/knowledge?collectionId=c1' },
      { toolId: 'prompts', data: { promptId: 'pr1' }, expected: '/prompts?promptId=pr1' },
      { toolId: 'schedules', data: { scheduleId: 's1' }, expected: '/schedules?scheduleId=s1' },
      { toolId: 'share', data: { shareId: 'sh1' }, expected: '/share?shareId=sh1' },
      { toolId: 'files', data: { fileId: 'f1' }, expected: '/files?fileId=f1' },
      { toolId: 'notifications', data: {}, expected: '/notifications' },
      { toolId: 'insights', data: {}, expected: '/insights' },
      { toolId: 'personalization', data: {}, expected: '/personalization' },
      { toolId: 'agents', data: { agentId: 'a1' }, expected: '/agents?agentId=a1' },
      { toolId: 'web-search', data: {}, expected: '/search' },
      { toolId: 'code-interpreter', data: {}, expected: '/code' },
      { toolId: 'file-search', data: {}, expected: '/files-search' },
      { toolId: 'billing', data: {}, expected: '/billing' },
      { toolId: 'mcp', data: {}, expected: '/mcp' },
      { toolId: 'export', data: {}, expected: '/export' },
      { toolId: 'admin', data: {}, expected: '/admin' },
      { toolId: 'role', data: { role: 'student' }, expected: '/tools' },
      { toolId: 'student', data: { tab: 'courses' }, expected: '/student?tab=courses' },
      { toolId: 'business', data: { tab: 'invoices' }, expected: '/business?tab=invoices' },
      { toolId: 'medical', data: { caseId: 'case-1' }, expected: '/medical?caseId=case-1' },
      { toolId: 'engineering', data: { tab: 'labs' }, expected: '/engineering?tab=labs' },
      {
        toolId: 'research-studio',
        data: { paperId: 'paper-1' },
        expected: '/research?paperId=paper-1',
      },
      { toolId: 'founder', data: { tab: 'schemes' }, expected: '/founder?tab=schemes' },
      {
        toolId: 'templates',
        data: { templateId: 'tpl-1' },
        expected: '/templates?templateId=tpl-1',
      },
      { toolId: 'experts', data: { expertId: 'e1' }, expected: '/experts?expertId=e1' },
      {
        toolId: 'payments',
        data: { transactionId: 'txn-1' },
        expected: '/payments?transactionId=txn-1',
      },
      {
        toolId: 'messaging',
        data: { conversationId: 'msg-1' },
        expected: '/messaging?conversationId=msg-1',
      },
      {
        toolId: 'document-ai',
        data: { documentId: 'doc-1' },
        expected: '/document-ai?documentId=doc-1',
      },
    ];

    for (const entry of cases) {
      const { unmount } = render(
        <MemoryRouter>
          <ChatFirstToolCard
            toolId={entry.toolId as never}
            name="action_tool"
            output={JSON.stringify({
              ok: true,
              toolId: entry.toolId,
              title: 'Done',
              summary: 'Completed.',
              data: entry.data,
            })}
          />
        </MemoryRouter>,
      );
      fireEvent.click(screen.getByTestId(`chat-first-open-workspace-${entry.toolId}`));
      expect(mockNavigate).toHaveBeenLastCalledWith(entry.expected);
      unmount();
    }
  });

  it('shows approve/reject buttons for a pending approval result', () => {
    const onApprove = jest.fn();
    const onReject = jest.fn();
    render(
      <MemoryRouter>
        <ChatFirstToolCard
          toolId="payments"
          name="payments_actions"
          approval={{
            category: 'payment',
            requiresApproval: true,
            allowedDecisions: ['approve', 'reject'],
            labelKey: 'com_ui_approval_category_payment',
            fallbackLabel: 'Payment action',
            reason: 'Payment actions need approval.',
          }}
          onApprove={onApprove}
          onReject={onReject}
          output={JSON.stringify({
            ok: true,
            toolId: 'payments',
            title: 'Payments',
            summary: 'Payment verification needs approval.',
            pendingApproval: true,
            approval: {
              category: 'payment',
              requiresApproval: true,
              allowedDecisions: ['approve', 'reject'],
              labelKey: 'com_ui_approval_category_payment',
              fallbackLabel: 'Payment action',
              reason: 'Payment actions need approval.',
            },
          })}
        />
      </MemoryRouter>,
    );

    expect(screen.getByTestId('chat-first-approve')).toHaveTextContent('Approve');
    expect(screen.getByTestId('chat-first-reject')).toHaveTextContent('Reject');
    expect(screen.queryByText('Payment action')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('chat-first-approve'));
    expect(onApprove).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('chat-first-reject'));
    expect(onReject).toHaveBeenCalledTimes(1);
  });

  it('renders approve/reject when approvalPending is set explicitly', () => {
    render(
      <MemoryRouter>
        <ChatFirstToolCard
          toolId="share"
          name="share_actions"
          approvalPending
          onApprove={jest.fn()}
          onReject={jest.fn()}
          output={JSON.stringify({
            ok: true,
            toolId: 'share',
            title: 'Share',
            summary: 'Share this conversation?',
          })}
        />
      </MemoryRouter>,
    );
    expect(screen.getByTestId('chat-first-approve')).toBeInTheDocument();
    expect(screen.getByTestId('chat-first-reject')).toBeInTheDocument();
  });
});
