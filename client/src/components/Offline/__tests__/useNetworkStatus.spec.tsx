import { act, renderHook } from '@testing-library/react';
import useNetworkStatus, { getNetworkStatus, isSlowNetwork } from '~/hooks/useNetworkStatus';

type Listener = () => void;

const installConnection = (initial: { saveData?: boolean; effectiveType?: string } = {}) => {
  const listeners = new Set<Listener>();
  const connection = {
    saveData: initial.saveData ?? false,
    effectiveType: initial.effectiveType ?? '4g',
    addEventListener: jest.fn((_type: string, listener: Listener) => listeners.add(listener)),
    removeEventListener: jest.fn((_type: string, listener: Listener) => listeners.delete(listener)),
  };
  Object.defineProperty(navigator, 'connection', { configurable: true, value: connection });
  return {
    connection,
    emitChange: () => listeners.forEach((listener) => listener()),
    listenerCount: () => listeners.size,
  };
};

const setOnline = (online: boolean): void => {
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: online });
};

describe('useNetworkStatus', () => {
  afterEach(() => {
    setOnline(true);
    delete (navigator as Navigator & { connection?: unknown }).connection;
  });

  it('reads initial online/saveData/effectiveType', () => {
    setOnline(false);
    installConnection({ saveData: true, effectiveType: '2g' });

    expect(getNetworkStatus()).toEqual({ online: false, saveData: true, effectiveType: '2g' });
  });

  it('falls back to online=true and null effectiveType without the Network API', () => {
    delete (navigator as Navigator & { connection?: unknown }).connection;
    setOnline(true);

    expect(getNetworkStatus()).toEqual({ online: true, saveData: false, effectiveType: null });
  });

  it('updates on online/offline events and cleans up listeners', () => {
    setOnline(true);
    const { connection, listenerCount } = installConnection({ effectiveType: '4g' });
    const { result, unmount } = renderHook(() => useNetworkStatus());

    expect(result.current.online).toBe(true);
    expect(connection.addEventListener).toHaveBeenCalledWith('change', expect.any(Function));

    act(() => {
      setOnline(false);
      window.dispatchEvent(new Event('offline'));
    });
    expect(result.current.online).toBe(false);

    act(() => {
      setOnline(true);
      window.dispatchEvent(new Event('online'));
    });
    expect(result.current.online).toBe(true);

    unmount();
    expect(listenerCount()).toBe(0);
  });

  it('updates when the connection changes effectiveType or saveData', () => {
    setOnline(true);
    const { connection, emitChange } = installConnection({ effectiveType: '4g', saveData: false });
    const { result } = renderHook(() => useNetworkStatus());

    expect(result.current.effectiveType).toBe('4g');

    act(() => {
      connection.effectiveType = '2g';
      emitChange();
    });
    expect(result.current.effectiveType).toBe('2g');

    act(() => {
      connection.saveData = true;
      emitChange();
    });
    expect(result.current.saveData).toBe(true);
  });

  it('classifies slow links and Save-Data as slow, fast 4G as not slow', () => {
    expect(isSlowNetwork({ online: true, saveData: false, effectiveType: '4g' })).toBe(false);
    expect(isSlowNetwork({ online: true, saveData: false, effectiveType: '3g' })).toBe(true);
    expect(isSlowNetwork({ online: true, saveData: false, effectiveType: '2g' })).toBe(true);
    expect(isSlowNetwork({ online: true, saveData: false, effectiveType: 'slow-2g' })).toBe(true);
    expect(isSlowNetwork({ online: true, saveData: true, effectiveType: '4g' })).toBe(true);
    expect(isSlowNetwork({ online: false, saveData: false, effectiveType: '4g' })).toBe(true);
    expect(isSlowNetwork({ online: true, saveData: false, effectiveType: null })).toBe(false);
  });
});
