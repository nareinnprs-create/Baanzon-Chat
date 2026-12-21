import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { CollabRoom } from '../types';
import CollaborationWorkspace from '../CollaborationWorkspace';
import { AuthContext } from '~/hooks/AuthContext';

const mockShowToast = jest.fn();
jest.mock('@librechat/client', () => {
  const actual = jest.requireActual('@librechat/client');
  return { ...actual, useToastContext: () => ({ showToast: mockShowToast }) };
});

const mockListCollabRooms = jest.fn();
const mockCreateCollabRoom = jest.fn();
const mockGetCollabRoom = jest.fn();
const mockListCollabComments = jest.fn();
const mockListCollabActivity = jest.fn();
const mockUpdateCollabPresence = jest.fn();
const mockLeaveCollabRoom = jest.fn();

jest.mock('../api', () => ({
  listCollabRooms: (...args: unknown[]) => mockListCollabRooms(...args),
  createCollabRoom: (...args: unknown[]) => mockCreateCollabRoom(...args),
  getCollabRoom: (...args: unknown[]) => mockGetCollabRoom(...args),
  listCollabComments: (...args: unknown[]) => mockListCollabComments(...args),
  listCollabActivity: (...args: unknown[]) => mockListCollabActivity(...args),
  addCollabComment: jest.fn(),
  resolveCollabComment: jest.fn(),
  deleteCollabComment: jest.fn(),
  updateCollabDraft: jest.fn(),
  updateCollabPresence: (...args: unknown[]) => mockUpdateCollabPresence(...args),
  leaveCollabRoom: (...args: unknown[]) => mockLeaveCollabRoom(...args),
  inviteCollabMember: jest.fn(),
  removeCollabMember: jest.fn(),
  getCollabConflictDraft: jest.fn(),
  getCollabErrorStatus: () => undefined,
  getCollabErrorMessage: () => null,
  collabEventsUrl: (roomId: string, last?: number | null) =>
    `/api/collab/rooms/${roomId}/events${last != null ? `?lastEventId=${last}` : ''}`,
  getCollabDraft: jest.fn(),
  postCollabActivity: jest.fn(),
  isCollabAnchor: jest.fn(),
}));

jest.mock('../hooks/useCollabStream', () => ({
  useCollabStream: () => 'connected',
}));

function makeRoom(id: string, name: string): CollabRoom {
  return {
    id,
    name,
    description: `${name} description`,
    conversationId: null,
    projectId: 'proj-1',
    workspaceId: null,
    owner: 'user-1',
    role: 'owner',
    members: [{ userId: 'user-1', role: 'owner', name: 'Alice' }],
    draft: { content: '', revision: 0, updatedBy: null, updatedAt: null },
    eventSeq: 0,
    lastActivityAt: '2026-01-01T00:00:00.000Z',
  };
}

function renderWorkspace() {
  return render(
    <AuthContext.Provider
      value={{ user: { id: 'user-1', name: 'Alice' }, token: 'token-1' } as never}
    >
      <CollaborationWorkspace />
    </AuthContext.Provider>,
  );
}

beforeEach(() => {
  const rooms = [makeRoom('room-1', 'Launch room')];
  mockListCollabRooms.mockResolvedValue({ rooms });
  mockGetCollabRoom.mockImplementation(async (roomId: string) => ({
    room: rooms.find((room) => room.id === roomId) ?? rooms[0],
    presence: [],
  }));
  mockListCollabComments.mockResolvedValue({ comments: [] });
  mockListCollabActivity.mockResolvedValue({ events: [], lastSeq: 0, roomSeq: 0 });
  mockUpdateCollabPresence.mockResolvedValue({
    presence: {
      userId: 'user-1',
      displayName: 'Alice',
      status: 'active',
      anchor: null,
      lastSeenAt: '2026-01-01T00:00:00.000Z',
    },
  });
  mockLeaveCollabRoom.mockResolvedValue({ left: true });
  mockCreateCollabRoom.mockImplementation(async (input: { name: string }) => ({
    room: makeRoom('room-2', input.name),
  }));
});

describe('CollaborationWorkspace', () => {
  it('lists rooms, selects the first room and renders its panel', async () => {
    renderWorkspace();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Launch room/ })).toBeInTheDocument(),
    );
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Launch room' })).toBeInTheDocument(),
    );
    expect(screen.getByTestId('collab-room-panel')).toBeInTheDocument();
    expect(mockListCollabRooms).toHaveBeenCalledWith({
      projectId: undefined,
      conversationId: undefined,
    });
  });

  it('creates a room from the dialog and selects it', async () => {
    renderWorkspace();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Launch room/ })).toBeInTheDocument(),
    );

    fireEvent.click(screen.getByRole('button', { name: 'New room' }));
    await waitFor(() => expect(screen.getByLabelText('Room name')).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText('Room name'), { target: { value: 'Design review' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create room' }));

    await waitFor(() =>
      expect(mockCreateCollabRoom).toHaveBeenCalledWith({
        name: 'Design review',
        description: '',
        projectId: null,
        conversationId: null,
      }),
    );
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Design review/ })).toBeInTheDocument(),
    );
  });

  it('shows the empty state when the user has no rooms', async () => {
    mockListCollabRooms.mockResolvedValue({ rooms: [] });
    renderWorkspace();
    await waitFor(() =>
      expect(screen.getAllByText('No collaboration rooms yet').length).toBeGreaterThan(0),
    );
  });
});
