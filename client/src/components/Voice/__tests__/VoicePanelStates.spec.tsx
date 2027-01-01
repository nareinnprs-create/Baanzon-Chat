import { RecoilRoot } from 'recoil';
import { Provider as JotaiProvider, createStore } from 'jotai';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { VoicePanelProps } from '../VoicePanel';
import type { VoiceTranscript } from '../types';
import { VOICE_LABELS as L } from '../labels';
import { LIVE_LABELS } from '../live/labels';
import VoicePanel from '../VoicePanel';

jest.mock('~/hooks/AuthContext', () => ({
  useAuthToken: () => 'tok-123',
}));

jest.mock('~/components/Chat/Menus/OpenSidebar', () => ({
  __esModule: true,
  default: () => <button data-testid="voice-open-sidebar-button" />,
}));

jest.mock('~/components/Voice/authFetch', () => ({
  voiceFetch: jest.fn(() => new Promise(() => undefined)),
}));

const mockVoice = {
  status: 'idle',
  supported: true,
  muted: false,
  bargeIn: false,
  micLevel: 0,
  transcripts: [] as VoiceTranscript[],
  error: null as string | null,
  start: jest.fn(() => Promise.resolve()),
  stop: jest.fn(),
  toggle: jest.fn(),
  setMuted: jest.fn(),
  interrupt: jest.fn(),
  canRetryTurn: false,
  retryTurn: jest.fn(),
  newSession: jest.fn(),
  endUtterance: jest.fn(),
};

jest.mock('~/hooks/useDiyaVoice', () => ({
  __esModule: true,
  default: () => mockVoice,
}));

function resetVoice(overrides: Partial<typeof mockVoice> = {}) {
  Object.assign(mockVoice, {
    status: 'idle',
    muted: false,
    bargeIn: false,
    micLevel: 0,
    transcripts: [],
    error: null,
    start: jest.fn(() => Promise.resolve()),
    stop: jest.fn(),
    toggle: jest.fn(),
    setMuted: jest.fn(),
    interrupt: jest.fn(),
    canRetryTurn: false,
    retryTurn: jest.fn(),
    newSession: jest.fn(),
    endUtterance: jest.fn(),
    ...overrides,
  });
}

function renderPanel(props: VoicePanelProps = {}) {
  const store = createStore();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <RecoilRoot>
      <JotaiProvider store={store}>{children}</JotaiProvider>
    </RecoilRoot>
  );
  return render(<VoicePanel {...props} />, { wrapper });
}

describe('VoicePanel unified states', () => {
  beforeEach(() => resetVoice());

  it('renders the page workspace with header, recent and help regions', () => {
    renderPanel();

    expect(screen.getByRole('region', { name: L.title })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: L.title })).toBeInTheDocument();
    expect(screen.getByText(L.description)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: L.recentHeading })).toBeInTheDocument();
    expect(screen.getByText(L.recentEmpty)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: L.helpTitle })).toBeInTheDocument();
    expect(screen.getByText(L.tipSpeak)).toBeInTheDocument();
  });

  it('renders speaking status, transcript, recent lines and interrupt control', () => {
    const lines: VoiceTranscript[] = [
      { id: 'u1', role: 'user', text: 'Tell me a story', final: true, at: 1 },
      { id: 'a1', role: 'assistant', text: 'Once upon a time', final: true, at: 2 },
    ];
    resetVoice({ status: 'speaking', transcripts: lines });
    renderPanel();

    expect(screen.getByTestId('voice-status')).toHaveTextContent(L.statusSpeaking);
    expect(screen.getByText('Tell me a story')).toBeInTheDocument();
    expect(screen.getAllByText('Once upon a time').length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: L.bargeIn })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: L.mute })).toBeInTheDocument();
    expect(screen.getByTestId('voice-waveform')).toBeInTheDocument();
  });

  it('shows unmute while muted', () => {
    resetVoice({ status: 'muted', muted: true });
    renderPanel();

    expect(screen.getByTestId('voice-status')).toHaveTextContent(L.statusMuted);
    expect(screen.getByRole('button', { name: L.unmute })).toHaveAttribute('aria-pressed', 'true');
  });

  it('surfaces quota messaging and retries from the error state', () => {
    resetVoice({ status: 'error', error: L.quotaReached });
    renderPanel();

    const alert = screen.getByTestId('voice-error');
    expect(alert).toHaveTextContent(L.quotaTitle);
    expect(alert).toHaveTextContent(L.quotaReached);
    fireEvent.click(screen.getByRole('button', { name: L.retry }));
    expect(mockVoice.start).toHaveBeenCalledTimes(1);
  });

  it('uses the compact overlay layout with close button and Escape handling', () => {
    resetVoice();
    const onClose = jest.fn();
    renderPanel({ variant: 'overlay', onClose });

    expect(screen.getByRole('button', { name: L.close })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: L.helpTitle })).not.toBeInTheDocument();
    expect(screen.getByTestId('voice-transcript-empty')).toHaveTextContent(L.transcriptEmpty);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('shows top status, privacy indicator, new session, continue-in-chat and end session controls', () => {
    resetVoice({ status: 'listening' });
    renderPanel();

    expect(screen.getByTestId('voice-privacy')).toHaveTextContent(L.privacyNote);
    expect(screen.getByTestId('voice-new-session')).toBeInTheDocument();
    expect(screen.getByTestId('voice-continue-chat')).toHaveAttribute('href', '/c/new');
    fireEvent.click(screen.getByRole('button', { name: L.endSession }));
    expect(mockVoice.stop).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('voice-new-session'));
    expect(mockVoice.newSession).toHaveBeenCalledTimes(1);
  });

  it('handles keyboard Space mute and P push-to-talk while ignoring editable targets', () => {
    resetVoice({ status: 'listening', muted: false });
    renderPanel();

    fireEvent.keyDown(document.body, { key: ' ' });
    expect(mockVoice.setMuted).toHaveBeenCalledWith(true);

    fireEvent.keyDown(document.body, { key: 'p' });
    fireEvent.keyUp(document.body, { key: 'p' });
    expect(mockVoice.endUtterance).toHaveBeenCalled();
    expect(mockVoice.stop).not.toHaveBeenCalled();
  });

  it('ends the utterance rather than the session on push-to-talk release', () => {
    resetVoice({ status: 'listening' });
    renderPanel();
    const ptt = screen.getByTestId('voice-ptt-button');
    fireEvent.pointerDown(ptt);
    fireEvent.pointerUp(ptt);
    expect(mockVoice.endUtterance).toHaveBeenCalledTimes(1);
    expect(mockVoice.stop).not.toHaveBeenCalled();
  });

  it('shows the session summary and pending action after a session ends', () => {
    const getSessionSummary = jest.fn(() => ({
      conversationId: 'conv-1',
      summary: 'Voice session: 2 exchanges.',
      actionItems: ['send the report'],
      language: 'en',
    }));
    const getPendingAction = jest.fn(() => ({
      actionId: 'a1',
      streamId: 'conv-1',
      payload: {
        type: 'tool_approval',
        action_requests: [{ tool_call_id: 't1', name: 'send_email' }],
        review_configs: [],
      },
    }));
    const turn = Object.assign(jest.fn(), { getSessionSummary, getPendingAction });
    const store = createStore();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <RecoilRoot>
        <JotaiProvider store={store}>{children}</JotaiProvider>
      </RecoilRoot>
    );
    resetVoice({
      status: 'listening',
      transcripts: [
        { id: 'u1', role: 'user', text: 'send it', final: true, at: 1 },
        { id: 'a1', role: 'assistant', text: 'Done.', final: true, at: 2 },
      ],
    });
    const lines = [
      { id: 'u1', role: 'user' as const, text: 'send it', final: true, at: 1 },
      { id: 'a1', role: 'assistant' as const, text: 'Done.', final: true, at: 2 },
    ];
    const { rerender } = render(<VoicePanel turn={turn as never} />, { wrapper });
    resetVoice({ status: 'idle', transcripts: lines });
    rerender(<VoicePanel turn={turn as never} />);
    const panel = screen.getByTestId('voice-session-summary');
    expect(panel).toHaveTextContent('Voice session: 2 exchanges.');
    expect(panel).toHaveTextContent('send the report');
    expect(panel).toHaveTextContent('send email');
    expect(panel).not.toHaveTextContent('Allow');
    expect(screen.getByTestId('voice-pending-action-link')).toHaveAttribute('href', '/c/new');
  });

  it('hides visual controls when the server reports voice.visual disabled', async () => {
    const { voiceFetch } = jest.requireMock('~/components/Voice/authFetch') as {
      voiceFetch: jest.Mock;
    };
    voiceFetch.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ remainingSeconds: 60, features: { visual: false } }),
    });
    resetVoice();
    renderPanel();
    await waitFor(() => expect(voiceFetch).toHaveBeenCalled());
    await waitFor(() =>
      expect(screen.queryByTestId('voice-live-controls')).not.toBeInTheDocument(),
    );
    expect(screen.queryByRole('button', { name: LIVE_LABELS.cameraStart })).not.toBeInTheDocument();
    voiceFetch.mockImplementation(() => new Promise(() => undefined));
  });

  it('offers retry for a failed turn while the session is still live', () => {
    resetVoice({
      status: 'listening',
      error: L.turnUnavailable,
      canRetryTurn: true,
    });
    renderPanel();

    fireEvent.click(screen.getByRole('button', { name: L.retry }));
    expect(mockVoice.retryTurn).toHaveBeenCalledTimes(1);
    expect(mockVoice.start).not.toHaveBeenCalled();
  });

  it('shows the visual consent sheet before starting camera capture', () => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: jest.fn(), getDisplayMedia: jest.fn() },
    });
    resetVoice();
    renderPanel();

    fireEvent.click(screen.getByRole('button', { name: LIVE_LABELS.cameraStart }));
    expect(screen.getByTestId('voice-visual-consent')).toHaveTextContent(L.consentTitle);
    Reflect.deleteProperty(navigator, 'mediaDevices');
  });
});
