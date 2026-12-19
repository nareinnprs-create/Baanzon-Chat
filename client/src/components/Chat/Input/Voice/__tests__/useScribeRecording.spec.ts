import { act, renderHook, waitFor } from '@testing-library/react';
import useScribeRecording from '../useScribeRecording';

const mockTranscribeAudio = jest.fn();

jest.mock('~/components/Voice/audio', () => {
  class VoiceQuotaError extends Error {
    scope: string;
    constructor(scope: string) {
      super(`voice quota exhausted: ${scope}`);
      this.name = 'VoiceQuotaError';
      this.scope = scope;
    }
  }
  return {
    VoiceQuotaError,
    transcribeAudio: (...args: unknown[]) => mockTranscribeAudio(...args),
  };
});

const { VoiceQuotaError } = jest.requireMock('~/components/Voice/audio') as {
  VoiceQuotaError: new (scope: string) => Error;
};

class FakeRecorder {
  static instances: FakeRecorder[] = [];
  static failStop = false;
  state: 'inactive' | 'recording' = 'inactive';
  mimeType = 'audio/webm';
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;

  constructor(
    public stream: MediaStream,
    public options?: MediaRecorderOptions,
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
    if (FakeRecorder.failStop) {
      throw new Error('stop failed');
    }
    this.state = 'inactive';
    this.ondataavailable?.({ data: new Blob([new Uint8Array(4096)], { type: 'audio/webm' }) });
    this.onstop?.();
  }
}

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeStream() {
  const track = { stop: jest.fn(), kind: 'audio' };
  const stream = {
    getTracks: () => [track],
    getAudioTracks: () => [track],
  } as unknown as MediaStream;
  return { stream, track };
}

function installBrowser() {
  const created: Array<{ stream: MediaStream; track: { stop: jest.Mock } }> = [];
  const getUserMedia = jest.fn(() => {
    const next = makeStream();
    created.push(next);
    return Promise.resolve(next.stream);
  });
  Object.defineProperty(navigator, 'mediaDevices', {
    value: { getUserMedia },
    configurable: true,
  });
  (globalThis as unknown as { MediaRecorder: unknown }).MediaRecorder = FakeRecorder;
  return { getUserMedia, created };
}

function renderScribe() {
  const onText = jest.fn();
  const onError = jest.fn();
  const view = renderHook(() => useScribeRecording({ token: 'tok', onText, onError }));
  return { ...view, onText, onError };
}

describe('useScribeRecording', () => {
  let now = 1000;

  beforeEach(() => {
    FakeRecorder.instances = [];
    FakeRecorder.failStop = false;
    mockTranscribeAudio.mockReset();
    now = 1000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
  });

  afterEach(() => {
    Reflect.deleteProperty(navigator, 'mediaDevices');
    Reflect.deleteProperty(globalThis as unknown as Record<string, unknown>, 'MediaRecorder');
  });

  it('reports unsupported when MediaRecorder is missing', () => {
    const { getUserMedia } = installBrowser();
    Reflect.deleteProperty(globalThis as unknown as Record<string, unknown>, 'MediaRecorder');
    const { result } = renderScribe();

    expect(result.current.supported).toBe(false);
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it('starts a single capture when the mic is tapped twice while permission is pending', async () => {
    const { getUserMedia } = installBrowser();
    const pending = deferred<MediaStream>();
    getUserMedia.mockImplementationOnce(() => pending.promise);
    const { result } = renderScribe();

    act(() => {
      result.current.toggle();
      result.current.toggle();
    });
    expect(getUserMedia).toHaveBeenCalledTimes(1);

    const { stream } = makeStream();
    await act(async () => {
      pending.resolve(stream);
    });
    await waitFor(() => expect(result.current.state).toBe('recording'));
    expect(FakeRecorder.instances).toHaveLength(1);
  });

  it('releases the microphone when cancelled while the permission prompt is open', async () => {
    const { getUserMedia } = installBrowser();
    const pending = deferred<MediaStream>();
    getUserMedia.mockImplementationOnce(() => pending.promise);
    const { result, onError } = renderScribe();

    act(() => result.current.toggle());
    act(() => result.current.cancel());

    const { stream, track } = makeStream();
    await act(async () => {
      pending.resolve(stream);
      await Promise.resolve();
    });

    expect(track.stop).toHaveBeenCalled();
    expect(FakeRecorder.instances).toHaveLength(0);
    expect(result.current.state).toBe('idle');
    expect(onError).not.toHaveBeenCalled();
  });

  it('releases the microphone when unmounted while the permission prompt is open', async () => {
    const { getUserMedia } = installBrowser();
    const pending = deferred<MediaStream>();
    getUserMedia.mockImplementationOnce(() => pending.promise);
    const { result, unmount } = renderScribe();

    act(() => result.current.toggle());
    unmount();

    const { stream, track } = makeStream();
    await act(async () => {
      pending.resolve(stream);
      await Promise.resolve();
    });

    expect(track.stop).toHaveBeenCalled();
    expect(FakeRecorder.instances).toHaveLength(0);
  });

  it('cancelling while recording drops the take and releases the microphone', async () => {
    const { created } = installBrowser();
    const { result, onText, onError } = renderScribe();

    act(() => result.current.toggle());
    await waitFor(() => expect(result.current.state).toBe('recording'));
    now += 1000;
    act(() => result.current.cancel());

    expect(result.current.state).toBe('idle');
    expect(created[0].track.stop).toHaveBeenCalled();
    expect(mockTranscribeAudio).not.toHaveBeenCalled();
    expect(onText).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
  });

  it('releases the microphone and returns to idle when recorder.stop throws', async () => {
    const { created } = installBrowser();
    FakeRecorder.failStop = true;
    const { result, onError } = renderScribe();

    act(() => result.current.toggle());
    await waitFor(() => expect(result.current.state).toBe('recording'));
    act(() => result.current.toggle());

    expect(result.current.state).toBe('idle');
    expect(created[0].track.stop).toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
  });

  it('cancelling during transcription suppresses late results and errors', async () => {
    installBrowser();
    const pending = deferred<{ text: string; language: string | null }>();
    mockTranscribeAudio.mockReturnValue(pending.promise);
    const { result, onText, onError } = renderScribe();

    act(() => result.current.toggle());
    await waitFor(() => expect(result.current.state).toBe('recording'));
    now += 1000;
    act(() => result.current.toggle());
    await waitFor(() => expect(result.current.state).toBe('transcribing'));

    act(() => result.current.cancel());
    expect(result.current.state).toBe('idle');

    await act(async () => {
      pending.reject(new VoiceQuotaError('scribe'));
      await pending.promise.catch(() => undefined);
    });

    expect(onError).not.toHaveBeenCalled();
    expect(onText).not.toHaveBeenCalled();
    expect(result.current.state).toBe('idle');
  });

  it('a cancelled transcription never clobbers the state of a newer take', async () => {
    installBrowser();
    const pending = deferred<{ text: string; language: string | null }>();
    mockTranscribeAudio.mockReturnValueOnce(pending.promise);
    const { result, onText } = renderScribe();

    act(() => result.current.toggle());
    await waitFor(() => expect(result.current.state).toBe('recording'));
    now += 1000;
    act(() => result.current.toggle());
    await waitFor(() => expect(result.current.state).toBe('transcribing'));

    act(() => result.current.cancel());
    act(() => result.current.toggle());
    await waitFor(() => expect(result.current.state).toBe('recording'));

    await act(async () => {
      pending.resolve({ text: 'late text', language: 'en' });
      await Promise.resolve();
    });

    expect(onText).not.toHaveBeenCalled();
    expect(result.current.state).toBe('recording');
  });

  it('maps an empty transcript to the no-speech error', async () => {
    installBrowser();
    mockTranscribeAudio.mockResolvedValue({ text: '', language: null });
    const { result, onError } = renderScribe();

    act(() => result.current.toggle());
    await waitFor(() => expect(result.current.state).toBe('recording'));
    now += 1000;
    act(() => result.current.toggle());

    await waitFor(() => expect(onError).toHaveBeenCalledWith('com_ui_voice_no_speech'));
    await waitFor(() => expect(result.current.state).toBe('idle'));
  });

  it('maps a quota error to the dictation quota message', async () => {
    installBrowser();
    mockTranscribeAudio.mockRejectedValue(new VoiceQuotaError('scribe'));
    const { result, onError } = renderScribe();

    act(() => result.current.toggle());
    await waitFor(() => expect(result.current.state).toBe('recording'));
    now += 1000;
    act(() => result.current.toggle());

    await waitFor(() => expect(onError).toHaveBeenCalledWith('com_ui_voice_quota_reached'));
  });

  it('maps a transport failure to the generic transcription error', async () => {
    installBrowser();
    mockTranscribeAudio.mockRejectedValue(new Error('transcription failed (502)'));
    const { result, onError } = renderScribe();

    act(() => result.current.toggle());
    await waitFor(() => expect(result.current.state).toBe('recording'));
    now += 1000;
    act(() => result.current.toggle());

    await waitFor(() => expect(onError).toHaveBeenCalledWith('com_ui_voice_transcription_failed'));
  });
});
