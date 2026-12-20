import { createElement } from 'react';
import { ToastProvider } from '@librechat/client';
import userEvent from '@testing-library/user-event';
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import ProjectWorkspace from '../ProjectWorkspace';

const mockNavigate = jest.fn();
const mockUpdateMutate = jest.fn();
const mockRefetch = jest.fn();

let mockProjectQueryState: {
  data: Record<string, unknown> | undefined;
  isLoading: boolean;
  isError: boolean;
} = { data: undefined, isLoading: false, isError: false };

const projectFixture = {
  _id: 'proj-1',
  name: 'Roadmap',
  description: 'Q3 plans',
  user: 'user-1',
  workspaceId: null,
  conversationCount: 2,
  instructions: 'Answer briefly.',
  pinned: false,
  knowledgeCollectionIds: ['k1'],
  fileIds: ['f1'],
  decisions: [{ _id: 'd1', text: 'Ship in March' }],
  members: [{ userId: 'user-2', role: 'editor' }],
  createdAt: '2026-10-01T00:00:00.000Z',
  updatedAt: '2026-10-02T00:00:00.000Z',
  lastConversationAt: '2026-10-03T00:00:00.000Z',
  lastConversationId: 'convo-1',
};

const mockConversationsFixture = [
  {
    conversationId: 'convo-pinned',
    title: 'Pinned roadmap chat',
    pinned: true,
    user: 'user-1',
    endpoint: 'openAI',
    createdAt: '2026-10-03T00:00:00.000Z',
    updatedAt: '2026-10-03T00:00:00.000Z',
  },
  {
    conversationId: 'convo-1',
    title: 'Recent chat',
    pinned: false,
    user: 'user-1',
    endpoint: 'openAI',
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
  },
];

jest.mock('react-router-dom', () => ({
  ...jest.requireActual('react-router-dom'),
  useNavigate: () => mockNavigate,
  useParams: () => ({ projectId: 'proj-1' }),
  useLocation: () => ({ pathname: '/projects/proj-1' }),
}));

jest.mock('recoil', () => ({
  ...jest.requireActual('recoil'),
  useRecoilValue: () => undefined,
}));

jest.mock('~/store', () => ({
  __esModule: true,
  default: {
    conversationByIndex: () => ({}),
  },
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
  useAuthContext: () => ({ user: { id: 'user-1' } }),
  useNewConvo: () => ({ newConversation: jest.fn() }),
  useNavigateToConvo: () => ({ navigateToConvo: jest.fn() }),
  useClockFormat: () => true,
}));

jest.mock('~/components/Chat/Menus/OpenSidebar', () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock('~/components/Conversations/ConversationEndpointIcon', () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock('~/components/Conversations/ConvoOptions/ProjectButton', () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock('~/components/Conversations/ConvoOptions/DeleteButton', () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock('~/components/Conversations/Conversations', () => ({
  DateLabel: ({ groupName }: { groupName: string }) => <h2>{groupName}</h2>,
}));

jest.mock('~/components/Conversations/utils', () => ({
  areConversationListItemFieldsEqual: () => false,
}));

jest.mock('react-virtualized', () => {
  const actual = jest.requireActual('react-virtualized');
  return {
    ...actual,
    AutoSizer: ({
      children,
    }: {
      children: (size: { width: number; height: number }) => ReactNode;
    }) => children({ width: 600, height: 400 }),
    CellMeasurer: ({
      children,
    }: {
      children: (opts: { registerChild: () => void }) => ReactNode;
    }) => children({ registerChild: () => {} }),
    List: ({
      rowRenderer,
      rowCount,
    }: {
      rowRenderer: (opts: {
        index: number;
        key: string;
        style: object;
        parent: object;
      }) => ReactNode;
      rowCount: number;
    }) => (
      <div data-testid="project-chat-list">
        {Array.from({ length: rowCount }, (_, index) =>
          rowRenderer({ index, key: `row-${index}`, style: {}, parent: {} }),
        )}
      </div>
    ),
  };
});

jest.mock('librechat-data-provider', () => {
  const actual = jest.requireActual('librechat-data-provider');
  return {
    ...actual,
    dataService: {
      ...actual.dataService,
      listProjectMembers: jest.fn().mockResolvedValue({
        owner: 'user-1',
        members: [{ userId: 'user-2', role: 'editor', email: 'teammate@example.com' }],
      }),
      addProjectMember: jest.fn(),
      removeProjectMember: jest.fn(),
      addProjectDecision: jest.fn(),
      removeProjectDecision: jest.fn(),
    },
  };
});

jest.mock('~/data-provider', () => ({
  useProjectQuery: () => ({
    ...mockProjectQueryState,
    refetch: mockRefetch,
  }),
  useUpdateProjectMutation: () => ({
    mutate: mockUpdateMutate,
    isLoading: false,
  }),
  useDeleteProjectMutation: () => ({
    mutate: jest.fn(),
    isLoading: false,
  }),
  useConversationsInfiniteQuery: () => ({
    data: { pages: [{ conversations: mockConversationsFixture, nextCursor: null }] },
    fetchNextPage: jest.fn(),
    isFetchingNextPage: false,
    isLoading: false,
  }),
  useActiveJobs: () => ({ data: undefined }),
  useAssignConversationToProjectMutation: () => ({ mutate: jest.fn(), isLoading: false }),
  useKnowledgeCollectionsQuery: () => ({
    data: {
      collections: [
        { id: 'k1', name: 'Linked Handbook' },
        { id: 'k2', name: 'Handbook' },
      ],
    },
  }),
  useGetFiles: () => ({
    data: [
      { file_id: 'f1', filename: 'brief.pdf' },
      { file_id: 'f2', filename: 'notes.md' },
    ],
  }),
  useOrganizationsQuery: () => ({ data: undefined }),
  useWorkspacesQuery: () => ({ data: undefined }),
}));

function renderWorkspace() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  function Wrapper({ children }: { children: ReactNode }) {
    return createElement(
      QueryClientProvider,
      { client: queryClient },
      createElement(ToastProvider, null, children),
    );
  }
  return render(<ProjectWorkspace />, { wrapper: Wrapper });
}

describe('ProjectWorkspace', () => {
  beforeEach(() => {
    mockProjectQueryState = { data: projectFixture, isLoading: false, isError: false };
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('renders the project home with header, instructions summary, pinned chats and tabs', () => {
    renderWorkspace();

    expect(screen.getByRole('heading', { level: 1, name: 'Roadmap' })).toBeInTheDocument();
    expect(screen.getByText('Q3 plans')).toBeInTheDocument();
    expect(screen.getAllByText('Answer briefly.').length).toBeGreaterThan(0);
    expect(screen.getByRole('tab', { name: /com_ui_chats/ })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /com_ui_instructions/ })).toBeInTheDocument();
    expect(
      screen.getByRole('tab', { name: /com_ui_project_knowledge_and_files/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /com_ui_project_decisions/ })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /com_ui_project_members/ })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /com_ui_project_activity/ })).toBeInTheDocument();

    expect(screen.getByText('com_ui_pinned')).toBeInTheDocument();
    expect(screen.getByText('Pinned roadmap chat')).toBeInTheDocument();
    expect(screen.getByText('Recent chat')).toBeInTheDocument();
  });

  it('edits and saves project instructions from the Instructions tab', async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await user.click(screen.getByRole('tab', { name: /com_ui_instructions/ }));
    const textarea = screen.getByRole('textbox', { name: 'com_ui_project_instructions' });
    expect(textarea).toHaveValue('Answer briefly.');

    await user.clear(textarea);
    await user.type(textarea, 'Always cite sources.');
    await user.click(screen.getByRole('button', { name: 'com_ui_save' }));

    await waitFor(() => expect(mockUpdateMutate).toHaveBeenCalled());
    expect(mockUpdateMutate.mock.calls[0][0]).toEqual({
      projectId: 'proj-1',
      instructions: 'Always cite sources.',
    });
  });

  it('renders read-only instructions for a viewer who cannot edit', async () => {
    const user = userEvent.setup();
    mockProjectQueryState = {
      data: { ...projectFixture, user: 'owner-2', members: [] },
      isLoading: false,
      isError: false,
    };
    renderWorkspace();

    await user.click(screen.getByRole('tab', { name: /com_ui_instructions/ }));
    expect(
      screen.queryByRole('textbox', { name: 'com_ui_project_instructions' }),
    ).not.toBeInTheDocument();
    expect(screen.getByText('Answer briefly.')).toBeInTheDocument();
  });

  it('lists linked knowledge and files and links an available collection', async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await user.click(screen.getByRole('tab', { name: /com_ui_project_knowledge_and_files/ }));
    expect(screen.getByText('Linked Handbook')).toBeInTheDocument();
    expect(screen.getByText('brief.pdf')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'com_ui_project_link: Handbook' }));
    await waitFor(() => expect(mockUpdateMutate).toHaveBeenCalled());
    expect(mockUpdateMutate.mock.calls[0][0]).toEqual({
      projectId: 'proj-1',
      knowledgeCollectionIds: ['k1', 'k2'],
    });
  });

  it('renders decisions, members and activity tabs', async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await user.click(screen.getByRole('tab', { name: /com_ui_project_decisions/ }));
    expect(screen.getByText('Ship in March')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: /com_ui_project_members/ }));
    await waitFor(() => expect(screen.getByText('teammate@example.com')).toBeInTheDocument());

    await user.click(screen.getByRole('tab', { name: /com_ui_project_activity/ }));
    expect(screen.getByText('com_ui_project_stat_chats')).toBeInTheDocument();
    expect(screen.getByText('com_ui_project_stat_members')).toBeInTheDocument();
  });

  it('toggles the project pin from the header when the user can edit', async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await user.click(screen.getByRole('button', { name: 'com_ui_project_pin' }));
    await waitFor(() => expect(mockUpdateMutate).toHaveBeenCalled());
    expect(mockUpdateMutate.mock.calls[0][0]).toEqual({ projectId: 'proj-1', pinned: true });
  });

  it('shows a retryable error when the project fails to load', async () => {
    mockProjectQueryState = { data: undefined, isLoading: false, isError: true };
    renderWorkspace();

    expect(screen.getByText('com_ui_project_load_error')).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'com_ui_retry' }));
    expect(mockRefetch).toHaveBeenCalled();
  });

  it('shows the not-found empty state with a way back to all projects', async () => {
    mockProjectQueryState = { data: undefined, isLoading: false, isError: false };
    renderWorkspace();

    expect(screen.getAllByText('com_ui_project_not_found').length).toBeGreaterThan(0);
    await userEvent.setup().click(screen.getByRole('button', { name: 'com_ui_all_projects' }));
    expect(mockNavigate).toHaveBeenCalledWith('/projects');
  });
});
