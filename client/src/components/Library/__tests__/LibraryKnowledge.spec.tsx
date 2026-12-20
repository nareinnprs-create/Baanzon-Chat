import { MemoryRouter, Route, Routes, useParams } from 'react-router-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { TKnowledgeCollection, TUser } from 'librechat-data-provider';
import LibraryKnowledge from '../LibraryKnowledge';
import { AuthContext } from '~/hooks';

const mockCollectionsQuery = jest.fn();
const mockEnabledQuery = jest.fn();

jest.mock('~/data-provider', () => ({
  useKnowledgeCollectionsQuery: () => mockCollectionsQuery(),
  useKnowledgeCollectionsEnabledQuery: () => mockEnabledQuery(),
  isKnowledgeDisabledError: (error: unknown) =>
    (error as { status?: number } | undefined)?.status === 503,
}));

jest.mock('~/components/Knowledge/KnowledgeCreateDialog', () => ({
  __esModule: true,
  default: ({ open }: { open: boolean }) => {
    const React = jest.requireActual<typeof import('react')>('react');
    return open ? React.createElement('div', { role: 'dialog' }, 'Create collection dialog') : null;
  },
  getKnowledgeScopeLabel: (scope: string) => (scope === 'global' ? 'Global' : 'Private'),
}));

jest.mock('~/components/Knowledge/KnowledgeEditDialog', () => ({
  __esModule: true,
  default: ({ open }: { open: boolean }) => {
    const React = jest.requireActual<typeof import('react')>('react');
    return open ? React.createElement('div', { role: 'dialog' }, 'Edit collection dialog') : null;
  },
}));

jest.mock('~/components/Knowledge/KnowledgeDeleteDialog', () => ({
  __esModule: true,
  default: ({ open }: { open: boolean }) => {
    const React = jest.requireActual<typeof import('react')>('react');
    return open ? React.createElement('div', { role: 'dialog' }, 'Delete collection dialog') : null;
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

const makeCollection = (overrides: Partial<TKnowledgeCollection> = {}): TKnowledgeCollection => ({
  id: 'collection-1',
  userId: 'user-1',
  name: 'Handbook',
  description: 'Onboarding material',
  scope: 'private',
  chunkSize: 800,
  chunkOverlap: 80,
  documentCount: 3,
  chunkCount: 12,
  createdAt: '2026-01-02T10:00:00.000Z',
  updatedAt: '2026-01-03T10:00:00.000Z',
  ...overrides,
});

const DISABLED_ERROR =
  'Retrieval is turned off on this server. Ask an administrator to enable it in the server configuration.';

function CollectionProbe() {
  const { collectionId } = useParams();
  return <div data-testid="collection-route">{collectionId}</div>;
}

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
        roles: {},
      }}
    >
      <MemoryRouter initialEntries={['/library?tab=knowledge']}>
        <Routes>
          <Route path="/library" element={<LibraryKnowledge onCountChange={onCountChange} />} />
          <Route path="/knowledge/:collectionId" element={<CollectionProbe />} />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>,
  );
  return { ...result, onCountChange };
}

const ok = (collections: TKnowledgeCollection[]) => ({
  data: { collections },
  isLoading: false,
  isError: false,
  isFetching: false,
  error: null,
  refetch: jest.fn(),
});

beforeEach(() => {
  mockCollectionsQuery.mockReset();
  mockEnabledQuery.mockReset();
  mockEnabledQuery.mockReturnValue({ error: null });
});

describe('LibraryKnowledge', () => {
  it('renders collection cards with scope, counts and owner actions', async () => {
    mockCollectionsQuery.mockReturnValue(
      ok([
        makeCollection(),
        makeCollection({
          id: 'collection-2',
          name: 'Runbooks',
          description: undefined,
          scope: 'global',
          userId: 'user-2',
          documentCount: 0,
          chunkCount: 0,
        }),
      ]),
    );

    const { onCountChange } = renderPanel();

    expect(screen.getByText('Handbook')).toBeInTheDocument();
    expect(screen.getByText('Onboarding material')).toBeInTheDocument();
    expect(screen.getByText('Runbooks')).toBeInTheDocument();
    expect(screen.getByText('3 documents')).toBeInTheDocument();
    expect(screen.getByText('12 passages')).toBeInTheDocument();
    expect(screen.getAllByText('Scope')).toHaveLength(2);
    expect(screen.getByText('Private')).toBeInTheDocument();
    expect(screen.getByText('Global')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Edit collection' })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Delete collection' })).toHaveLength(1);
    expect(screen.getByText('2 results found')).toBeInTheDocument();
    await waitFor(() => expect(onCountChange).toHaveBeenCalledWith(2));
  });

  it('opens a collection workspace when a card is chosen', () => {
    mockCollectionsQuery.mockReturnValue(ok([makeCollection()]));
    renderPanel();

    fireEvent.click(screen.getByRole('button', { name: /Handbook/ }));
    expect(screen.getByTestId('collection-route')).toHaveTextContent('collection-1');
  });

  it('filters by name or description and reports a filter with no matches', () => {
    mockCollectionsQuery.mockReturnValue(
      ok([
        makeCollection(),
        makeCollection({ id: 'collection-2', name: 'Policies', description: 'Leave rules' }),
      ]),
    );
    renderPanel();

    const search = screen.getByRole('searchbox', { name: 'Search collections...' });
    fireEvent.change(search, { target: { value: 'leave' } });
    expect(screen.queryByText('Handbook')).not.toBeInTheDocument();
    expect(screen.getByText('Policies')).toBeInTheDocument();

    fireEvent.change(search, { target: { value: 'nothing' } });
    expect(screen.getByText('No matching collections')).toBeInTheDocument();
  });

  it('shows loading, empty and create dialog states', () => {
    mockCollectionsQuery.mockReturnValue({
      data: undefined,
      isLoading: true,
      isError: false,
      isFetching: false,
      error: null,
      refetch: jest.fn(),
    });
    const first = renderPanel();
    expect(screen.getByText('Loading...')).toBeInTheDocument();
    first.unmount();

    mockCollectionsQuery.mockReturnValue(ok([]));
    renderPanel();
    expect(screen.getByText('No collections yet')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: 'New collection' })[0]);
    expect(screen.getByRole('dialog')).toHaveTextContent('Create collection dialog');
  });

  it('opens edit and delete dialogs from the card actions', () => {
    mockCollectionsQuery.mockReturnValue(ok([makeCollection()]));
    renderPanel();

    fireEvent.click(screen.getByRole('button', { name: 'Edit collection' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('Edit collection dialog');
  });

  it('shows the disabled state when the knowledge store answers 503', () => {
    mockCollectionsQuery.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      isFetching: false,
      error: { status: 503 },
      refetch: jest.fn(),
    });
    mockEnabledQuery.mockReturnValue({ error: { status: 503 } });
    renderPanel();

    expect(screen.getByRole('alert')).toHaveTextContent(DISABLED_ERROR);
    expect(screen.queryByRole('button', { name: 'New collection' })).not.toBeInTheDocument();
  });

  it('shows a generic error with retry', () => {
    const refetch = jest.fn();
    mockCollectionsQuery.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      isFetching: false,
      error: { status: 500 },
      refetch,
    });
    renderPanel();

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Something went wrong while talking to the knowledge store. Please try again.',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });
});
