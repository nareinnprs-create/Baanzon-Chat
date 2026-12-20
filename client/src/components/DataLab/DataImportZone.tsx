import { useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import { Button } from '@librechat/client';
import type { ChangeEvent, ClipboardEvent, DragEvent } from 'react';
import { DATA_LAB_LABELS } from './labels';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

const ACCEPTED_FILES =
  '.csv,.tsv,.json,.txt,.xlsx,text/csv,text/tab-separated-values,text/plain,application/json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export interface DataImportZoneProps {
  onFile: (file: File) => void | Promise<void>;
  onText?: (text: string) => void | Promise<void>;
  error?: string | null;
  busy?: boolean;
  variant?: 'dropzone' | 'compact';
  className?: string;
}

/**
 * File import surface for Data Lab: a dropzone for the empty state and a
 * compact browse control for the header. Both share one hidden file input,
 * and the dropzone also accepts pasted files or delimited text.
 */
export default function DataImportZone({
  onFile,
  onText,
  error,
  busy = false,
  variant = 'dropzone',
  className,
}: DataImportZoneProps) {
  const localize = useLocalize();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) {
      void onFile(file);
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer?.files?.[0];
    if (file) {
      void onFile(file);
    }
  };

  const handlePaste = (event: ClipboardEvent<HTMLDivElement>) => {
    const file = event.clipboardData?.files?.[0];
    if (file) {
      event.preventDefault();
      event.stopPropagation();
      void onFile(file);
      return;
    }
    const text = event.clipboardData?.getData('text/plain') ?? '';
    if (text.trim() !== '' && onText) {
      event.preventDefault();
      event.stopPropagation();
      void onText(text);
    }
  };

  if (variant === 'compact') {
    return (
      <label
        className={cn(
          'inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border-light px-3 py-1.5 text-xs font-medium text-text-primary transition-colors focus-within:ring-2 focus-within:ring-ring-primary hover:bg-surface-hover',
          busy && 'pointer-events-none opacity-50',
          className,
        )}
      >
        <Upload className="size-4" aria-hidden="true" />
        {localize(DATA_LAB_LABELS.importFile)}
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPTED_FILES}
          onChange={handleChange}
          disabled={busy}
          data-testid="datalab-file-input"
          className="sr-only"
        />
      </label>
    );
  }

  return (
    <div
      role="group"
      aria-label={localize(DATA_LAB_LABELS.importDropzoneLabel)}
      data-testid="datalab-dropzone"
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={handleDrop}
      onPaste={handlePaste}
      className={cn(
        'flex w-full max-w-xl flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed p-6 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary',
        dragging
          ? 'border-border-heavy bg-surface-hover'
          : 'border-border-light bg-surface-secondary',
        className,
      )}
    >
      <Upload className="size-6 text-text-secondary" aria-hidden="true" />
      <p className="text-sm font-medium text-text-primary">
        {localize(DATA_LAB_LABELS.importDropzoneTitle)}
      </p>
      <p className="max-w-md text-xs text-text-secondary">
        {localize(DATA_LAB_LABELS.importDropzoneHint)}
      </p>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={busy}
        onClick={() => inputRef.current?.click()}
      >
        {localize(DATA_LAB_LABELS.importBrowse)}
      </Button>
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPTED_FILES}
        onChange={handleChange}
        disabled={busy}
        data-testid="datalab-file-input"
        className="sr-only"
      />
      {error != null && error !== '' ? (
        <p role="alert" className="text-xs text-text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
