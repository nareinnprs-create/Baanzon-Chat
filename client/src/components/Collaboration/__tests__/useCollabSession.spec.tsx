/* eslint-disable i18next/no-literal-string */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { CollabComment, CollabRoom, CollabStreamStatus } from '../types';
import { useCollabSessionContext } from '../hooks/useCollabSession';
import CollabRoomProvider from '../CollabRoomProvider';
import { AuthContext } from '~/hooks/AuthContext';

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

let mockStreamStatus: CollabStreamStatus = 'connected';
jest.mock('../hooks/useCollabStream', () => ({
  useCollabStream: () => mockStreamStatus,
}));

const roomFixture: CollabRoom = {
  id: 'room-1',
  name: 'Launch room',
  description: 'Coordinate launch',
  conversationId: 'convo-1',
  projectId: null,
  workspaceId: null,
  owner: 'user-1',
  role: 'owner',
  members: [
    { userId: 'user-1', role: 'owner', name: 'Alice' },
    { userId: 'user-2', role: 'editor', name: 'Bob' },
  ],
  draft: {
    content: 'v1',
    revision: 1,
    updatedBy: 'user-1',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  eventSeq: 3,
  lastActivityAt: '2026-01-01T00:00:00.000Z',
};

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function SessionProbe() {
  const session = useCollabSessionContext();
  return (
    <div>
      <div data-testid="loading">{String(session.loading)}</div>
      <div data-testid="room">{session.room?.name ?? ''}</div>
      <div data-testid="draft">
        {session.room?.draft.content ?? ''}:{session.room?.draft.revision ?? 0}
      </div>
      <div data-testid="comments">
        {session.comments
          .map((comment) => `${comment.id}:${comment.body}:${comment.resolved}`)
          .join('|')}
      </div>
      <div data-testid="presence">
        {session.presence.map((entry) => `${entry.userId}:${entry.status}`).join('|')}
      </div>
      <div data-testid="activity">{session.activity.map((entry) => entry.seq).join(',')}</div>
      <button type="button" onClick={() => void session.addComment({ body: 'New comment' })}>
        add-comment
      </button>
      <button type="button" onClick={() => void session.saveDraft('local edit')}>
        save-draft
      </button>
      <button type="button" onClick={() => void session.refresh()}>
        refresh
      </button>
    </div>
  );
}

function renderSession(pollIntervalMs = 5000) {
  return render(
    <AuthContext.Provider
      value={{ user: { id: 'user-1', name: 'Alice' }, token: 'token-1' } as never}
    >
      <CollabRoomProvider
        roomId="room-1"
        pollIntervalMs={pollIntervalMs}
        presenceHeartbeatMs={60000}
      >
        <SessionProbe />
      </CollabRoomProvider>
    </AuthContext.Provider>,
  );
}

const presenceFixture = [
  {
    userId: 'user-2',
    displayName: 'Bob',
    status: 'typing' as const,
    anchor: null,
    lastSeenAt: '2026-01-01T00:00:00.000Z',
  },
];

beforeEach(() => {
  mockStreamStatus = 'connected';
  mockGetCollabRoom.mockResolvedValue({ room: roomFixture, presence: presenceFixture });
  mockListCollabComments.mockResolvedValue({ comments: [] });
  mockListCollabActivity.mockResolvedValue({
    events: [
      {
        id: 'e1',
        roomId: 'room-1',
        seq: 1,
        type: 'activity',
        actor: 'user-2',
        payload: { kind: 'note' },
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    lastSeq: 1,
    roomSeq: 3,
  });
  mockUpdateCollabPresence.mockResolvedValue({ presence: presenceFixture[0] });
  mockLeaveCollabRoom.mockResolvedValue({ left: true });
  mockUpdateCollabDraft.mockResolvedValue({
    draft: {
      content: 'local edit',
      revision: 2,
      updatedBy: 'user-1',
      updatedAt: '2026-01-02T00:00:00.000Z',
    },
  });
  mockGetCollabConflictDraft.mockReturnValue(null);
  mockAddCollabComment.mockResolvedValue({
    comment: {
      id: 'server-comment',
      roomId: 'room-1',
      author: 'user-1',
      body: 'New comment',
      parentId: null,
      anchor: null,
      resolved: false,
      resolvedBy: null,
      resolvedAt: null,
      createdAt: '2026-01-02T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
    } satisfies CollabComment,
  });
});

describe('useCollabSession', () => {
  it('loads the room, comments, presence and activity', async () => {
    renderSession();
    await waitFor(() => expect(screen.getByTestId('loading')).toHaveTextContent('false'), {
      timeout: 5000,
    });
    expect(screen.getByTestId('room')).toHaveTextContent('Launch room');
    expect(screen.getByTestId('presence')).toHaveTextContent('user-2:typing');
    expect(screen.getByTestId('activity')).toHaveTextContent('1');
    expect(screen.getByTestId('draft')).toHaveTextContent('v1:1');
    await waitFor(() => expect(mockUpdateCollabPresence).toHaveBeenCalled());
  });

  it('adds a comment optimistically and replaces it with the server row', async () => {
    const gate = deferred<{ comment: CollabComment }>();
    mockAddCollabComment.mockReturnValue(gate.promise);
    renderSession();
    await waitFor(() => expect(screen.getByTestId('loading')).toHaveTextContent('false'), {
      timeout: 5000,
    });

    fireEvent.click(screen.getByRole('button', { name: 'add-comment' }));
    expect(screen.getByTestId('comments').textContent).toContain('New comment');
    expect(screen.getByTestId('comments').textContent).toContain('temp-');

    await act(async () => {
      gate.resolve({
        comment: {
          id: 'server-comment',
          roomId: 'room-1',
          author: 'user-1',
          body: 'New comment',
          parentId: null,
          anchor: null,
          resolved: false,
          resolvedBy: null,
          resolvedAt: null,
          createdAt: '2026-01-02T00:00:00.000Z',
          updatedAt: '2026-01-02T00:00:00.000Z',
        },
      });
    });

    await waitFor(() =>
      expect(screen.getByTestId('comments').textContent).toContain(
        'server-comment:New comment:false',
      ),
    );
    expect(screen.getByTestId('comments').textContent).not.toContain('temp-');
  });

  it('rolls back an optimistic comment when the request fails', async () => {
    mockAddCollabComment.mockRejectedValue(new Error('network'));
    renderSession();
    await waitFor(() => expect(screen.getByTestId('loading')).toHaveTextContent('false'), {
      timeout: 5000,
    });

    fireEvent.click(screen.getByRole('button', { name: 'add-comment' }));
    await waitFor(() => expect(screen.getByTestId('comments')).toHaveTextContent(''));
    expect(mockShowToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: expect.stringContaining('Could not post the comment') }),
    );
  });

  it('updates the draft optimistically and surfaces a conflict with the server revision', async () => {
    const gate = deferred<{ draft: CollabRoom['draft'] }>();
    mockUpdateCollabDraft.mockReturnValue(gate.promise);
    renderSession();
    await waitFor(() => expect(screen.getByTestId('loading')).toHaveTextContent('false'), {
      timeout: 5000,
    });

    fireEvent.click(screen.getByRole('button', { name: 'save-draft' }));
    expect(screen.getByTestId('draft')).toHaveTextContent('local edit:2');
    await act(async () => {
      gate.resolve({
        draft: {
          content: 'local edit',
          revision: 2,
          updatedBy: 'user-1',
          updatedAt: '2026-01-02T00:00:00.000Z',
        },
      });
    });
    await waitFor(() => expect(screen.getByTestId('draft')).toHaveTextContent('local edit:2'));

    const conflictDraft = {
      content: 'server newer',
      revision: 5,
      updatedBy: 'user-2',
      updatedAt: '2026-01-03T00:00:00.000Z',
    };
    mockGetCollabConflictDraft.mockReturnValue(conflictDraft);
    mockUpdateCollabDraft.mockRejectedValue({
      response: { status: 409, data: { code: 'DRAFT_CONFLICT', draft: conflictDraft } },
    });
    fireEvent.click(screen.getByRole('button', { name: 'save-draft' }));
    await waitFor(() => expect(screen.getByTestId('draft')).toHaveTextContent('server newer:5'));
    expect(mockShowToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: expect.stringContaining('newer version') }),
    );
  });

  it('falls back to REST polling while the stream is disconnected', async () => {
    mockStreamStatus = 'disconnected';
    renderSession(20);
    await waitFor(() => expect(screen.getByTestId('room')).toHaveTextContent('Launch room'));
    const callsAfterLoad = mockGetCollabRoom.mock.calls.length;
    mockGetCollabRoom.mockResolvedValue({
      room: { ...roomFixture, name: 'Polled room' },
      presence: presenceFixture,
    });
    await waitFor(
      () => {
        expect(mockGetCollabRoom.mock.calls.length).toBeGreaterThan(callsAfterLoad);
        expect(screen.getByTestId('room')).toHaveTextContent('Polled room');
      },
      { timeout: 1000 },
    );
  });

  it('leaves presence on unmount', async () => {
    const { unmount } = renderSession();
    await waitFor(() => expect(screen.getByTestId('loading')).toHaveTextContent('false'), {
      timeout: 5000,
    });
    unmount();
    expect(mockLeaveCollabRoom).toHaveBeenCalledWith('room-1');
  });
});
