import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowRight, Compass, X } from 'lucide-react';
import type { TranslationKeys } from '~/hooks';
import { useLocalize } from '~/hooks';

export const PRODUCT_TOUR_KEY = 'baanzon.onboarding.tour.v1';

const STEPS: ReadonlyArray<{ titleKey: TranslationKeys; bodyKey: TranslationKeys }> = [
  {
    titleKey: 'com_ui_onboarding_tour_step_welcome_title',
    bodyKey: 'com_ui_onboarding_tour_step_welcome_body',
  },
  {
    titleKey: 'com_ui_onboarding_tour_step_chat_title',
    bodyKey: 'com_ui_onboarding_tour_step_chat_body',
  },
  {
    titleKey: 'com_ui_onboarding_tour_step_tools_title',
    bodyKey: 'com_ui_onboarding_tour_step_tools_body',
  },
  {
    titleKey: 'com_ui_onboarding_tour_step_import_title',
    bodyKey: 'com_ui_onboarding_tour_step_import_body',
  },
];

function hasSeenTour(): boolean {
  try {
    return window.localStorage.getItem(PRODUCT_TOUR_KEY) != null;
  } catch {
    return false;
  }
}

function markTour(status: 'done' | 'skipped'): void {
  try {
    window.localStorage.setItem(PRODUCT_TOUR_KEY, status);
  } catch {
    /* private mode: tour closes for this visit */
  }
}

/**
 * Lightweight first-run product tour. Self-gating from localStorage; pass
 * `forceOpen` to replay it from the onboarding center.
 */
export default function ProductTour({
  forceOpen = false,
  onClose,
}: {
  forceOpen?: boolean;
  onClose?: () => void;
}) {
  const localize = useLocalize();
  const [open, setOpen] = useState(() => forceOpen || !hasSeenTour());
  const [step, setStep] = useState(0);
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = 'product-tour-title';

  const close = useCallback(
    (status: 'done' | 'skipped') => {
      markTour(status);
      setOpen(false);
      onClose?.();
    },
    [onClose],
  );

  useEffect(() => {
    if (!open) return;
    dialogRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        close('skipped');
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, close]);

  if (!open || typeof document === 'undefined') {
    return null;
  }

  const current = STEPS[step];
  const isLast = step === STEPS.length - 1;

  return createPortal(
    <div
      className="fixed inset-0 z-[200] flex items-end justify-center bg-surface-overlay/50 sm:items-center sm:p-4"
      data-testid="product-tour-backdrop"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-testid="product-tour-dialog"
        className="flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl border border-border-light bg-surface-dialog text-text-primary shadow-[var(--shadow-dialog)] focus:outline-none sm:rounded-3xl"
      >
        <div className="flex items-center justify-between gap-3 border-b border-border-light px-5 py-4">
          <p className="flex items-center gap-2 text-xs font-medium uppercase tracking-[0.16em] text-text-secondary">
            <Compass className="size-4" aria-hidden="true" />
            {localize('com_ui_onboarding_tour_title')}
          </p>
          <button
            type="button"
            onClick={() => close('skipped')}
            aria-label={localize('com_ui_close')}
            data-testid="product-tour-close"
            className="inline-flex size-9 items-center justify-center rounded-full text-text-secondary hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
        <div className="px-5 py-5">
          <p className="text-xs text-text-secondary" data-testid="product-tour-step">
            {localize('com_ui_onboarding_tour_step_of', {
              current: step + 1,
              total: STEPS.length,
            })}
          </p>
          <h2 id={titleId} className="mt-1 text-lg font-semibold text-text-primary">
            {localize(current.titleKey)}
          </h2>
          <p className="mt-2 text-sm leading-6 text-text-secondary">
            {localize(current.bodyKey)}
          </p>
          <div className="mt-4 flex gap-1.5" aria-hidden="true">
            {STEPS.map((_, index) => (
              <span
                key={index}
                className={`h-1.5 flex-1 rounded-full ${
                  index <= step ? 'bg-accent-primary' : 'bg-surface-tertiary'
                }`}
              />
            ))}
          </div>
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-border-light px-5 py-4">
          <button
            type="button"
            onClick={() => close('skipped')}
            data-testid="product-tour-skip"
            className="min-h-11 rounded-full px-3 py-2 text-sm font-medium text-text-secondary hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
          >
            {localize('com_ui_onboarding_tour_skip')}
          </button>
          <div className="flex items-center gap-1.5">
            {step > 0 && (
              <button
                type="button"
                onClick={() => setStep((value) => Math.max(0, value - 1))}
                data-testid="product-tour-back"
                className="inline-flex min-h-11 items-center gap-1 rounded-full px-3 py-2 text-sm font-medium text-text-secondary hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
              >
                <ArrowLeft className="size-4" aria-hidden="true" />
                {localize('com_ui_onboarding_tour_back')}
              </button>
            )}
            <button
              type="button"
              onClick={() => (isLast ? close('done') : setStep((value) => value + 1))}
              data-testid={isLast ? 'product-tour-done' : 'product-tour-next'}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-surface-submit px-4 py-2 text-sm font-medium text-text-inverted hover:bg-surface-submit-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
            >
              {isLast
                ? localize('com_ui_onboarding_tour_done')
                : localize('com_ui_onboarding_tour_next')}
              {!isLast && <ArrowRight className="size-4" aria-hidden="true" />}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
