import { Upload } from 'lucide-react';
import { useLocalize } from '~/hooks';

/** Composer-local drag-and-drop target feedback. The surface itself owns the
 *  drop handlers, so the overlay stays pointer-transparent. */
export default function ComposerDropOverlay({ visible }: { visible: boolean }) {
  const localize = useLocalize();

  if (!visible) {
    return null;
  }

  return (
    <div
      data-testid="composer-drop-overlay"
      role="status"
      aria-live="polite"
      className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed border-ring-primary bg-surface-primary/90 p-4 text-center text-text-primary"
    >
      <Upload className="size-6 text-text-secondary" aria-hidden="true" />
      <p className="text-sm font-medium">{localize('com_ui_upload_files')}</p>
      <p className="text-xs text-text-secondary">{localize('com_ui_drag_drop')}</p>
    </div>
  );
}
