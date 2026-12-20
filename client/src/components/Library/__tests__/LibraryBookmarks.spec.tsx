import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { TConversationTag, TUser } from 'librechat-data-provider';
import LibraryBookmarks from '../LibraryBookmarks';
import { AuthContext } from '~/hooks';

const mockUseConversationTagsQuery = jest.fn();

jest.mock('~/data-provider', () => ({
  useConversationTagsQuery: (...args: unknown[]) => mockUseConversationTagsQuery(...args),
}));

jest.mock('~/components/Bookmarks/BookmarkEditDialog', () => ({
  __esModule: true,
  default: ({ open }: { open: boolean }) => {
    const React = jest.requireActual<typeof import('react')>('react');
    return open ? React.createElement('div', { role: 'dialog' }, 'Bookmark dialog') : null;
  },
}));

jest.mock('~/components/Bookmarks/EditBookmarkButton', () => ({
  __esModule: true,
  default: ({ bookmark }: { bookmark: TConversationTag }) => {
    const React = jest.requireActual<typeof import('react')>('react');
    return React.createElement(
      'button',
      { type: 'button', 'aria-label': `Edit bookmark ${bookmark.tag}` },
      'Edit',
    );
  },
}));

jest.mock('~/components/Bookmarks/DeleteBookmarkButton', () => ({
  __esModule: true,
  default: ({ bookmark }: { bookmark: string }) => {
    const React = jest.requireActual<typeof import('react')>('react');
    return React.createElement(
      'button',
      { type: 'button', 'aria-label': `Delete bookmark ${bookmark}` },
      'Delete',
    );
  },
}));

jest.mock('~/components/SidePanel/Bookmarks/BookmarkCardSkeleton', () => ({
  __esModule: true,
  default: () => {
    const React = jest.requireActual<typeof import('react')>('react');
    return React.createElement('div', { 'data-testid': 'bookmark-skeleton' });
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
      BOOKMARKS: { USE: true },
    },
  },
};

const makeBookmark = (overrides: Partial<TConversationTag> = {}): TConversationTag => ({
  _id: 'tag-1',
  user: 'user-1',
  tag: 'Work',
  description: 'Work related chats',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  count: 2,
  position: 0,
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
      <LibraryBookmarks onCountChange={onCountChange} />
    </AuthContext.Provider>,
  );
  return { ...result, onCountChange };
}

beforeEach(() => {
  mockUseConversationTagsQuery.mockReset();
});

describe('LibraryBookmarks', () => {
  it('renders bookmarks sorted by position with counts and actions', async () => {
    mockUseConversationTagsQuery.mockReturnValue({
      data: [
        makeBookmark({
          _id: 'tag-2',
          tag: 'Personal',
          description: undefined,
          count: 1,
          position: 2,
        }),
        makeBookmark(),
      ],
      isLoading: false,
      isError: false,
      refetch: jest.fn(),
    });

    const { onCountChange } = renderPanel();

    expect(screen.getByRole('list', { name: 'Bookmarks' })).toBeInTheDocument();
    expect(screen.getByText('Work')).toBeInTheDocument();
    expect(screen.getByText('Work related chats')).toBeInTheDocument();
    expect(screen.getByText('Personal')).toBeInTheDocument();
    expect(screen.getByText('2 results found')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit bookmark Work' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete bookmark Work' })).toBeInTheDocument();
    expect(mockUseConversationTagsQuery).toHaveBeenCalledWith({ enabled: true });
    await waitFor(() => expect(onCountChange).toHaveBeenCalledWith(2));
  });

  it('filters bookmarks by tag and description and opens the create dialog', async () => {
    mockUseConversationTagsQuery.mockReturnValue({
      data: [
        makeBookmark(),
        makeBookmark({
          _id: 'tag-2',
          tag: 'Reading',
          description: 'Articles to revisit',
          position: 1,
        }),
      ],
      isLoading: false,
      isError: false,
      refetch: jest.fn(),
    });
    renderPanel();

    const search = screen.getByRole('searchbox', { name: 'Filter bookmarks...' });
    fireEvent.change(search, { target: { value: 'articles' } });

    expect(screen.queryByText('Work')).not.toBeInTheDocument();
    expect(screen.getByText('Reading')).toBeInTheDocument();

    fireEvent.change(search, { target: { value: 'missing' } });
    expect(screen.getByText('No results found')).toBeInTheDocument();
    expect(screen.getByText('No bookmarks match your search')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'New Bookmark' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('Bookmark dialog');
  });

  it('shows loading, error with retry and empty states', () => {
    const refetch = jest.fn();
    mockUseConversationTagsQuery.mockReturnValue({
      data: undefined,
      isLoading: true,
      isError: false,
      refetch,
    });
    const first = renderPanel();
    expect(screen.getByTestId('bookmark-skeleton')).toBeInTheDocument();
    expect(screen.getByText('Loading...')).toBeInTheDocument();
    first.unmount();

    mockUseConversationTagsQuery.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      refetch,
    });
    const second = renderPanel();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Error connecting to server, try refreshing the page.',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(refetch).toHaveBeenCalledTimes(1);
    second.unmount();

    mockUseConversationTagsQuery.mockReturnValue({
      data: [],
      isLoading: false,
      isError: false,
      refetch,
    });
    renderPanel();
    expect(screen.getByText('No bookmarks yet')).toBeInTheDocument();
    expect(screen.getByText('Click on a chat to add one')).toBeInTheDocument();
  });
});
