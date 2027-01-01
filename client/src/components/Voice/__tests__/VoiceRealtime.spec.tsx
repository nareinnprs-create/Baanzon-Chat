import { getDefaultStore } from 'jotai';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { VoicePendingToolApproval, VoiceStatus, VoiceToolCallState } from '../types';
import { VoiceRealtimeOverlay } from '../VoiceRealtime';
import { voiceRealtimeOpenAtom } from '../atoms';
import { VOICE_LABELS as L } from '../labels';

jest.mock('~/hooks/AuthContext', () => ({
  useAuthToken: () => 'tok-123',
}));

const mockSessionState = {
  status: 'connecting' as VoiceStatus,
  error: null as string | null,
  calls: 0,
  pendingToolApproval: null as VoicePendingToolApproval | null,
  toolCalls: [] as VoiceToolCallState[],
  confirmTool: jest.fn(),
};

jest.mock('~/hooks/useVoiceRealtime', () => {
  const React = jest.requireActual('react') as typeof import('react');
  const { useSetAtom } = jest.requireActual('jotai') as typeof import('jotai');
  const atoms = jest.requireActual('../atoms') as typeof import('../atoms');
  return {
    useVoiceRealtime: (onEnd: () => void) => {
      const setStatus = useSetAtom(atoms.voiceStatusAtom);
      const setError = useSetAtom(atoms.voiceErrorAtom);
      React.useEffect(() => {
        mockSessionState.calls += 1;
        setStatus(mockSessionState.status);
        setError(mockSessionState.error);
      }, [setStatus, setError]);
      return {
        end: onEnd,
        toggleMuted: jest.fn(),
        setVoice: jest.fn(),
        confirmTool: mockSessionState.confirmTool,
        pendingToolApproval: mockSessionState.pendingToolApproval,
        toolCalls: mockSessionState.toolCalls,
      };
    },
  };
});

jest.mock('~/utils/voice/primeAudio', () => ({
  primeAudio: jest.fn(),
}));

describe('VoiceRealtimeOverlay', () => {
  beforeEach(() => {
    mockSessionState.status = 'connecting';
    mockSessionState.error = null;
    mockSessionState.calls = 0;
    mockSessionState.pendingToolApproval = null;
    mockSessionState.toolCalls = [];
    mockSessionState.confirmTool.mockClear();
  });

  afterEach(() => {
    act(() => {
      getDefaultStore().set(voiceRealtimeOpenAtom, false);
    });
  });

  function openOverlay() {
    getDefaultStore().set(voiceRealtimeOpenAtom, true);
    return render(<VoiceRealtimeOverlay />);
  }

  it('focuses the dialog and closes on Escape', async () => {
    openOverlay();
    const dialog = screen.getByRole('dialog', { name: L.title });
    await waitFor(() => expect(dialog).toHaveFocus());

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(screen.queryByTestId('voice-realtime-overlay')).not.toBeInTheDocument();
  });

  it('offers a retry on error and reconnects from either retry or the orb', async () => {
    mockSessionState.status = 'error';
    mockSessionState.error = L.connectionFailed;
    openOverlay();

    expect(await screen.findByTestId('voice-realtime-error')).toHaveTextContent(L.connectionFailed);
    await waitFor(() => expect(mockSessionState.calls).toBe(1));

    fireEvent.click(screen.getByRole('button', { name: L.retry }));
    await waitFor(() => expect(mockSessionState.calls).toBe(2));

    await screen.findByTestId('voice-realtime-error');
    fireEvent.click(screen.getByTestId('diya-orb'));
    await waitFor(() => expect(mockSessionState.calls).toBe(3));
  });

  it('renders a pending tool approval panel and sends explicit approve/reject', async () => {
    mockSessionState.pendingToolApproval = {
      callId: 'call-1',
      toolName: 'task_create',
      approval: {
        category: 'side_effect',
        reason: 'This action changes your data and needs your confirmation.',
        allowedDecisions: ['approve', 'reject'],
      },
    };
    openOverlay();
    const panel = await screen.findByTestId('voice-tool-approval');
    expect(panel).toHaveTextContent('Approval needed');
    expect(panel).toHaveTextContent('task create');
    expect(panel).toHaveTextContent('This action changes your data and needs your confirmation.');
    expect(panel).toHaveTextContent('side_effect');

    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect(mockSessionState.confirmTool).toHaveBeenCalledWith('call-1', true);
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
    expect(mockSessionState.confirmTool).toHaveBeenCalledWith('call-1', false);
  });

  it('renders streamed tool call status lines', async () => {
    mockSessionState.toolCalls = [
      {
        callId: 'call-2',
        toolName: 'task_list',
        status: 'running',
        updatedAt: 1,
      },
    ];
    openOverlay();
    const status = await screen.findByTestId('voice-tool-status');
    expect(status).toHaveTextContent('task list');
    expect(status).toHaveTextContent('Running');
  });
});
