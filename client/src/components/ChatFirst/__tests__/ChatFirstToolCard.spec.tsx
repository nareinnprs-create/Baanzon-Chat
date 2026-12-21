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
});
