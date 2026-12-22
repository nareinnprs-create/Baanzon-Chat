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
    fireEvent.click(screen.getByTestId('chat-first-slash-result-dismiss'));
    expect(screen.queryByTestId('chat-first-slash-result')).not.toBeInTheDocument();
  });
});
