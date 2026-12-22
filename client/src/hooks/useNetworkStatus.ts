import { useEffect, useState } from 'react';

export type NetworkStatus = {
  online: boolean;
  saveData: boolean;
  /** `slow-2g` | `2g` | `3g` | `4g` | null when the browser exposes no Network Information API. */
  effectiveType: string | null;
};

type NetworkConnection = {
  saveData?: boolean;
  effectiveType?: string;
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
};

type NavigatorWithConnection = Navigator & {
  connection?: NetworkConnection;
  mozConnection?: NetworkConnection;
  webkitConnection?: NetworkConnection;
};

const getConnection = (): NetworkConnection | undefined => {
  if (typeof navigator === 'undefined') {
    return undefined;
  }
  const nav = navigator as NavigatorWithConnection;
  return nav.connection ?? nav.mozConnection ?? nav.webkitConnection;
};

export const getNetworkStatus = (): NetworkStatus => {
  const connection = getConnection();
  return {
    online: typeof navigator === 'undefined' ? true : navigator.onLine !== false,
    saveData: Boolean(connection?.saveData),
    effectiveType: connection?.effectiveType ?? null,
  };
};

const sameStatus = (a: NetworkStatus, b: NetworkStatus): boolean =>
  a.online === b.online && a.saveData === b.saveData && a.effectiveType === b.effectiveType;

const SLOW_EFFECTIVE_TYPES = new Set(['slow-2g', '2g', '3g']);

/** True when offline, the browser asks to save data, or the link is 2G/3G class. */
export const isSlowNetwork = (status: NetworkStatus): boolean =>
  !status.online ||
  status.saveData ||
  (status.effectiveType != null && SLOW_EFFECTIVE_TYPES.has(status.effectiveType));

/**
 * Tracks online/offline, `navigator.connection.saveData` and `effectiveType`
 * with the matching listeners. Falls back to online=true when unsupported.
 */
export function useNetworkStatus(): NetworkStatus {
  const [status, setStatus] = useState<NetworkStatus>(getNetworkStatus);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }
    const update = (): void => {
      const next = getNetworkStatus();
      setStatus((prev) => (sameStatus(prev, next) ? prev : next));
    };
    update();
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    const connection = getConnection();
    connection?.addEventListener?.('change', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
      connection?.removeEventListener?.('change', update);
    };
  }, []);

  return status;
}

export default useNetworkStatus;
