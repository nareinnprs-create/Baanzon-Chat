import { getDefaultStore } from 'jotai';
import { fireEvent, render, screen } from '@testing-library/react';
import HeaderVoiceButton from '../HeaderVoiceButton';
import { voiceRealtimeOpenAtom } from '../atoms';
import { VOICE_LABELS as L } from '../labels';

jest.mock('~/hooks/AuthContext', () => ({
  useAuthToken: () => 'tok-123',
}));

jest.mock('~/hooks/useVoiceRealtime', () => ({
  CAPTURE_RATE: 16000,
  PLAYBACK_RATE: 24000,
  useVoiceRealtime: (onEnd: () => void) => ({
    end: onEnd,
    toggleMuted: jest.fn(),
    setVoice: jest.fn(),
    setHolding: jest.fn(),
    confirmTool: jest.fn(),
    pendingToolApproval: null,
    toolCalls: [],
  }),
}));

jest.mock('~/components/Voice/useDiyaChatTurn', () => ({
  __esModule: true,
  default: () => jest.fn(),
}));

jest.mock('~/utils/voice/primeAudio', () => ({
  primeAudio: jest.fn(),
}));

jest.mock('~/utils/voice/output', () => ({
  primeOutput: jest.fn(),
}));

describe('HeaderVoiceButton WebSocket surface', () => {
  beforeEach(() => {
    getDefaultStore().set(voiceRealtimeOpenAtom, false);
  });

  it('mounts the direct WebSocket overlay when ?voiceTransport=ws is set', () => {
    window.history.replaceState(null, '', '/c/new?voiceTransport=ws');
    render(<HeaderVoiceButton />);
    fireEvent.click(screen.getByRole('button', { name: L.title }));
    expect(screen.getByTestId('voice-realtime-overlay')).toBeInTheDocument();
    expect(screen.queryByTestId('voice-overlay')).not.toBeInTheDocument();
  });

  it('keeps the unified Diya overlay as the default surface', () => {
    window.history.replaceState(null, '', '/c/new');
    render(<HeaderVoiceButton />);
    fireEvent.click(screen.getByRole('button', { name: L.title }));
    expect(screen.getByTestId('voice-overlay')).toBeInTheDocument();
    expect(screen.queryByTestId('voice-realtime-overlay')).not.toBeInTheDocument();
  });
});
