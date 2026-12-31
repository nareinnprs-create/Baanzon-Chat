/** Microphone device helpers shared by Diya Orb and realtime voice. */

export interface AudioInputDevice {
  deviceId: string;
  label: string;
}

/** Lists audio input devices; empty when the browser hides them or denies access. */
export async function listAudioInputs(): Promise<AudioInputDevice[]> {
  if (typeof navigator === 'undefined') {
    return [];
  }
  const devices = navigator.mediaDevices;
  if (devices == null || typeof devices.enumerateDevices !== 'function') {
    return [];
  }
  try {
    const all = await devices.enumerateDevices();
    return all
      .filter((device) => device.kind === 'audioinput')
      .map((device, index) => ({
        deviceId: device.deviceId,
        label: device.label || `Microphone ${index + 1}`,
      }));
  } catch {
    return [];
  }
}

/** Subscribes to `devicechange`; returns an unsubscribe function. */
export function onAudioDeviceChange(listener: () => void): () => void {
  if (typeof navigator === 'undefined') {
    return () => undefined;
  }
  const devices = navigator.mediaDevices;
  if (devices == null || typeof devices.addEventListener !== 'function') {
    return () => undefined;
  }
  devices.addEventListener('devicechange', listener);
  return () => devices.removeEventListener('devicechange', listener);
}

export type MicErrorCode = 'denied' | 'inUse' | 'overconstrained' | 'notFound' | 'failed';

/** Maps `getUserMedia` failures onto the distinct messages the UI localizes. */
export function mapMicError(caught: unknown): MicErrorCode {
  const name =
    caught != null && typeof caught === 'object'
      ? String((caught as { name?: unknown }).name ?? '')
      : '';
  if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') {
    return 'denied';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') {
    return 'inUse';
  }
  if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError') {
    return 'overconstrained';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'notFound';
  }
  return 'failed';
}
