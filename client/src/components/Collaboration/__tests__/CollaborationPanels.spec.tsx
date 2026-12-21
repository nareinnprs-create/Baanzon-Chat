import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { CollabComment, CollabRoom } from '../types';
import CollabRoomProvider from '../CollabRoomProvider';
import SharedDraftEditor from '../SharedDraftEditor';
import { AuthContext } from '~/hooks/AuthContext';
import CommentsPanel from '../CommentsPanel';
import PresenceBar from '../PresenceBar';
import RoomPanel from '../RoomPanel';

const mockShowToast = jest.fn();
jest.mock('@librechat/client', () => {
  const actual = jest.requireActual('@librechat/client');
  return { ...actual, useToastContext: () => ({ showToast: mockShowToast }) };
});

const mockGetCollabRoom = jest.fn();
const mockListCollabComments = jest.fn();
const mockListCollabActivity = jest.fn();
const mockAddCollabComment = jest.fn();
const mockResolveCollabComment = jest.fn();
const mockDeleteCollabComment = jest.fn();
const mockUpdateCollabDraft = jest.fn();
const mockUpdateCollabPresence = jest.fn();
const mockLeaveCollabRoom = jest.fn();
const mockInviteCollabMember = jest.fn();
const mockRemoveCollabMember = jest.fn();
const mockGetCollabConflictDraft = jest.fn();

jest.mock('../api', () => ({
  getCollabRoom: (...args: unknown[]) => mockGetCollabRoom(...args),
  listCollabComments: (...args: unknown[]) => mockListCollabComments(...args),
  listCollabActivity: (...args: unknown[]) => mockListCollabActivity(...args),
  addCollabComment: (...args: unknown[]) => mockAddCollabComment(...args),
  resolveCollabComment: (...args: unknown[]) => mockResolveCollabComment(...args),
  deleteCollabComment: (...args: unknown[]) => mockDeleteCollabComment(...args),
  updateCollabDraft: (...args: unknown[]) => mockUpdateCollabDraft(...args),
  updateCollabPresence: (...args: unknown[]) => mockUpdateCollabPresence(...args),
  leaveCollabRoom: (...args: unknown[]) => mockLeaveCollabRoom(...args),
  inviteCollabMember: (...args: unknown[]) => mockInviteCollabMember(...args),
  removeCollabMember: (...args: unknown[]) => mockRemoveCollabMember(...args),
  getCollabConflictDraft: (...args: unknown[]) => mockGetCollabConflictDraft(...args),
  getCollabErrorStatus: () => undefined,
  getCollabErrorMessage: () => null,
  collabEventsUrl: (roomId: string, last?: number | null) =>
    `/api/collab/rooms/${roomId}/events${last != null ? `?lastEventId=${last}` : ''}`,
  createCollabRoom: jest.fn(),
  listCollabRooms: jest.fn(),
  getCollabDraft: jest.fn(),
  postCollabActivity: jest.fn(),
  isCollabAnchor: jest.fn(),
}));

jest.mock('../hooks/useCollabStream', () => ({
  useCollabStream: () => 'connected',
}));

const roomFixture: CollabRoom = {
  id: 'room-1',
  name: 'Launch room',
  description: 'Coordinate launch',
  conversationId: 'convo-1',
  projectId: 'proj-1',
  workspaceId: null,
  owner: 'user-1',
  role: 'owner',
  members: [
    { userId: 'user-1', role: 'owner', name: 'Alice' },
    { userId: 'user-2', role: 'editor', name: 'Bob', email: 'bob@example.com' },
  ],
  draft: {
    content: 'Initial notes',
    revision: 2,
    updatedBy: 'user-1',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  eventSeq: 4,
  lastActivityAt: '2026-01-01T00:00:00.000Z',
};

const commentsFixture: CollabComment[] = [
  {
    id: 'c1',
    roomId: 'room-1',
    author: 'user-2',
    body: 'First thought',
    parentId: null,
    anchor: { kind: 'message', messageId: 'msg-1', excerpt: 'quoted text' },
    resolved: false,
    resolvedBy: null,
    resolvedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'c2',
    roomId: 'room-1',
    author: 'user-1',
    body: 'Reply text',
    parentId: 'c1',
    anchor: null,
    resolved: false,
    resolvedBy: null,
    resolvedAt: null,
    createdAt: '2026-01-01T00:01:00.000Z',
    updatedAt: '2026-01-01T00:01:00.000Z',
  },
];

const presenceFixture = [
  {
    userId: 'user-2',
    displayName: 'Bob',
    status: 'typing' as const,
    anchor: null,
    lastSeenAt: '2026-01-01T00:00:00.000Z',
  },
];

function renderWithSession(ui: ReactNode) {
  return render(
    <AuthContext.Provider
      value={{ user: { id: 'user-1', name: 'Alice' }, token: 'token-1' } as never}
    >
      <CollabRoomProvider roomId="room-1" pollIntervalMs={60000} presenceHeartbeatMs={60000}>
        {ui}
      </CollabRoomProvider>
    </AuthContext.Provider>,
  );
}

beforeEach(() => {
  mockGetCollabRoom.mockResolvedValue({ room: roomFixture, presence: presenceFixture });
  mockListCollabComments.mockResolvedValue({ comments: commentsFixture });
  mockListCollabActivity.mockResolvedValue({
    events: [
      {
        id: 'e1',
        roomId: 'room-1',
        seq: 1,
        type: 'comment.created',
        actor: 'user-2',
        payload: {},
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    lastSeq: 1,
    roomSeq: 4,
  });
  mockUpdateCollabPresence.mockResolvedValue({ presence: presenceFixture[0] });
  mockLeaveCollabRoom.mockResolvedValue({ left: true });
  mockGetCollabConflictDraft.mockReturnValue(null);
  mockAddCollabComment.mockImplementation(
    async (_roomId: string, input: { body: string; anchor?: unknown }) => ({
      comment: {
        id: 'c-new',
        roomId: 'room-1',
        author: 'user-1',
        body: input.body,
        parentId: null,
        anchor: (input.anchor as CollabComment['anchor']) ?? null,
        resolved: false,
        resolvedBy: null,
        resolvedAt: null,
        createdAt: '2026-01-02T00:00:00.000Z',
        updatedAt: '2026-01-02T00:00:00.000Z',
      },
    }),
  );
  mockResolveCollabComment.mockImplementation(
    async (_roomId: string, commentId: string, resolved: boolean) => ({
      comment: {
        ...commentsFixture[0],
        id: commentId,
        resolved,
        resolvedBy: resolved ? 'user-1' : null,
        resolvedAt: resolved ? '2026-01-02T00:00:00.000Z' : null,
      },
    }),
  );
  mockDeleteCollabComment.mockResolvedValue({ deleted: true, deletedIds: ['c1', 'c2'] });
});

describe('PresenceBar', () => {
  it('announces typing activity and shows present members', async () => {
    renderWithSession(<PresenceBar />);
    await waitFor(() =>
      expect(screen.getByTestId('collab-presence-activity')).toHaveTextContent('Bob is typing…'),
    );
    expect(screen.getByLabelText(/Bob/)).toBeInTheDocument();
  });
});

describe('CommentsPanel', () => {
  it('renders threaded comments with anchors and resolves a comment', async () => {
    renderWithSession(<CommentsPanel />);
    await waitFor(() => expect(screen.getByText('First thought')).toBeInTheDocument());
    expect(screen.getByText('Reply text')).toBeInTheDocument();
    expect(screen.getByText(/msg-1/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Resolve: First thought/ }));
    await waitFor(() =>
      expect(mockResolveCollabComment).toHaveBeenCalledWith('room-1', 'c1', true),
    );
  });

  it('submits a comment with a block anchor', async () => {
    renderWithSession(<CommentsPanel />);
    await waitFor(() => expect(screen.getByLabelText('Comment')).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText('Comment'), { target: { value: 'Anchored note' } });
    fireEvent.change(screen.getByLabelText('Anchor'), { target: { value: 'block' } });
    fireEvent.change(screen.getByLabelText('Target ID'), { target: { value: 'block-9' } });
    fireEvent.change(screen.getByLabelText('Excerpt'), { target: { value: 'quoted' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add comment' }));

    await waitFor(() =>
      expect(mockAddCollabComment).toHaveBeenCalledWith('room-1', {
        body: 'Anchored note',
        parentId: null,
        anchor: { kind: 'block', blockId: 'block-9', excerpt: 'quoted' },
      }),
    );
    await waitFor(() => expect(screen.getByText('Anchored note')).toBeInTheDocument());
  });
});

describe('SharedDraftEditor', () => {
  it('saves optimistically and refreshes with the server draft on a conflict', async () => {
    const conflictDraft = {
      content: 'Server newer notes',
      revision: 5,
      updatedBy: 'user-2',
      updatedAt: '2026-01-03T00:00:00.000Z',
    };
    mockGetCollabConflictDraft.mockReturnValue(conflictDraft);
    mockUpdateCollabDraft.mockRejectedValue({
      response: { status: 409, data: { code: 'DRAFT_CONFLICT', draft: conflictDraft } },
    });

    renderWithSession(<SharedDraftEditor />);
    await waitFor(() => expect(screen.getByLabelText('Shared notes')).toHaveValue('Initial notes'));

    fireEvent.change(screen.getByLabelText('Shared notes'), {
      target: { value: 'My local draft' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));

    await waitFor(() =>
      expect(screen.getByTestId('collab-draft-conflict')).toHaveTextContent(
        'Someone saved a newer version',
      ),
    );
    expect(screen.getByLabelText('Shared notes')).toHaveValue('Server newer notes');
    expect(mockShowToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: expect.stringContaining('newer version') }),
    );
  });
});

describe('RoomPanel', () => {
  it('lists members and invites a teammate', async () => {
    mockInviteCollabMember.mockResolvedValue({
      room: roomFixture,
      members: [...roomFixture.members, { userId: 'user-3', role: 'commenter', name: 'Cara' }],
    });
    renderWithSession(<RoomPanel />);
    await waitFor(() => expect(screen.getByText('Launch room')).toBeInTheDocument());
    expect(screen.getByText('Bob')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Invite' }));
    await waitFor(() => expect(screen.getByLabelText('Email or username')).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText('Email or username'), {
      target: { value: 'cara@example.com' },
    });
    fireEvent.change(screen.getByLabelText('Role'), { target: { value: 'commenter' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send invite' }));

    await waitFor(() =>
      expect(mockInviteCollabMember).toHaveBeenCalledWith('room-1', {
        user: 'cara@example.com',
        role: 'commenter',
      }),
    );
  });
});
