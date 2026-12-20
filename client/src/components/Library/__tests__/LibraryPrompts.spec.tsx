import { MemoryRouter } from 'react-router-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { TPromptGroup, TUser } from 'librechat-data-provider';
import LibraryPrompts from '../LibraryPrompts';
import { AuthContext } from '~/hooks';

const mockUsePromptGroupsContext = jest.fn();

jest.mock('~/Providers', () => ({
  usePromptGroupsContext: () => mockUsePromptGroupsContext(),
}));

jest.mock('~/components/Prompts/lists/ChatGroupItem', () => ({
  __esModule: true,
  default: ({ group }: { group: TPromptGroup }) => {
    const React = jest.requireActual<typeof import('react')>('react');
    return React.createElement('div', { 'data-testid': 'prompt-item' }, group.name);
  },
}));

jest.mock('~/components/Prompts/dialogs/CreatePromptDialog', () => ({
  __esModule: true,
  default: ({ open }: { open: boolean }) => {
    const React = jest.requireActual<typeof import('react')>('react');
    return open ? React.createElement('div', { role: 'dialog' }, 'Create prompt dialog') : null;
  },
}));

const makeUser = (): TUser => ({
  id: 'user-1',
  username: 'user-1',
  email: 'user-1@example.com',
  name: 'User One',
  avatar: '',
  role: 'USER',
  provider: 'local',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
});

const roles = {
  USER: {
    permissions: {
      PROMPTS: { USE: true, CREATE: true },
    },
  },
};

const makeGroup = (overrides: Partial<TPromptGroup> = {}): TPromptGroup => ({
  _id: 'group-1',
  name: 'Weekly Update',
  oneliner: 'Summarize the week',
  category: 'general',
  author: 'user-1',
  authorName: 'User One',
  productionPrompt: { prompt: 'Summarize {{topic}} for the team' },
  ...overrides,
});

const makeContext = (overrides: Record<string, unknown> = {}) => ({
  hasAccess: true,
  promptGroups: [
    makeGroup(),
    makeGroup({
      _id: 'group-2',
      name: 'Release Notes',
      oneliner: 'Draft launch notes',
      author: 'user-2',
      authorName: 'Other User',
      productionPrompt: { prompt: 'Draft release notes' },
    }),
  ],
  groupsQuery: {
    isLoading: false,
    isError: false,
    refetch: jest.fn(),
  },
  nextCursor: null,
  fetchNextPage: jest.fn(),
  isFetchingNextPage: false,
  ...overrides,
});

function renderPanel(onCountChange = jest.fn()) {
  const result = render(
    <AuthContext.Provider
      value={{
        user: makeUser(),
        token: 'token',
        isAuthenticated: true,
        isAuthReady: true,
        error: undefined,
        login: jest.fn(),
        logout: jest.fn(),
        setError: jest.fn(),
        roles: roles as never,
      }}
    >
      <MemoryRouter>
        <LibraryPrompts onCountChange={onCountChange} />
      </MemoryRouter>
    </AuthContext.Provider>,
  );
  return { ...result, onCountChange };
}

beforeEach(() => {
  mockUsePromptGroupsContext.mockReset();
});

describe('LibraryPrompts', () => {
  it('renders prompt groups, a result count and reports the total to the shell', async () => {
    mockUsePromptGroupsContext.mockReturnValue(makeContext());

    const { onCountChange } = renderPanel();

    expect(screen.getByText('Weekly Update')).toBeInTheDocument();
    expect(screen.getByText('Release Notes')).toBeInTheDocument();
    expect(screen.getByText('2 results found')).toBeInTheDocument();
    await waitFor(() => expect(onCountChange).toHaveBeenCalledWith(2));
  });

  it('filters by search term across name, one-liner and prompt text', () => {
    mockUsePromptGroupsContext.mockReturnValue(makeContext());
    renderPanel();

    const search = screen.getByRole('searchbox', { name: 'Filter prompts by name' });
    fireEvent.change(search, { target: { value: 'launch' } });

    expect(screen.queryByText('Weekly Update')).not.toBeInTheDocument();
    expect(screen.getByText('Release Notes')).toBeInTheDocument();

    fireEvent.change(search, { target: { value: '{{topic}}' } });
    expect(screen.getByText('Weekly Update')).toBeInTheDocument();
    expect(screen.queryByText('Release Notes')).not.toBeInTheDocument();

    fireEvent.change(search, { target: { value: 'nothing matches' } });
    expect(screen.getByText('No results found')).toBeInTheDocument();
    expect(screen.getByText('No results match your search')).toBeInTheDocument();
  });

  it('filters between own and shared prompts', async () => {
    mockUsePromptGroupsContext.mockReturnValue(makeContext());
    renderPanel();

    fireEvent.click(screen.getByRole('combobox', { name: 'Filter Prompts' }));
    fireEvent.click(await screen.findByText('Shared Prompts'));

    await waitFor(() => expect(screen.queryByText('Weekly Update')).not.toBeInTheDocument());
    expect(screen.getByText('Release Notes')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('combobox', { name: 'Filter Prompts' }));
    fireEvent.click(await screen.findByText('My Prompts'));

    await waitFor(() => expect(screen.queryByText('Release Notes')).not.toBeInTheDocument());
    expect(screen.getByText('Weekly Update')).toBeInTheDocument();
  });

  it('shows loading and error states, and retries the failed query', async () => {
    const refetch = jest.fn();
    mockUsePromptGroupsContext.mockReturnValue(
      makeContext({ groupsQuery: { isLoading: true, isError: false, refetch } }),
    );
    const first = renderPanel();

    expect(screen.getByText('Loading...')).toBeInTheDocument();
    expect(screen.queryByText('Weekly Update')).not.toBeInTheDocument();
    first.unmount();

    mockUsePromptGroupsContext.mockReturnValue(
      makeContext({ groupsQuery: { isLoading: false, isError: true, refetch } }),
    );
    renderPanel();

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Error connecting to server, try refreshing the page.',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it('shows the empty state and opens the create dialog', () => {
    mockUsePromptGroupsContext.mockReturnValue(makeContext({ promptGroups: [] }));
    renderPanel();

    expect(screen.getByText('No prompts yet')).toBeInTheDocument();
    expect(screen.getByText('Create your first prompt to get started')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: 'Create Prompt' })[0]);
    expect(screen.getByRole('dialog')).toHaveTextContent('Create prompt dialog');
  });

  it('loads the next page when more prompt groups exist', () => {
    const fetchNextPage = jest.fn();
    mockUsePromptGroupsContext.mockReturnValue(
      makeContext({ nextCursor: 'cursor-1', fetchNextPage }),
    );
    renderPanel();

    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(fetchNextPage).toHaveBeenCalledTimes(1);
  });
});
