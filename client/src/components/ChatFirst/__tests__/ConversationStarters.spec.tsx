import { Provider, createStore } from 'jotai';
import { fireEvent, render, screen } from '@testing-library/react';
import ConversationStarters from '~/components/Chat/Input/ConversationStarters';
import { chatFirstRoleAtom } from '../state';

const mockSubmitMessage = jest.fn();

jest.mock('~/data-provider', () => ({
  useGetAssistantDocsQuery: () => ({ data: new Map() }),
  useGetEndpointsQuery: () => ({ data: {} }),
  useGetStartupConfig: () => ({ data: {} }),
}));
jest.mock('~/Providers', () => ({
  useChatContext: () => ({
    conversation: { conversationId: 'new', endpoint: 'openAI' },
  }),
  useAgentsMapContext: () => ({}),
  useAssistantsMapContext: () => ({}),
}));
jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
  useSubmitMessage: () => ({ submitMessage: mockSubmitMessage }),
}));
jest.mock('~/utils', () => ({
  getIconEndpoint: () => 'openAI',
  getEntity: () => ({ entity: null, isAgent: false }),
  getModelSpec: () => null,
}));

describe('ConversationStarters role awareness', () => {
  beforeEach(() => {
    localStorage.clear();
    mockSubmitMessage.mockReset();
  });

  it('shows role-specific starter suggestions and submits one', () => {
    const store = createStore();
    store.set(chatFirstRoleAtom, 'student');
    render(
      <Provider store={store}>
        <ConversationStarters />
      </Provider>,
    );
    const container = screen.getByTestId('conversation-starters');
    expect(container).toHaveAttribute('data-role', 'student');
    expect(screen.getByText('Make a quiz and flashcards from my notes')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('conversation-starter-0'));
    expect(mockSubmitMessage).toHaveBeenCalledWith({
      text: 'Make a quiz and flashcards from my notes',
    });
  });

  it('shows a role-specific home header and workspace link', () => {
    const store = createStore();
    store.set(chatFirstRoleAtom, 'engineering');
    render(
      <Provider store={store}>
        <ConversationStarters />
      </Provider>,
    );
    const home = screen.getByTestId('conversation-starters-role-home');
    expect(home).toHaveTextContent('Engineering');
    expect(home).toHaveTextContent('Lab reports, formulas, code and placements.');
    const link = screen.getByRole('link', { name: 'Open Engineering' });
    expect(link).toHaveAttribute('href', '/office');
    expect(screen.getByText('Write a lab report for this experiment')).toBeInTheDocument();
  });

  it('falls back to default starters when no role is selected', () => {
    const store = createStore();
    render(
      <Provider store={store}>
        <ConversationStarters />
      </Provider>,
    );
    expect(screen.getByTestId('conversation-starters')).toHaveAttribute('data-role', 'default');
    expect(screen.getByTestId('conversation-starter-0')).toBeInTheDocument();
    expect(screen.queryByTestId('conversation-starters-role-home')).not.toBeInTheDocument();
  });
});
