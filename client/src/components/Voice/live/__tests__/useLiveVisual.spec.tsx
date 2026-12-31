import { act, renderHook } from '@testing-library/react';
import { Provider as JotaiProvider, createStore } from 'jotai';
import type { ReactNode } from 'react';
import type { UseLiveVisualOptions } from '../useLiveVisual';
import useLiveVisual from '../useLiveVisual';

interface FakeTrack {
  kind: string;
  stop: jest.Mock;
  addEventListener: jest.Mock;
  removeEventListener: jest.Mock;
  emit: (event: string) => void;
}

function makeTrack(): FakeTrack {
  const listeners = new Map<string, Set<() => void>>();
  return {
    kind: 'video',
    stop: jest.fn(),
    addEventListener: jest.fn((event: string, callback: () => void) => {
      const set = listeners.get(event) ?? new Set();
      set.add(callback);
      listeners.set(event, set);
    }),
    removeEventListener: jest.fn((event: string, callback: () => void) => {
      listeners.get(event)?.delete(callback);
    }),
    emit: (event: string) => {
      listeners.get(event)?.forEach((callback) => callback());
    },
  };
}

function makeStream(track: FakeTrack): MediaStream {
  return {
    getTracks: () => [track as unknown as MediaStreamTrack],
    getVideoTracks: () => [track as unknown as MediaStreamTrack],
  } as unknown as MediaStream;
}

function installMediaFakes(
  options: {
    camera?: jest.Mock;
    screen?: jest.Mock;
  } = {},
) {
  const getUserMedia = options.camera ?? jest.fn();
  const getDisplayMedia = options.screen ?? jest.fn();
  Object.defineProperty(navigator, 'mediaDevices', {
    value: { getUserMedia, getDisplayMedia },
    configurable: true,
  });
  return { getUserMedia, getDisplayMedia };
}

function renderLive(options: UseLiveVisualOptions = {}) {
  const store = createStore();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <JotaiProvider store={store}>{children}</JotaiProvider>
  );
  return renderHook(() => useLiveVisual(options), { wrapper });
}

describe('useLiveVisual', () => {
  let toDataUrlSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    jest.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
    Object.defineProperty(HTMLVideoElement.prototype, 'videoWidth', {
      configurable: true,
      get: () => 1280,
    });
    Object.defineProperty(HTMLVideoElement.prototype, 'videoHeight', {
      configurable: true,
      get: () => 720,
    });
    jest
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValue({ drawImage: jest.fn() } as unknown as CanvasRenderingContext2D);
    toDataUrlSpy = jest
      .spyOn(HTMLCanvasElement.prototype, 'toDataURL')
      .mockReturnValue('data:image/jpeg;base64,AAAA');
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    Reflect.deleteProperty(navigator, 'mediaDevices');
  });

  it('starts the camera, captures frames periodically and stops tracks on stop', async () => {
    const track = makeTrack();
    const stream = makeStream(track);
    const { getUserMedia } = installMediaFakes({
      camera: jest.fn().mockResolvedValue(stream),
    });
    const { result } = renderLive({ captureIntervalMs: 1000 });

    await act(async () => {
      await result.current.startCamera();
    });

    expect(getUserMedia).toHaveBeenCalledWith({
      video: expect.objectContaining({ facingMode: 'environment' }),
      audio: false,
    });
    expect(result.current.camera.status).toBe('live');
    expect(result.current.camera.frame?.source).toBe('camera');
    expect(result.current.frames).toHaveLength(1);
    expect(result.current.getAttachment()).toMatchObject({
      sources: ['camera'],
      frames: [{ image: 'data:image/jpeg;base64,AAAA', mimeType: 'image/jpeg', source: 'camera' }],
    });
    const firstFrameId = result.current.camera.frame?.id;
    const initialCaptures = toDataUrlSpy.mock.calls.length;

    act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(toDataUrlSpy.mock.calls.length).toBeGreaterThan(initialCaptures);
    expect(result.current.camera.frame?.id).not.toBe(firstFrameId);

    act(() => {
      result.current.stopCamera();
    });
    expect(track.stop).toHaveBeenCalledTimes(1);
    expect(result.current.camera.status).toBe('off');
    expect(result.current.camera.frame).toBeNull();
    expect(result.current.getAttachment()).toBeNull();

    const capturesAfterStop = toDataUrlSpy.mock.calls.length;
    act(() => {
      jest.advanceTimersByTime(3000);
    });
    expect(toDataUrlSpy.mock.calls.length).toBe(capturesAfterStop);
  });

  it('shares the screen via getDisplayMedia and attaches screen before camera', async () => {
    const cameraTrack = makeTrack();
    const screenTrack = makeTrack();
    const { getDisplayMedia } = installMediaFakes({
      camera: jest.fn().mockResolvedValue(makeStream(cameraTrack)),
      screen: jest.fn().mockResolvedValue(makeStream(screenTrack)),
    });
    const { result } = renderLive();

    await act(async () => {
      await result.current.startCamera();
      await result.current.startScreen();
    });

    expect(getDisplayMedia).toHaveBeenCalledWith(
      expect.objectContaining({ video: expect.any(Object), audio: false }),
    );
    expect(result.current.screen.status).toBe('live');
    expect(result.current.frames.map((frame) => frame.source)).toEqual(['screen', 'camera']);
    expect(result.current.getAttachment()?.sources).toEqual(['screen', 'camera']);

    act(() => {
      result.current.captureNow();
    });
    expect(toDataUrlSpy.mock.calls.length).toBeGreaterThanOrEqual(2);

    act(() => {
      result.current.stopAll();
    });
    expect(cameraTrack.stop).toHaveBeenCalledTimes(1);
    expect(screenTrack.stop).toHaveBeenCalledTimes(1);
    expect(result.current.camera.status).toBe('off');
    expect(result.current.screen.status).toBe('off');
  });

  it('surfaces camera permission denial and recovers on retry', async () => {
    const track = makeTrack();
    const denied = Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' });
    const getUserMedia = jest
      .fn()
      .mockRejectedValueOnce(denied)
      .mockResolvedValueOnce(makeStream(track));
    installMediaFakes({ camera: getUserMedia });
    const { result } = renderLive();

    await act(async () => {
      await result.current.startCamera();
    });
    expect(result.current.camera.status).toBe('error');
    expect(result.current.camera.error).toBe('denied');
    expect(result.current.error).toEqual({ source: 'camera', code: 'denied' });
    expect(result.current.getAttachment()).toBeNull();

    await act(async () => {
      await result.current.startCamera();
    });
    expect(result.current.camera.status).toBe('live');
    expect(result.current.error).toBeNull();
  });

  it('treats a dismissed screen picker as denied and cleans up', async () => {
    const aborted = Object.assign(new Error('cancelled'), { name: 'AbortError' });
    installMediaFakes({ screen: jest.fn().mockRejectedValue(aborted) });
    const { result } = renderLive();

    await act(async () => {
      await result.current.toggleScreen();
    });
    expect(result.current.screen.status).toBe('error');
    expect(result.current.screen.error).toBe('denied');
    expect(result.current.error).toEqual({ source: 'screen', code: 'denied' });

    act(() => {
      result.current.dismissError();
    });
    expect(result.current.screen.status).toBe('off');
    expect(result.current.error).toBeNull();
  });

  it('reports unsupported capture when mediaDevices is unavailable', async () => {
    Reflect.deleteProperty(navigator, 'mediaDevices');
    const { result } = renderLive();

    expect(result.current.cameraSupported).toBe(false);
    expect(result.current.screenSupported).toBe(false);
    await act(async () => {
      await result.current.startCamera();
    });
    expect(result.current.camera.status).toBe('error');
    expect(result.current.camera.error).toBe('unsupported');
  });

  it('cleans up when the user stops sharing from the browser UI', async () => {
    const track = makeTrack();
    installMediaFakes({ screen: jest.fn().mockResolvedValue(makeStream(track)) });
    const { result } = renderLive();

    await act(async () => {
      await result.current.startScreen();
    });
    expect(result.current.screen.status).toBe('live');

    act(() => {
      track.emit('ended');
    });
    expect(track.stop).toHaveBeenCalledTimes(1);
    expect(result.current.screen.status).toBe('off');
    expect(result.current.screen.frame).toBeNull();
    expect(result.current.getAttachment()).toBeNull();
  });

  it('stops a stream that resolves after the user cancelled the request', async () => {
    const track = makeTrack();
    let resolveStream: (stream: MediaStream) => void = () => undefined;
    const pending = new Promise<MediaStream>((resolve) => {
      resolveStream = resolve;
    });
    installMediaFakes({ camera: jest.fn().mockReturnValue(pending) });
    const { result } = renderLive();

    let startPromise: Promise<void> = Promise.resolve();
    act(() => {
      startPromise = result.current.startCamera();
    });
    expect(result.current.camera.status).toBe('requesting');

    act(() => {
      result.current.stopCamera();
    });
    await act(async () => {
      resolveStream(makeStream(track));
      await startPromise;
    });

    expect(track.stop).toHaveBeenCalledTimes(1);
    expect(result.current.camera.status).toBe('off');
    expect(result.current.getAttachment()).toBeNull();
  });

  it('stops tracks and timers on unmount', async () => {
    const track = makeTrack();
    installMediaFakes({ camera: jest.fn().mockResolvedValue(makeStream(track)) });
    const { result, unmount } = renderLive({ captureIntervalMs: 1000 });

    await act(async () => {
      await result.current.startCamera();
    });
    expect(result.current.camera.status).toBe('live');

    unmount();
    expect(track.stop).toHaveBeenCalledTimes(1);

    const capturesAfterUnmount = toDataUrlSpy.mock.calls.length;
    act(() => {
      jest.advanceTimersByTime(5000);
    });
    expect(toDataUrlSpy.mock.calls.length).toBe(capturesAfterUnmount);
  });

  it('pauses capture and hides frames from turns until resumed, and toggles preview blur', async () => {
    const track = makeTrack();
    installMediaFakes({ camera: jest.fn().mockResolvedValue(makeStream(track)) });
    const { result } = renderLive({ captureIntervalMs: 1000 });

    await act(async () => {
      await result.current.startCamera();
    });
    expect(result.current.getAttachment()).not.toBeNull();

    act(() => {
      result.current.togglePause?.();
    });
    expect(result.current.paused).toBe(true);
    expect(result.current.getAttachment()).toBeNull();
    const capturesPaused = toDataUrlSpy.mock.calls.length;
    act(() => {
      jest.advanceTimersByTime(3000);
    });
    expect(toDataUrlSpy.mock.calls.length).toBe(capturesPaused);

    act(() => {
      result.current.togglePause?.();
      result.current.toggleBlur?.();
    });
    expect(result.current.paused).toBe(false);
    expect(result.current.blurred).toBe(true);
  });

  it('auto-stops live visuals when the tab is hidden', async () => {
    const track = makeTrack();
    installMediaFakes({ camera: jest.fn().mockResolvedValue(makeStream(track)) });
    const { result } = renderLive();

    await act(async () => {
      await result.current.startCamera();
    });
    expect(result.current.camera.status).toBe('live');

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'hidden',
    });
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible',
    });

    expect(track.stop).toHaveBeenCalledTimes(1);
    expect(result.current.camera.status).toBe('off');
  });
});
