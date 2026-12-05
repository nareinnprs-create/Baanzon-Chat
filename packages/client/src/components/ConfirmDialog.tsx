import type { ReactNode } from 'react';
import OGDialogTemplate from './OGDialogTemplate';
import { OGDialog } from './OriginalDialog';
import { Button } from './Button';
import { Spinner } from '~/svgs';

export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** What will happen if the user confirms. A node so callers can name the record. */
  description?: ReactNode;
  confirmLabel: string;
  /** Paints the confirm button as a destructive action. */
  destructive?: boolean;
  /** Disables the confirm button and swaps its label for a spinner. */
  loading?: boolean;
  onConfirm: () => void;
}

/**
 * One confirm dialog for the whole app. Features used to rebuild this from
 * `OGDialog` + two buttons each time, which is why cancel labels, destructive
 * styling and the loading state disagreed between delete flows.
 */
export default function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  destructive = false,
  loading = false,
  onConfirm,
}: ConfirmDialogProps): JSX.Element {
  return (
    <OGDialog open={open} onOpenChange={onOpenChange}>
      <OGDialogTemplate
        title={title}
        showCloseButton={false}
        className="w-11/12 max-w-md"
        main={
          description != null ? (
            <div className="text-sm text-text-secondary">{description}</div>
          ) : undefined
        }
        buttons={
          <Button
            variant={destructive ? 'destructive' : 'default'}
            onClick={onConfirm}
            disabled={loading}
          >
            {loading ? <Spinner className="size-4" /> : confirmLabel}
          </Button>
        }
      />
    </OGDialog>
  );
}
