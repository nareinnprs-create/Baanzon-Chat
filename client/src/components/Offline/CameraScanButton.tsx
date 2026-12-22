import { useRef, useState } from 'react';
import { Camera } from 'lucide-react';
import type { ChangeEvent } from 'react';
import { localizeOrFallback } from '~/components/ChatFirst/utils';
import useLocalize from '~/hooks/useLocalize';
import cn from '~/utils/cn';

export const CAMERA_SCAN_STORAGE_KEY = 'baanzon.pendingScan';
export const CAMERA_SCAN_EVENT = 'baanzon:camera-scan';

export type CameraScanPayload = {
  fileName: string;
  mimeType: string;
  size: number;
  dataUrl: string;
  capturedAt: number;
};

export const readFileAsDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('Unable to read image'));
    reader.readAsDataURL(file);
  });

/**
 * Default capture handler when no `onCapture` is supplied: keeps the image in
 * sessionStorage and emits `baanzon:camera-scan` so the parent route (document
 * AI / OCR) can consume it without coupling this button to the API layer.
 */
export const queueCameraScan = async (file: File): Promise<CameraScanPayload> => {
  const payload: CameraScanPayload = {
    fileName: file.name || 'scan.jpg',
    mimeType: file.type || 'image/jpeg',
    size: file.size,
    dataUrl: await readFileAsDataUrl(file),
    capturedAt: Date.now(),
  };
  try {
    sessionStorage.setItem(CAMERA_SCAN_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Quota/blocked storage: the CustomEvent still carries the payload.
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent<CameraScanPayload>(CAMERA_SCAN_EVENT, { detail: payload }),
    );
  }
  return payload;
};

type CameraScanButtonProps = {
  /** Receives the captured file. Defaults to `queueCameraScan`. */
  onCapture?: (file: File) => void | Promise<void>;
  label?: string;
  className?: string;
};

/**
 * Camera scan shortcut: opens the rear camera via a hidden
 * `<input type="file" accept="image/*" capture="environment">`, which works
 * on Android/iOS browsers, inside the mobile WebView, and degrades to a file
 * picker on desktop.
 */
export default function CameraScanButton({ onCapture, label, className }: CameraScanButtonProps) {
  const localize = useLocalize();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const handleChange = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = event.target.files?.[0];
    // Reset so re-capturing the same file name still fires change.
    event.target.value = '';
    if (file == null) {
      return;
    }
    setBusy(true);
    try {
      if (onCapture != null) {
        await onCapture(file);
      } else {
        await queueCameraScan(file);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <input
        ref={inputRef}
        data-testid="camera-scan-input"
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => void handleChange(event)}
      />
      <button
        type="button"
        data-testid="camera-scan-button"
        disabled={busy}
        onClick={() => inputRef.current?.click()}
        className={cn(
          'inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-border-light px-2.5',
          'text-xs font-medium text-text-primary transition-colors hover:bg-surface-hover',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary',
          'disabled:cursor-wait disabled:opacity-60',
          className,
        )}
      >
        <Camera className="size-3.5 shrink-0" aria-hidden="true" />
        {label ?? localizeOrFallback(localize, 'com_ui_scan_document', 'Scan document')}
      </button>
    </>
  );
}
