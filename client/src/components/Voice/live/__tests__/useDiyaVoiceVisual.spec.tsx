import { Provider as JotaiProvider, createStore } from 'jotai';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { VoiceTurnAttachment } from '~/components/Voice/types';
import useDiyaVoice from '~/hooks/useDiyaVoice';

const mockVadState = { level: 0, dispose: jest.fn() };

jest.mock('~/utils/voice', () => ({
  isDiyaVoiceSupported: () => true,
  createWebAudioVadSampler: () => ({
    sampler: { sample: () => mockVadState.level, dispose: mockVadState.dispose },
    close: () => undefined,
  }),
  createVoiceActivityDetector: () => ({
    push: (level: number) => (level > 0.5 ? 'speech-start' : 'speech-end'),
  }),
}));

class FakeRecorder {
  static instances: FakeRecorder[] = [];
  state: 'inactive' | 'recording' = 'inactive';
  mimeType = 'audio/webm';
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;

  constructor(
    public stream: unknown,
    public options?: unknown,
  ) {
    FakeRecorder.instances.push(this);
  }

  static isTypeSupported(): boolean {
    return true;
  }

  start(): void {
    this.state = 'recording';
  }

  stop(): void {
    this.state = 'inactive';
    this.ondataavailable?.({
      data: new Blob([new Uint8Array(4096)], { type: 'audio/webm' }),
    });
    this.onstop?.();
  }
}

class FakeAudio {
  onended: (() => void) | null = null;
  onerror: (() => void) | null = null;
  src = '';
  muted = false;

  play(): Promise<void> {
    return Promise.resolve();
  }

  pause(): void {}

  removeAttribute(): void {
    this.src = '';
  }

  load(): void {}
}

function installBrowserFakes(): void {
  const track = { stop: jest.fn() };
  Object.defineProperty(navigator, 'mediaDevices', {
    value: {
      getUserMedia: jest.fn(() =>
        Promise.resolve({ getTracks: () => [track], getAudioTracks: () => [track] }),
      ),
    },
    configurable: true,
  });
  (globalThis as unknown as { MediaRecorder: unknown }).MediaRecorder = FakeRecorder;
  (globalThis as unknown as { Audio: unknown }).Audio = FakeAudio;
  Object.defineProperty(URL, 'createObjectURL', { value: () => 'blob:voice', configurable: true });
  Object.defineProperty(URL, 'revokeObjectURL', { value: () => undefined, configurable: true });
}

describe('useDiyaVoice live visual attachment', () => {
  beforeEach(() => {
    installBrowserFakes();
    FakeRecorder.instances = [];
    mockVadState.level = 0;
    (globalThis as unknown as { fetch: jest.Mock }).fetch = jest.fn((url: string) => {
      if (url.includes('/api/voice/stt')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ text: 'what is on my screen', language: 'en' }),
        });
      }
      if (url.includes('/api/voice/tts')) {
        return Promise.resolve({ ok: true, blob: () => Promise.resolve(new Blob(['wav'])) });
      }
      return Promise.resolve({ ok: false, json: () => Promise.resolve({}) });
    });
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('passes live frames to the turn and tags the user transcript line', async () => {
    const attachment: VoiceTurnAttachment = {
      frames: [{ image: 'data:image/jpeg;base64,AAAA', mimeType: 'image/jpeg', source: 'screen' }],
      sources: ['screen'],
    };
    const turn = jest.fn(() => Promise.resolve('It is a settings page.'));
    const store = createStore();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <JotaiProvider store={store}>{children}</JotaiProvider>
    );
    const { result } = renderHook(
      () =>
        useDiyaVoice({
          turn,
          token: 'tok',
          captureTurnAttachment: () => attachment,
        }),
      { wrapper },
    );

    await act(async () => {
      await result.current.start();
    });
    expect(result.current.status).toBe('listening');

    mockVadState.level = 0.9;
    await waitFor(() => expect(FakeRecorder.instances.length).toBe(1), { timeout: 2000 });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 400));
    });
    mockVadState.level = 0;

    await waitFor(() => expect(turn).toHaveBeenCalled(), { timeout: 4000 });
    expect(turn).toHaveBeenCalledWith(
      'what is on my screen',
      expect.any(Array),
      expect.any(AbortSignal),
      'en',
      attachment,
    );
    await waitFor(() => {
      const userLine = result.current.transcripts.find((line) => line.role === 'user');
      expect(userLine?.visual).toEqual({
        sources: ['screen'],
        frames: 1,
        thumbnail: 'data:image/jpeg;base64,AAAA',
      });
    });
  });
});
