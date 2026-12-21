import {
  captureVideoFrame,
  computeScaledSize,
  isLiveVisualSupported,
  mapMediaError,
  stopMediaStream,
} from '../capture';

describe('live visual capture helpers', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    Reflect.deleteProperty(navigator, 'mediaDevices');
  });

  it('computes aspect-preserving scaled dimensions within the max edge', () => {
    expect(computeScaledSize(1920, 1080, 1280)).toEqual({ width: 1280, height: 720 });
    expect(computeScaledSize(640, 480, 1280)).toEqual({ width: 640, height: 480 });
    expect(computeScaledSize(1080, 1920, 720)).toEqual({ width: 405, height: 720 });
    expect(computeScaledSize(0, 480, 1280)).toEqual({ width: 0, height: 0 });
    expect(computeScaledSize(100, 100, 0)).toEqual({ width: 1, height: 1 });
  });

  it('maps browser media errors onto the UI error vocabulary', () => {
    const named = (name: string) => Object.assign(new Error(name), { name });
    expect(mapMediaError(named('NotAllowedError'), 'camera')).toBe('denied');
    expect(mapMediaError(named('SecurityError'), 'camera')).toBe('denied');
    expect(mapMediaError(named('AbortError'), 'screen')).toBe('denied');
    expect(mapMediaError(named('AbortError'), 'camera')).toBe('failed');
    expect(mapMediaError(named('NotFoundError'), 'camera')).toBe('unavailable');
    expect(mapMediaError(named('NotReadableError'), 'camera')).toBe('unavailable');
    expect(mapMediaError(named('NotSupportedError'), 'screen')).toBe('unsupported');
    expect(mapMediaError(new Error('boom'), 'screen')).toBe('failed');
    expect(mapMediaError(undefined, 'camera')).toBe('failed');
  });

  it('detects supported sources from navigator.mediaDevices', () => {
    expect(isLiveVisualSupported('camera')).toBe(false);
    expect(isLiveVisualSupported('screen')).toBe(false);

    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia: jest.fn() },
      configurable: true,
    });
    expect(isLiveVisualSupported('camera')).toBe(true);
    expect(isLiveVisualSupported('screen')).toBe(false);

    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia: jest.fn(), getDisplayMedia: jest.fn() },
      configurable: true,
    });
    expect(isLiveVisualSupported('screen')).toBe(true);
  });

  it('stops every track on a stream', () => {
    const first = { stop: jest.fn() };
    const second = { stop: jest.fn() };
    const stream = { getTracks: () => [first, second] } as unknown as MediaStream;
    stopMediaStream(stream);
    expect(first.stop).toHaveBeenCalledTimes(1);
    expect(second.stop).toHaveBeenCalledTimes(1);
    expect(() => stopMediaStream(null)).not.toThrow();
  });

  it('captures a downscaled JPEG frame from a video element', () => {
    const drawImage = jest.fn();
    jest
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D);
    jest
      .spyOn(HTMLCanvasElement.prototype, 'toDataURL')
      .mockReturnValue('data:image/jpeg;base64,AAAA');

    const video = {
      videoWidth: 1920,
      videoHeight: 1080,
    } as unknown as HTMLVideoElement;

    const frame = captureVideoFrame(video, 'screen', {
      maxEdge: 640,
      quality: 0.7,
      id: 'frame-1',
    });

    expect(frame).toMatchObject({
      id: 'frame-1',
      source: 'screen',
      dataUrl: 'data:image/jpeg;base64,AAAA',
      mimeType: 'image/jpeg',
      width: 640,
      height: 360,
    });
    expect(drawImage).toHaveBeenCalledWith(video, 0, 0, 640, 360);
    expect(HTMLCanvasElement.prototype.toDataURL).toHaveBeenCalledWith('image/jpeg', 0.7);
  });

  it('returns null when the video has no dimensions or the canvas fails', () => {
    const video = { videoWidth: 0, videoHeight: 0 } as unknown as HTMLVideoElement;
    expect(captureVideoFrame(video, 'camera')).toBeNull();

    jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const ready = { videoWidth: 640, videoHeight: 480 } as unknown as HTMLVideoElement;
    expect(captureVideoFrame(ready, 'camera')).toBeNull();
  });
});
