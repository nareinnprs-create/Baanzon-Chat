import { getDefaultStore } from 'jotai';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { VoiceStatus } from '../types';
import { VoiceRealtimeOverlay } from '../VoiceRealtime';
import { voiceRealtimeOpenAtom } from '../atoms';
import { VOICE_LABELS as L } from '../labels';

const mockSessionState = {
  status: 'connecting' as VoiceStatus,
  error: null as string | null,
  calls: 0,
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
});
