import { RecoilRoot } from 'recoil';
import { Provider as JotaiProvider, createStore } from 'jotai';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { VoicePanelProps } from '../../VoicePanel';
import type { VoiceTranscript } from '../../types';
import { LIVE_LABELS as L } from '../labels';
import { VOICE_LABELS } from '../../labels';
import VoicePanel from '../../VoicePanel';

jest.mock('~/hooks/AuthContext', () => ({
  useAuthToken: () => 'tok-123',
}));

jest.mock('~/components/Chat/Menus/OpenSidebar', () => ({
  __esModule: true,
  default: () => <button data-testid="voice-open-sidebar-button" />,
}));

jest.mock('~/components/Voice/authFetch', () => ({
  voiceFetch: (url: string, init: RequestInit) => fetch(url, init),
}));

const mockVoiceState = {
  options: null as {
    turn?: (...args: unknown[]) => Promise<string>;
    captureTurnAttachment?: () => unknown;
  } | null,
  voice: {
    status: 'idle' as const,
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
  },
};

jest.mock('~/hooks/useDiyaVoice', () => ({
  __esModule: true,
  default: (options: typeof mockVoiceState.options) => {
    mockVoiceState.options = options;
    return mockVoiceState.voice;
  },
}));

function installMediaFakes() {
  const track = {
    stop: jest.fn(),
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
  };
  const stream = {
    getTracks: () => [track],
    getVideoTracks: () => [track],
  } as unknown as MediaStream;
  Object.defineProperty(navigator, 'mediaDevices', {
    value: { getUserMedia: jest.fn().mockResolvedValue(stream) },
    configurable: true,
  });
  jest.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  jest.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
  Object.defineProperty(HTMLVideoElement.prototype, 'videoWidth', {
    configurable: true,
    get: () => 640,
  });
  Object.defineProperty(HTMLVideoElement.prototype, 'videoHeight', {
    configurable: true,
    get: () => 480,
  });
  jest
    .spyOn(HTMLCanvasElement.prototype, 'getContext')
    .mockReturnValue({ drawImage: jest.fn() } as unknown as CanvasRenderingContext2D);
  jest
    .spyOn(HTMLCanvasElement.prototype, 'toDataURL')
    .mockReturnValue('data:image/jpeg;base64,AAAA');
  return track;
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

describe('VoicePanel live visual integration', () => {
  beforeEach(() => {
    mockVoiceState.options = null;
    mockVoiceState.voice.transcripts = [];
    mockVoiceState.voice.status = 'idle';
    (globalThis as unknown as { fetch: jest.Mock }).fetch = jest.fn((url: string) => {
      if (String(url).includes('/api/voice/config')) {
        return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({}) });
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ reply: 'I can see it.' }),
      });
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    Reflect.deleteProperty(navigator, 'mediaDevices');
    Reflect.deleteProperty(globalThis, 'fetch');
  });

  it('mounts live controls, wires captureTurnAttachment and shows the camera preview', async () => {
    const track = installMediaFakes();
    renderPanel();

    expect(screen.getByTestId('voice-live-controls')).toBeInTheDocument();
    expect(typeof mockVoiceState.options?.captureTurnAttachment).toBe('function');
    expect(mockVoiceState.options?.captureTurnAttachment?.()).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: L.cameraStart }));
    // Visual consent is required before the browser camera prompt opens.
    expect(screen.getByTestId('voice-visual-consent')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: VOICE_LABELS.consentCamera }));

    await waitFor(() =>
      expect(screen.getByTestId('voice-live-status')).toHaveTextContent(L.statusCamera),
    );
    expect(screen.getByRole('img', { name: L.previewCamera })).toBeInTheDocument();
    expect(mockVoiceState.options?.captureTurnAttachment?.()).toEqual({
      frames: [{ image: 'data:image/jpeg;base64,AAAA', mimeType: 'image/jpeg', source: 'camera' }],
      sources: ['camera'],
    });

    fireEvent.click(screen.getByRole('button', { name: L.cameraStop }));
    expect(track.stop).toHaveBeenCalledTimes(1);
    expect(mockVoiceState.options?.captureTurnAttachment?.()).toBeNull();
  });

  it('routes visual attachments to the live vision endpoint and text-only turns to Diya', async () => {
    renderPanel();
    const turn = mockVoiceState.options?.turn;
    expect(turn).toBeDefined();
    const signal = new AbortController().signal;
    const attachment = {
      frames: [{ image: 'data:image/jpeg;base64,AAAA', mimeType: 'image/jpeg', source: 'camera' }],
      sources: ['camera'],
    };

    await turn?.('what is this', [], signal, 'en', attachment);
    expect(globalThis.fetch).toHaveBeenCalledWith(
      '/api/voice/live/turn',
      expect.objectContaining({ method: 'POST' }),
    );
    const liveCall = (globalThis.fetch as unknown as jest.Mock).mock.calls.find(
      ([url]) => String(url) === '/api/voice/live/turn',
    );
    expect(JSON.parse(String(liveCall?.[1]?.body))).toMatchObject({
      text: 'what is this',
      frames: attachment.frames,
    });

    await turn?.('hello', [], signal, 'en');
    expect(globalThis.fetch).toHaveBeenCalledWith(
      '/api/diya/turn',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('renders a visual context badge on user transcript lines', () => {
    mockVoiceState.voice.transcripts = [
      {
        id: 'u1',
        role: 'user',
        text: 'Read this page',
        final: true,
        at: 1,
        visual: { sources: ['screen'], frames: 1 },
      },
    ];
    renderPanel();

    expect(screen.getByTestId('voice-transcript-visual-badge')).toHaveTextContent(L.badgeScreen);
  });
});
