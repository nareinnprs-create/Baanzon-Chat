import { Provider as JotaiProvider, createStore } from 'jotai';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import useDiyaVoice, { DIYA_TURN_TIMEOUT_MS } from '~/hooks/useDiyaVoice';
import { createDiyaTextStream } from '~/hooks/Chat/diyaChatBridge';
import { voiceTranscriptsAtom } from '~/components/Voice/atoms';
import { setOrbContextToken } from '~/components/Voice/api';
import { getFallbackPlayer } from '~/utils/voice/output';

/**
 * Drives the Diya Orb state machine with fakes for the microphone, recorder,
 * server STT/TTS fetches and audio playback. The VAD interval reads the mocked
 * sampler level, which starts and stops recording; the transcript drives the
 * turn seam; the reply is synthesized and played by the server-audio path.
 */

const mockVadState = {
  level: 0,
  dispose: jest.fn(),
};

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
    // The session ignores recordings under 1200 bytes as noise.
    this.ondataavailable?.({
      data: new Blob([new Uint8Array(4096)], { type: 'audio/webm' }),
    });
    this.onstop?.();
  }
}

const audioState = { instances: [] as FakeAudio[], played: 0 };

class FakeAudio {
  onended: (() => void) | null = null;
  onerror: (() => void) | null = null;
  src = '';
  muted = false;
  constructor(_src?: string) {
    audioState.instances.push(this);
  }

  play(): Promise<void> {
    audioState.played += 1;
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

function renderVoice(overrides: Parameters<typeof useDiyaVoice>[0] = {}) {
  const store = createStore();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <JotaiProvider store={store}>{children}</JotaiProvider>
  );
  const turn = jest.fn(() => Promise.resolve('Hello from Diya.'));
  const view = renderHook(() => useDiyaVoice({ turn, token: 'tok', ...overrides }), { wrapper });
  return { ...view, turn, store };
}

function mockFetch(): jest.Mock {
  return jest.fn((url: string) => {
    if (url.includes('/api/voice/stt')) {
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ text: 'hello diya', language: 'en' }),
      });
    }
    if (url.includes('/api/voice/tts')) {
      return Promise.resolve({ ok: true, blob: () => Promise.resolve(new Blob(['wav'])) });
    }
    return Promise.resolve({ ok: false, json: () => Promise.resolve({}) });
  });
}

function ttsTexts(fetchMock: jest.Mock): string[] {
  return fetchMock.mock.calls
    .filter(([url]) => String(url) === '/api/voice/tts')
    .map(([, init]) => JSON.parse(String((init as RequestInit | undefined)?.body)).text as string);
}

async function triggerTurn(result: { current: ReturnType<typeof useDiyaVoice> }) {
  mockVadState.level = 0.9;
  await waitFor(() => expect(FakeRecorder.instances.length).toBeGreaterThan(0), { timeout: 2000 });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 400));
  });
  mockVadState.level = 0;
  void result;
}

/** Ends the current sentence playback (the audio element is a module singleton). */
async function releasePlayback() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  const player = getFallbackPlayer();
  act(() => {
    player?.onended?.(new Event('ended'));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe('useDiyaVoice (server audio)', () => {
  let fetchMock: jest.Mock;

  beforeEach(() => {
    installBrowserFakes();
    FakeRecorder.instances = [];
    audioState.instances = [];
    mockVadState.level = 0;
    fetchMock = mockFetch();
    (globalThis as unknown as { fetch: jest.Mock }).fetch = fetchMock;
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('starts a listening session with the microphone', async () => {
    const { result } = renderVoice();
    await act(async () => {
      await result.current.start();
    });
    expect(result.current.status).toBe('listening');
    expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalled();
  });

  it('stops the sentence loop when the user barges in mid-reply', async () => {
    const { result } = renderVoice({
      turn: jest.fn(() => Promise.resolve('First part. Second part.')),
    });
    await act(async () => {
      await result.current.start();
    });

    mockVadState.level = 0.9;
    await waitFor(() => expect(FakeRecorder.instances.length).toBe(1), { timeout: 2000 });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 400));
    });
    mockVadState.level = 0;

    // First sentence is playing; interrupt before the second is synthesized.
    const ttsCalls = () =>
      fetchMock.mock.calls.filter(([url]) => String(url) === '/api/voice/tts').length;
    await waitFor(() => expect(ttsCalls()).toBe(1), { timeout: 4000 });
    await waitFor(() => expect(result.current.status).toBe('speaking'), { timeout: 2000 });

    mockVadState.level = 0.9;
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 650));
    });
    await waitFor(() => expect(result.current.status).toBe('listening'), { timeout: 2000 });

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 150));
    });
    expect(ttsCalls()).toBe(1);
  });

  it('ignores a single noise spike while she speaks (no self barge-in)', async () => {
    const { result } = renderVoice({
      turn: jest.fn(() => Promise.resolve('A longer answer that keeps playing.')),
    });
    await act(async () => {
      await result.current.start();
    });

    mockVadState.level = 0.9;
    await waitFor(() => expect(FakeRecorder.instances.length).toBe(1), { timeout: 2000 });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 400));
    });
    mockVadState.level = 0;

    await waitFor(() => expect(result.current.status).toBe('speaking'), { timeout: 4000 });

    // One 100ms window above the threshold must not cut her off.
    mockVadState.level = 0.9;
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 120));
    });
    mockVadState.level = 0;
    expect(result.current.status).toBe('speaking');
  });

  it('surfaces an error instead of staying silent when synthesis fails', async () => {
    const { result } = renderVoice();
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/api/voice/stt')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ text: 'hello', language: 'en' }),
        });
      }
      return Promise.resolve({ ok: false, status: 502, json: () => Promise.resolve({}) });
    });

    await act(async () => {
      await result.current.start();
    });
    mockVadState.level = 0.9;
    await waitFor(() => expect(FakeRecorder.instances.length).toBe(1), { timeout: 2000 });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 400));
    });
    mockVadState.level = 0;

    await waitFor(() => expect(result.current.error).not.toBeNull(), { timeout: 4000 });
    expect(result.current.status).toBe('listening');
  });

  it('stops the session and releases the microphone', async () => {
    const { result } = renderVoice();
    await act(async () => {
      await result.current.start();
    });
    act(() => {
      result.current.stop();
    });
    expect(result.current.status).toBe('idle');
  });

  it('surfaces a distinct device-in-use microphone error', async () => {
    const busy = Object.assign(new Error('busy'), { name: 'NotReadableError' });
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia: jest.fn(() => Promise.reject(busy)) },
      configurable: true,
    });
    const { result } = renderVoice();
    await act(async () => {
      await result.current.start();
    });
    expect(result.current.status).toBe('error');
    expect(result.current.error).toBeTruthy();
  });

  it('fails closed with an offline state when the browser is offline', async () => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
    try {
      const { result } = renderVoice();
      await act(async () => {
        await result.current.start();
      });
      expect(result.current.status).toBe('offline');
      expect(result.current.error).toBeTruthy();
    } finally {
      Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true });
    }
  });

  it('uses a 180s turn timeout and keeps a chat turn alive until it resolves', async () => {
    expect(DIYA_TURN_TIMEOUT_MS).toBe(180000);
    let resolveTurn: ((reply: string) => void) | undefined;
    let capturedSignal: AbortSignal | undefined;
    const turn = jest.fn((_text: string, _history: unknown, signal: AbortSignal) => {
      capturedSignal = signal;
      return new Promise<string>((resolve) => {
        resolveTurn = resolve;
      });
    });
    const { result } = renderVoice({ turn, turnTimeoutMs: 1500 });
    await act(async () => {
      await result.current.start();
    });
    mockVadState.level = 0.9;
    await waitFor(() => expect(FakeRecorder.instances.length).toBe(1), { timeout: 2000 });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 400));
    });
    mockVadState.level = 0;
    await waitFor(() => expect(turn).toHaveBeenCalledTimes(1), { timeout: 4000 });
    expect(capturedSignal?.aborted).toBe(false);

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 100));
    });
    expect(capturedSignal?.aborted).toBe(false);
    expect(result.current.error).toBeNull();

    resolveTurn?.('A long agent answer.');
    await waitFor(
      () =>
        expect(
          result.current.transcripts.some(
            (line) => line.role === 'assistant' && line.text === 'A long agent answer.',
          ),
        ).toBe(true),
      { timeout: 4000 },
    );
    expect(result.current.error).toBeNull();
    act(() => result.current.stop());
  });

  it('finalizes a streaming chat assistant line instead of appending a duplicate', async () => {
    let resolveTurn: ((reply: string) => void) | undefined;
    const turn = jest.fn(
      () =>
        new Promise<string>((resolve) => {
          resolveTurn = resolve;
        }),
    );
    const { result, store } = renderVoice({ turn, turnTimeoutMs: 5000 });
    await act(async () => {
      await result.current.start();
    });
    mockVadState.level = 0.9;
    await waitFor(() => expect(FakeRecorder.instances.length).toBe(1), { timeout: 2000 });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 400));
    });
    mockVadState.level = 0;
    await waitFor(() => expect(turn).toHaveBeenCalledTimes(1), { timeout: 4000 });

    act(() => {
      store.set(voiceTranscriptsAtom, [
        { id: 'chat-user-1', role: 'user', text: 'hello diya', final: true, at: 1 },
        {
          id: 'chat-tool-t1',
          role: 'assistant',
          text: 'Tool: search (done)',
          final: true,
          at: 2,
        },
        {
          id: 'chat-assistant-1',
          role: 'assistant',
          text: 'Final reply.',
          final: false,
          at: 3,
        },
      ]);
    });
    resolveTurn?.('Final reply.');
    await waitFor(
      () =>
        expect(
          result.current.transcripts.some(
            (line) => line.id === 'chat-assistant-1' && line.final === true,
          ),
        ).toBe(true),
      { timeout: 4000 },
    );
    const assistantLines = result.current.transcripts.filter(
      (line) => line.role === 'assistant' && !line.id.startsWith('chat-tool-'),
    );
    expect(assistantLines).toHaveLength(1);
    expect(assistantLines[0]).toMatchObject({
      id: 'chat-assistant-1',
      text: 'Final reply.',
      final: true,
    });
    // Tool status lines remain visible but are excluded from conversation history.
    expect(result.current.transcripts.some((line) => line.id === 'chat-tool-t1')).toBe(true);
    act(() => result.current.stop());
  });

  it('does not abort a chat turn after 45s (fake timers)', async () => {
    jest.useFakeTimers();
    try {
      let resolveTurn: ((reply: string) => void) | undefined;
      let capturedSignal: AbortSignal | undefined;
      const turn = jest.fn((_text: string, _history: unknown, signal: AbortSignal) => {
        capturedSignal = signal;
        return new Promise<string>((resolve) => {
          resolveTurn = resolve;
        });
      });
      const { result } = renderVoice({ turn, tickMs: 60_000 });
      await act(async () => {
        await result.current.start();
      });
      mockVadState.level = 0.9;
      await act(async () => {
        await jest.advanceTimersByTimeAsync(60_000);
      });
      mockVadState.level = 0;
      await act(async () => {
        await jest.advanceTimersByTimeAsync(60_000);
      });
      await act(async () => {
        await jest.advanceTimersByTimeAsync(1_000);
      });
      expect(turn).toHaveBeenCalledTimes(1);
      expect(capturedSignal?.aborted).toBe(false);

      await act(async () => {
        await jest.advanceTimersByTimeAsync(60_000);
      });
      expect(capturedSignal?.aborted).toBe(false);
      expect(result.current.error).toBeNull();

      resolveTurn?.('Long reply.');
      await act(async () => {
        await jest.advanceTimersByTimeAsync(1_000);
      });
      expect(
        result.current.transcripts.some(
          (line) => line.role === 'assistant' && line.text === 'Long reply.',
        ),
      ).toBe(true);
      act(() => result.current.stop());
    } finally {
      jest.useRealTimers();
    }
  });

  it('aborts a turn at the configured timeout and surfaces the timeout error', async () => {
    let capturedSignal: AbortSignal | undefined;
    const turn = jest.fn((_text: string, _history: unknown, signal: AbortSignal) => {
      capturedSignal = signal;
      return new Promise<string>((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      });
    });
    const { result } = renderVoice({ turn, turnTimeoutMs: 300 });
    await act(async () => {
      await result.current.start();
    });
    mockVadState.level = 0.9;
    await waitFor(() => expect(FakeRecorder.instances.length).toBe(1), { timeout: 2000 });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 400));
    });
    mockVadState.level = 0;
    await waitFor(() => expect(turn).toHaveBeenCalledTimes(1), { timeout: 4000 });
    expect(capturedSignal?.aborted).toBe(false);

    await waitFor(() => expect(capturedSignal?.aborted).toBe(true), { timeout: 3000 });
    await waitFor(() => expect(result.current.error).toBeTruthy(), { timeout: 2000 });
    expect(result.current.status).toBe('listening');
    act(() => result.current.stop());
  });

  it('synthesizes complete sentences while the chat reply is still streaming', async () => {
    const stream = createDiyaTextStream();
    let resolveTurn: ((reply: string) => void) | undefined;
    const turn = jest.fn(
      () =>
        new Promise<string>((resolve) => {
          resolveTurn = resolve;
        }),
    );
    const { result } = renderVoice({ turn, stream, turnTimeoutMs: 5000 });
    await act(async () => {
      await result.current.start();
    });
    await triggerTurn(result);
    await waitFor(() => expect(turn).toHaveBeenCalledTimes(1), { timeout: 4000 });

    act(() => stream.push('First sentence. Sec'));
    await waitFor(() => expect(ttsTexts(fetchMock)).toEqual(['First sentence.']), {
      timeout: 4000,
    });
    expect(result.current.status).toBe('speaking');

    // Finish playback of the first sentence, then stream the rest.
    await releasePlayback();
    act(() => stream.push('ond sentence. '));
    await waitFor(
      () => expect(ttsTexts(fetchMock)).toEqual(['First sentence.', 'Second sentence.']),
      {
        timeout: 4000,
      },
    );
    await releasePlayback();

    resolveTurn?.('First sentence. Second sentence.');
    await waitFor(
      () =>
        expect(
          result.current.transcripts.some(
            (line) =>
              line.role === 'assistant' &&
              line.final &&
              line.text === 'First sentence. Second sentence.',
          ),
        ).toBe(true),
      { timeout: 4000 },
    );
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 80));
    });
    expect(ttsTexts(fetchMock)).toEqual(['First sentence.', 'Second sentence.']);
    expect(result.current.status).toBe('listening');
    act(() => result.current.stop());
  });

  it('speaks only the unspoken tail when the final reply resolves', async () => {
    const stream = createDiyaTextStream();
    let resolveTurn: ((reply: string) => void) | undefined;
    const turn = jest.fn(
      () =>
        new Promise<string>((resolve) => {
          resolveTurn = resolve;
        }),
    );
    const { result } = renderVoice({ turn, stream, turnTimeoutMs: 5000 });
    await act(async () => {
      await result.current.start();
    });
    await triggerTurn(result);
    await waitFor(() => expect(turn).toHaveBeenCalledTimes(1), { timeout: 4000 });

    act(() => stream.push('First sentence. '));
    await waitFor(() => expect(ttsTexts(fetchMock)).toEqual(['First sentence.']), {
      timeout: 4000,
    });

    resolveTurn?.('First sentence. Second sentence.');
    await releasePlayback();
    await waitFor(
      () => expect(ttsTexts(fetchMock)).toEqual(['First sentence.', 'Second sentence.']),
      {
        timeout: 4000,
      },
    );
    await releasePlayback();
    await waitFor(() => expect(result.current.status).toBe('listening'), { timeout: 4000 });
    expect(ttsTexts(fetchMock)).toEqual(['First sentence.', 'Second sentence.']);
    act(() => result.current.stop());
  });

  it('does not speak the final reply twice after streaming it', async () => {
    const stream = createDiyaTextStream();
    let resolveTurn: ((reply: string) => void) | undefined;
    const turn = jest.fn(
      () =>
        new Promise<string>((resolve) => {
          resolveTurn = resolve;
        }),
    );
    const { result } = renderVoice({ turn, stream, turnTimeoutMs: 5000 });
    await act(async () => {
      await result.current.start();
    });
    await triggerTurn(result);
    await waitFor(() => expect(turn).toHaveBeenCalledTimes(1), { timeout: 4000 });

    act(() => stream.push('Only sentence. '));
    await waitFor(() => expect(ttsTexts(fetchMock)).toEqual(['Only sentence.']), { timeout: 4000 });
    await releasePlayback();
    resolveTurn?.('Only sentence.');
    await waitFor(() => expect(result.current.status).toBe('listening'), { timeout: 4000 });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 80));
    });
    expect(ttsTexts(fetchMock)).toEqual(['Only sentence.']);
    act(() => result.current.stop());
  });

  it('cancels streaming speech and ignores stale deltas after barge-in', async () => {
    const stream = createDiyaTextStream();
    let capturedSignal: AbortSignal | undefined;
    const turn = jest.fn((_text: string, _history: unknown, signal: AbortSignal) => {
      capturedSignal = signal;
      return new Promise<string>((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      });
    });
    const { result } = renderVoice({ turn, stream, turnTimeoutMs: 5000 });
    await act(async () => {
      await result.current.start();
    });
    await triggerTurn(result);
    await waitFor(() => expect(turn).toHaveBeenCalledTimes(1), { timeout: 4000 });

    act(() => stream.push('First sentence. '));
    await waitFor(() => expect(ttsTexts(fetchMock)).toEqual(['First sentence.']), {
      timeout: 4000,
    });
    await waitFor(() => expect(result.current.status).toBe('speaking'), { timeout: 2000 });

    mockVadState.level = 0.9;
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 650));
    });
    mockVadState.level = 0;
    await waitFor(() => expect(result.current.status).toBe('listening'), { timeout: 2000 });
    expect(capturedSignal?.aborted).toBe(true);

    act(() => stream.push('Second sentence. '));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 120));
    });
    expect(ttsTexts(fetchMock)).toEqual(['First sentence.']);
    act(() => result.current.stop());
  });

  it('keeps speaking when the microphone is muted mid-reply', async () => {
    const longReply = 'First sentence here. '.repeat(15);
    const ttsCalls = () =>
      fetchMock.mock.calls.filter(([url]) => String(url) === '/api/voice/tts').length;
    const { result } = renderVoice({
      turn: jest.fn(() => Promise.resolve(longReply)),
      turnTimeoutMs: 5000,
    });
    await act(async () => {
      await result.current.start();
    });
    await triggerTurn(result);
    await waitFor(() => expect(ttsCalls()).toBe(1), { timeout: 4000 });
    await waitFor(() => expect(result.current.status).toBe('speaking'), { timeout: 2000 });

    act(() => result.current.setMuted(true));
    await releasePlayback();
    await waitFor(() => expect(ttsCalls()).toBe(2), { timeout: 4000 });
    await releasePlayback();
    await waitFor(() => expect(result.current.status).toBe('muted'), { timeout: 4000 });
    act(() => result.current.stop());
  });

  it('ends the current utterance without ending the session', async () => {
    const { result, turn } = renderVoice({ turnTimeoutMs: 5000 });
    await act(async () => {
      await result.current.start();
    });
    mockVadState.level = 0.9;
    await waitFor(() => expect(FakeRecorder.instances.length).toBeGreaterThan(0), {
      timeout: 2000,
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 400));
    });
    act(() => result.current.endUtterance());
    await waitFor(() => expect(turn).toHaveBeenCalledTimes(1), { timeout: 4000 });
    expect(result.current.status).not.toBe('idle');
    mockVadState.level = 0;
    act(() => result.current.stop());
  });

  it('clears a streaming assistant line when the turn resolves after abort', async () => {
    const stream = createDiyaTextStream();
    let resolveTurn: ((reply: string) => void) | undefined;
    const turn = jest.fn(
      () =>
        new Promise<string>((resolve) => {
          resolveTurn = resolve;
        }),
    );
    const { result, store } = renderVoice({ turn, stream, turnTimeoutMs: 5000 });
    await act(async () => {
      await result.current.start();
    });
    await triggerTurn(result);
    await waitFor(() => expect(turn).toHaveBeenCalledTimes(1), { timeout: 4000 });
    act(() => {
      store.set(voiceTranscriptsAtom, [
        {
          id: 'chat-assistant-1',
          role: 'assistant',
          text: 'Partial sentence. ',
          final: false,
          at: 1,
        },
      ]);
    });
    act(() => stream.push('Partial sentence. '));
    await waitFor(
      () =>
        expect(
          result.current.transcripts.some(
            (line) => line.role === 'assistant' && line.final === false,
          ),
        ).toBe(true),
      { timeout: 4000 },
    );
    act(() => result.current.interrupt());
    resolveTurn?.('Partial sentence. Full.');
    await waitFor(
      () =>
        expect(
          result.current.transcripts.some(
            (line) => line.role === 'assistant' && line.final === false,
          ),
        ).toBe(false),
      { timeout: 4000 },
    );
    mockVadState.level = 0;
    act(() => result.current.stop());
  });

  it('excludes HITL prompt lines from model history', async () => {
    const { result, store, turn } = renderVoice({ turnTimeoutMs: 5000 });
    act(() => {
      store.set(voiceTranscriptsAtom, [
        { id: 'u-1', role: 'user', text: 'send mail', final: true, at: 1 },
        {
          id: 'chat-assistant-1',
          role: 'assistant',
          text: 'Allow send_email? Say yes to approve or no to reject.',
          final: true,
          at: 2,
          hitlPrompt: true,
        },
        { id: 'a-2', role: 'assistant', text: 'Done.', final: true, at: 3 },
      ]);
    });
    await act(async () => {
      await result.current.start();
    });
    await triggerTurn(result);
    await waitFor(() => expect(turn).toHaveBeenCalledTimes(1), { timeout: 4000 });
    const history = (turn.mock.calls[0] as unknown[])[1] as Array<{ content?: string }>;
    expect(history.map((line) => line.content)).not.toContain(
      'Allow send_email? Say yes to approve or no to reject.',
    );
    expect(history.length).toBeGreaterThan(0);
    act(() => result.current.stop());
  });

  it('passes the latest server-signed orb context token to /tts', async () => {
    setOrbContextToken('orb-token-turn');
    const { result } = renderVoice({
      turn: jest.fn(() => Promise.resolve('Fallback reply.')),
      turnTimeoutMs: 5000,
    });
    await act(async () => {
      await result.current.start();
    });
    await triggerTurn(result);
    await waitFor(() => expect(ttsTexts(fetchMock)).toEqual(['Fallback reply.']), {
      timeout: 4000,
    });
    const ttsCall = fetchMock.mock.calls.find(([url]) => String(url) === '/api/voice/tts');
    const body = JSON.parse(String((ttsCall?.[1] as RequestInit | undefined)?.body));
    expect(body.voiceContextToken).toBe('orb-token-turn');
    await releasePlayback();
    setOrbContextToken(null);
    act(() => result.current.stop());
  });

  it('speaks the final reply normally when no stream is provided', async () => {
    const { result } = renderVoice({
      turn: jest.fn(() => Promise.resolve('Fallback reply.')),
      turnTimeoutMs: 5000,
    });
    await act(async () => {
      await result.current.start();
    });
    await triggerTurn(result);
    await waitFor(() => expect(ttsTexts(fetchMock)).toEqual(['Fallback reply.']), {
      timeout: 4000,
    });
    await releasePlayback();
    await waitFor(() => expect(result.current.status).toBe('listening'), { timeout: 4000 });
    act(() => result.current.stop());
  });
});
