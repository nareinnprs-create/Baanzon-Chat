import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

interface ComposerToolsSheetProps {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  /** Phones use a bottom sheet; wide screens anchor a popover to the trigger. */
  variant?: 'sheet' | 'popover';
}

/**
 * Parks the secondary/advanced composer tools off the main toolbar: a bottom
 * sheet on narrow screens and a popover above the trigger on wide screens.
 * Mounted only while open.
 */
export default function ComposerToolsSheet({
  open,
  onClose,
  children,
  variant = 'sheet',
}: ComposerToolsSheetProps) {
  const localize = useLocalize();
  const panelRef = useRef<HTMLDivElement>(null);
  const previouslyFocused = useRef<HTMLElement | null>(null);
  const isPopover = variant === 'popover';

  // Move focus into the panel and hand it back to the trigger on close, so a
  // keyboard user is never stranded behind the backdrop.
  useEffect(() => {
    if (!open) {
      return;
    }
    previouslyFocused.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panelRef.current?.querySelector<HTMLButtonElement>('[data-sheet-close]')?.focus();
    return () => previouslyFocused.current?.focus?.();
  }, [open]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      if (!isPopover) {
        return;
      }
      const target = event.target;
      if (!(target instanceof Node)) {
        return;
      }
      if (panelRef.current?.contains(target)) {
        return;
      }
      if (target instanceof Element && target.closest('[data-composer-tools-trigger]') != null) {
        return;
      }
      onClose();
    };
    document.addEventListener('keydown', handleKey);
    if (isPopover) {
      document.addEventListener('mousedown', handlePointerDown);
      document.addEventListener('touchstart', handlePointerDown);
    }
    return () => {
      document.removeEventListener('keydown', handleKey);
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
    };
  }, [open, onClose, isPopover]);

  if (!open) {
    return null;
  }

  const header = (
    <div className="mb-3 flex items-center justify-between gap-2">
      <span className="text-sm font-medium text-text-primary">
        {localize('com_ui_composer_tools')}
      </span>
      <button
        type="button"
        data-sheet-close
        onClick={onClose}
        aria-label={localize('com_ui_close')}
        className={cn(
          'inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-text-secondary',
          'transition-colors hover:bg-surface-hover hover:text-text-primary',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary',
        )}
      >
        <X className="size-4" aria-hidden="true" />
      </button>
    </div>
  );

  const body = <div className="flex flex-wrap items-center gap-2">{children}</div>;

  if (isPopover) {
    return (
      <div
        ref={panelRef}
        id="composer-tools-sheet"
        data-testid="composer-tools-popover"
        role="dialog"
        aria-label={localize('com_ui_composer_tools')}
        className={cn(
          'absolute bottom-full right-0 z-40 mb-2 w-[min(22rem,calc(100vw-2rem))]',
          'max-h-[min(60vh,24rem)] overflow-y-auto rounded-xl border border-border-light',
          'bg-surface-primary p-3 shadow-xl',
        )}
      >
        {header}
        {body}
      </div>
    );
  }

  return (
    <div
      id="composer-tools-sheet"
      data-testid="composer-tools-sheet"
      className="fixed inset-0 z-[60] flex items-end md:hidden"
      role="dialog"
      aria-modal="true"
      aria-label={localize('com_ui_composer_tools')}
    >
      <button
        type="button"
        tabIndex={-1}
        aria-hidden="true"
        className="absolute inset-0 bg-surface-overlay/40"
        onClick={onClose}
      />
      <div
        ref={panelRef}
        className={cn(
          'relative max-h-[min(80vh,32rem)] w-full overflow-y-auto rounded-t-2xl border-t border-border-light',
          'bg-surface-primary p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] shadow-xl',
        )}
      >
        {header}
        {body}
      </div>
    </div>
  );
}
