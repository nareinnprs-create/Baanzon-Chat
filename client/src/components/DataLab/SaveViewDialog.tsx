import { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';
import { Button } from '@librechat/client';
import { DATA_LAB_LABELS } from './labels';
import { useLocalize } from '~/hooks';

export interface SaveViewDialogProps {
  open: boolean;
  name: string;
  nameError?: string | null;
  error?: string | null;
  saving?: boolean;
  onNameChange: (name: string) => void;
  onSave: () => void | Promise<void>;
  onClose: () => void;
}

/** Modal dialog for naming and saving the current Data Lab view. */
export default function SaveViewDialog({
  open,
  name,
  nameError,
  error,
  saving = false,
  onNameChange,
  onSave,
  onClose,
}: SaveViewDialogProps) {
  const localize = useLocalize();
  const titleId = useId();
  const nameId = useId();
  const nameErrorId = useId();
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      inputRef.current?.focus();
    }
  }, [open]);

  if (!open) {
    return null;
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
      <button
        type="button"
        aria-label={localize(DATA_LAB_LABELS.close)}
        onClick={onClose}
        className="absolute inset-0 cursor-default bg-surface-overlay/60"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative z-10 w-full max-w-sm rounded-xl border border-border-light bg-surface-primary p-4 shadow-lg"
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            onClose();
          }
        }}
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 id={titleId} className="text-sm font-semibold text-text-primary">
            {localize(DATA_LAB_LABELS.saveDialogTitle)}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={localize(DATA_LAB_LABELS.close)}
            className="rounded p-1 text-text-secondary hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void onSave();
          }}
        >
          <label htmlFor={nameId} className="flex flex-col gap-1 text-xs text-text-secondary">
            {localize(DATA_LAB_LABELS.saveViewName)}
            <input
              ref={inputRef}
              id={nameId}
              type="text"
              value={name}
              onChange={(event) => onNameChange(event.target.value)}
              aria-label={localize(DATA_LAB_LABELS.saveViewName)}
              aria-invalid={nameError ? true : undefined}
              aria-describedby={nameError ? nameErrorId : undefined}
              maxLength={80}
              placeholder={localize(DATA_LAB_LABELS.saveViewName)}
              className="rounded-md border border-border-light bg-surface-primary px-2 py-1.5 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
            />
          </label>
          {nameError ? (
            <p id={nameErrorId} role="alert" className="text-xs text-text-destructive">
              {nameError}
            </p>
          ) : null}
          {error ? (
            <p role="alert" className="text-xs text-text-destructive">
              {error}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={onClose}>
              {localize(DATA_LAB_LABELS.cancel)}
            </Button>
            <Button
              type="submit"
              variant="submit"
              size="sm"
              disabled={saving}
              data-testid="datalab-save-view-confirm"
            >
              {localize(DATA_LAB_LABELS.save)}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
