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
    fireEvent.click(screen.getByTestId('chat-first-open-workspace-browser-agent'));
    expect(mockNavigate).toHaveBeenLastCalledWith('/browser-agent?runId=run-1');
  });
});
