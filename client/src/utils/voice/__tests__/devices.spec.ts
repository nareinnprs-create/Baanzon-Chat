import { listAudioInputs, mapMicError, onAudioDeviceChange } from '../devices';

describe('voice device helpers', () => {
  afterEach(() => {
    Reflect.deleteProperty(navigator, 'mediaDevices');
  });

  it('maps microphone failures to distinct codes', () => {
    expect(mapMicError({ name: 'NotAllowedError' })).toBe('denied');
    expect(mapMicError({ name: 'SecurityError' })).toBe('denied');
    expect(mapMicError({ name: 'NotReadableError' })).toBe('inUse');
    expect(mapMicError({ name: 'TrackStartError' })).toBe('inUse');
    expect(mapMicError({ name: 'OverconstrainedError' })).toBe('overconstrained');
    expect(mapMicError({ name: 'NotFoundError' })).toBe('notFound');
    expect(mapMicError(new Error('boom'))).toBe('failed');
  });

  it('lists audio inputs with fallback labels and tolerates missing APIs', async () => {
    await expect(listAudioInputs()).resolves.toEqual([]);

    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        enumerateDevices: jest.fn().mockResolvedValue([
          { kind: 'audioinput', deviceId: 'mic-1', label: 'USB Mic' },
          { kind: 'videoinput', deviceId: 'cam-1', label: 'Cam' },
          { kind: 'audioinput', deviceId: 'mic-2', label: '' },
        ]),
      },
    });
    await expect(listAudioInputs()).resolves.toEqual([
      { deviceId: 'mic-1', label: 'USB Mic' },
      { deviceId: 'mic-2', label: 'Microphone 2' },
    ]);
  });

  it('subscribes to devicechange and unsubscribes cleanly', () => {
    const listeners = new Map<string, () => void>();
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        addEventListener: jest.fn((event: string, fn: () => void) => listeners.set(event, fn)),
        removeEventListener: jest.fn((event: string) => listeners.delete(event)),
      },
    });
    const listener = jest.fn();
    const off = onAudioDeviceChange(listener);
    listeners.get('devicechange')?.();
    expect(listener).toHaveBeenCalledTimes(1);
    off();
    expect(listeners.has('devicechange')).toBe(false);
  });
});
