import { Provider, createStore } from 'jotai';
import { MemoryRouter } from 'react-router-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import ChatFirstSlashResult from '../ChatFirstSlashResult';
import { chatFirstSlashStateAtom } from '../state';

const mockNavigate = jest.fn();
jest.mock('react-router-dom', () => ({
  ...jest.requireActual('react-router-dom'),
  useNavigate: () => mockNavigate,
}));
jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

describe('ChatFirstSlashResult', () => {
  beforeEach(() => {
    mockNavigate.mockReset();
  });

  it('renders a pending card while the slash command executes', () => {
    const store = createStore();
    store.set(chatFirstSlashStateAtom, {
      'convo-1': { status: 'pending', toolId: 'study' },
    });
    render(
      <Provider store={store}>
        <MemoryRouter>
          <ChatFirstSlashResult conversationId="convo-1" />
        </MemoryRouter>
      </Provider>,
    );
    expect(screen.getByTestId('chat-first-tool-card-study')).toBeInTheDocument();
    expect(screen.getAllByText('Running...').length).toBeGreaterThan(0);
  });

  it('renders the structured result card and dismisses it', () => {
    const store = createStore();
    store.set(chatFirstSlashStateAtom, {
      'convo-1': {
        status: 'done',
        toolId: 'study',
        toolName: 'study_create_set',
        result: {
          ok: true,
          toolId: 'study',
          toolName: 'study_create_set',
          title: 'Photosynthesis',
          summary: 'Created a study set.',
          data: { setId: 'set-1' },
        },
      },
    });
    render(
      <Provider store={store}>
        <MemoryRouter>
          <ChatFirstSlashResult conversationId="convo-1" />
        </MemoryRouter>
      </Provider>,
    );
    expect(screen.getByTestId('chat-first-tool-card-study')).toBeInTheDocument();
    expect(screen.getByText('Photosynthesis')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('chat-first-open-workspace-study'));
    expect(mockNavigate).toHaveBeenCalledWith('/study?setId=set-1');
    expect(screen.getByTestId('chat-first-view-activity')).toHaveAttribute(
      'href',
      '/chat-first/audit',
    );
    fireEvent.click(screen.getByTestId('chat-first-slash-result-dismiss'));
    expect(screen.queryByTestId('chat-first-slash-result')).not.toBeInTheDocument();
  });

  it('renders an awaiting-approval card with approve/reject callbacks', () => {
    const onApprove = jest.fn();
    const onReject = jest.fn();
    const store = createStore();
    store.set(chatFirstSlashStateAtom, {
      'convo-1': {
        status: 'awaiting_approval',
        toolId: 'payments',
        toolName: 'payments_actions',
        result: {
          ok: true,
          toolId: 'payments',
          toolName: 'payments_actions',
          title: 'Payments',
          summary: 'Payment verification needs approval.',
          pendingApproval: true,
          approval: {
            category: 'payment',
            requiresApproval: true,
            allowedDecisions: ['approve', 'reject'],
            labelKey: 'com_ui_approval_category_payment',
            fallbackLabel: 'Payment action',
            reason: 'Payment verification needs approval.',
          },
        },
      },
    });
    render(
      <Provider store={store}>
        <MemoryRouter>
          <ChatFirstSlashResult
            conversationId="convo-1"
            onApprove={onApprove}
            onReject={onReject}
          />
        </MemoryRouter>
      </Provider>,
    );
    fireEvent.click(screen.getByTestId('chat-first-approve'));
    expect(onApprove).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('chat-first-reject'));
    expect(onReject).toHaveBeenCalledTimes(1);
  });

  it('renders every step of a multi-step workflow', () => {
    const store = createStore();
    store.set(chatFirstSlashStateAtom, {
      'convo-1': {
        status: 'done',
        toolId: 'study',
        toolName: 'study_create_set',
        steps: [
          {
            toolId: 'study',
            toolName: 'study_create_set',
            result: {
              ok: true,
              toolId: 'study',
              title: 'Study set',
              summary: 'Created a study set.',
              data: { setId: 'set-1' },
            },
          },
          {
            toolId: 'tasks',
            toolName: 'task_create',
            result: {
              ok: true,
              toolId: 'tasks',
              title: 'Task created',
              summary: 'Created a task.',
              data: { taskId: 'task-1' },
            },
          },
        ],
      },
    });
    render(
      <Provider store={store}>
        <MemoryRouter>
          <ChatFirstSlashResult conversationId="convo-1" />
        </MemoryRouter>
      </Provider>,
    );
    expect(screen.getByTestId('chat-first-tool-card-study')).toBeInTheDocument();
    expect(screen.getByTestId('chat-first-tool-card-tasks')).toBeInTheDocument();
    expect(screen.getByText('Study set')).toBeInTheDocument();
    expect(screen.getByText('Task created')).toBeInTheDocument();
  });
});
