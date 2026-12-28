import { useCallback, useEffect, useRef, useState } from 'react';
import { useAtom, useSetAtom } from 'jotai';
import { useRecoilState } from 'recoil';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowRight, Check, Upload, X } from 'lucide-react';
import { CHAT_FIRST_ROLE_PRESETS, type ChatFirstRoleId } from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';
import { LANGUAGE_CHOICES, rememberLanguage } from '~/components/Chat/LanguageFirst';
import {
  chatFirstRoleAtom,
  completeRoleOnboardingAtom,
} from '~/components/ChatFirst/state';
import { getChatFirstIcon, localizeOrFallback } from '~/components/ChatFirst/utils';
import languageStore from '~/store/language';
import { useLocalize } from '~/hooks';

export const ONBOARDING_STATUS_KEY = 'baanzon.onboarding.v1';
export const ONBOARDING_MODE_KEY = 'baanzon.onboarding.mode';
export const ONBOARDING_TASK_KEY = 'baanzon.onboarding.task';

export type OnboardingMode = 'auto' | 'swift' | 'reasoning' | 'code';
export type OnboardingStatus = 'done' | 'skipped';

const TOTAL_STEPS = 3;

const STEP_TITLES: ReadonlyArray<TranslationKeys> = [
  'com_ui_language_first_title',
  'com_ui_preferences',
  'com_ui_examples',
];

const MODE_OPTIONS: ReadonlyArray<{
  id: OnboardingMode;
  title: TranslationKeys;
  hint?: TranslationKeys;
}> = [
  { id: 'auto', title: 'com_ui_auto' },
  { id: 'swift', title: 'com_ui_intent_swift', hint: 'com_ui_intent_swift_hint' },
  { id: 'reasoning', title: 'com_ui_intent_reasoning', hint: 'com_ui_intent_reasoning_hint' },
  { id: 'code', title: 'com_ui_intent_code', hint: 'com_ui_intent_code_hint' },
];

const TASK_KEYS: ReadonlyArray<TranslationKeys> = [
  'com_ui_starter_1',
  'com_ui_starter_2',
  'com_ui_starter_3',
];

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /** Nothing to persist without storage; the flow still closes for this visit. */
  }
}

export function hasCompletedOnboarding(): boolean {
  const status = readStorage(ONBOARDING_STATUS_KEY);
  return status === 'done' || status === 'skipped';
}

export function getOnboardingMode(): OnboardingMode {
  const stored = readStorage(ONBOARDING_MODE_KEY);
  return stored === 'swift' || stored === 'reasoning' || stored === 'code' || stored === 'auto'
    ? stored
    : 'auto';
}

function isSelectedLanguage(lang: string, code: string): boolean {
  if (lang === code) {
    return true;
  }
  return code === 'en-US' && (lang === 'en' || lang.startsWith('en-'));
}

/**
 * Lightweight post-signup onboarding: language, model/mode preference and a
 * first task suggestion. Self-gating from localStorage so it can be mounted in
 * the app shell or on the landing surface without a route change.
 */
export default function OnboardingFlow({
  onTaskSelect,
  onClose,
}: {
  /** Hands the chosen starter prompt back to the host (e.g. the composer). */
  onTaskSelect?: (text: string) => void;
  onClose?: () => void;
}) {
  const localize = useLocalize();
  const [lang, setLang] = useRecoilState(languageStore.lang);
  const [visible, setVisible] = useState(() => !hasCompletedOnboarding());
  const [step, setStep] = useState(0);
  const [mode, setMode] = useState<OnboardingMode>(getOnboardingMode);
  const [role, setRole] = useAtom(chatFirstRoleAtom);
  const completeRoleOnboarding = useSetAtom(completeRoleOnboardingAtom);
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = 'onboarding-title';

  const close = useCallback(
    (status: OnboardingStatus) => {
      writeStorage(ONBOARDING_STATUS_KEY, status);
      setVisible(false);
      onClose?.();
    },
    [onClose],
  );
  const skip = useCallback(() => close('skipped'), [close]);
  const finish = useCallback(() => close('done'), [close]);

  useEffect(() => {
    if (!visible) {
      return;
    }
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialogRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        skip();
        return;
      }
      if (event.key !== 'Tab' || !dialogRef.current) {
        return;
      }
      const focusable = dialogRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], select, [tabindex]:not([tabindex="-1"])',
      );
      if (focusable.length === 0) {
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      previous?.focus?.();
    };
  }, [visible, skip]);

  if (!visible || typeof document === 'undefined') {
    return null;
  }

  const chooseLanguage = (code: string) => {
    setLang(code);
    rememberLanguage(code);
  };

  const chooseMode = (next: OnboardingMode) => {
    setMode(next);
    writeStorage(ONBOARDING_MODE_KEY, next);
  };

  const chooseTask = (key: TranslationKeys) => {
    const text = localize(key);
    writeStorage(ONBOARDING_TASK_KEY, text);
    onTaskSelect?.(text);
    finish();
  };

  const chooseRole = (id: ChatFirstRoleId) => {
    setRole(id);
    completeRoleOnboarding({ role: id });
  };

  /**
   * Portaled to body: the landing surface uses transform-gpu, which turns an
   * ancestor into the containing block for fixed descendants and clips this
   * overlay to the brand block instead of the viewport.
   */
  return createPortal(
    <div
      className="fixed inset-0 z-[200] flex items-end justify-center bg-surface-overlay/50 sm:items-center sm:p-4"
      data-testid="onboarding-backdrop"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-testid="onboarding-dialog"
        className="animate-fadeIn flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-border-light bg-surface-dialog text-text-primary shadow-[var(--shadow-dialog)] focus:outline-none motion-reduce:animate-none sm:max-h-[90dvh] sm:rounded-3xl"
      >
        <div className="flex shrink-0 flex-col gap-3 border-b border-border-light px-5 pb-3 pt-5 sm:px-6 sm:pt-6">
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs font-medium uppercase tracking-[0.16em] text-text-secondary">
              {localize('com_ui_getting_started')}
            </p>
            <button
              type="button"
              onClick={skip}
              aria-label={localize('com_ui_close')}
              data-testid="onboarding-close"
              className="-mr-1 -mt-1 inline-flex size-11 shrink-0 items-center justify-center rounded-full text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>

          <div className="flex gap-1.5" aria-hidden="true">
            {Array.from({ length: TOTAL_STEPS }).map((_, index) => (
              <span
                key={index}
                className={`h-1.5 flex-1 rounded-full ${
                  index <= step ? 'bg-accent-primary' : 'bg-surface-tertiary'
                }`}
              />
            ))}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 sm:px-6 sm:py-5">
          <h2 id={titleId} className="text-lg font-semibold tracking-tight text-text-primary">
            {localize(STEP_TITLES[step])}
          </h2>

          {step === 0 && (
            <>
              <p className="mt-1 text-sm text-text-secondary">
                {localize('com_ui_language_first_hint')}
              </p>
              <div
                data-testid="onboarding-language-grid"
                className="mt-4 grid max-h-[44dvh] grid-cols-2 gap-2 overflow-y-auto overscroll-contain pr-1 sm:grid-cols-4"
              >
                {LANGUAGE_CHOICES.map(({ code, label }) => {
                  const active = isSelectedLanguage(lang, code);
                  return (
                    <button
                      key={code}
                      type="button"
                      lang={code}
                      onClick={() => chooseLanguage(code)}
                      aria-pressed={active}
                      data-testid={`onboarding-language-${code}`}
                      className={`min-h-11 rounded-xl border px-3 py-2 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary ${
                        active
                          ? 'border-accent-primary bg-surface-tertiary font-medium text-text-primary'
                          : 'border-border-light bg-surface-secondary text-text-secondary hover:border-border-medium hover:text-text-primary'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {step === 1 && (
            <>
              <div className="mt-4 grid gap-2 sm:grid-cols-2">
                {MODE_OPTIONS.map(({ id, title, hint }) => {
                  const active = mode === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => chooseMode(id)}
                      aria-pressed={active}
                      data-testid={`onboarding-mode-${id}`}
                      className={`min-h-11 rounded-xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary ${
                        active
                          ? 'border-accent-primary bg-surface-tertiary'
                          : 'border-border-light bg-surface-secondary hover:border-border-medium hover:bg-surface-tertiary'
                      }`}
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium text-text-primary">
                          {localize(title)}
                        </span>
                        {active && (
                          <Check
                            className="size-4 shrink-0 text-accent-primary"
                            aria-hidden="true"
                          />
                        )}
                      </span>
                      {hint && (
                        <span className="mt-1 block text-xs leading-5 text-text-secondary">
                          {localize(hint)}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="mt-4">
                <p className="text-xs font-medium uppercase tracking-[0.12em] text-text-secondary">
                  {localize('com_ui_onboarding_role_title')}
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {CHAT_FIRST_ROLE_PRESETS.map((preset) => {
                    const Icon = getChatFirstIcon(preset.icon);
                    const active = role === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => chooseRole(preset.id as ChatFirstRoleId)}
                        aria-pressed={active}
                        data-testid={`onboarding-role-${preset.id}`}
                        className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary ${
                          active
                            ? 'border-accent-primary bg-surface-tertiary text-text-primary'
                            : 'border-border-light bg-surface-secondary text-text-secondary hover:border-border-medium hover:text-text-primary'
                        }`}
                      >
                        <Icon className="size-3.5" aria-hidden="true" />
                        {localizeOrFallback(localize, preset.titleKey, preset.fallbackTitle)}
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {step === 2 && (
            <div className="mt-4 flex flex-col gap-2">
              {TASK_KEYS.map((key, index) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => chooseTask(key)}
                  data-testid={`onboarding-task-${index}`}
                  className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border border-border-light bg-surface-secondary px-4 py-3 text-left text-sm text-text-primary transition-colors hover:border-border-heavy hover:bg-surface-tertiary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
                >
                  <span>{localize(key)}</span>
                  <ArrowRight className="size-4 shrink-0 text-text-secondary" aria-hidden="true" />
                </button>
              ))}
              <a
                href="/onboarding#import"
                onClick={finish}
                data-testid="onboarding-import-open"
                className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border border-dashed border-border-medium bg-surface-primary px-4 py-3 text-left text-sm font-medium text-text-primary transition-colors hover:bg-surface-tertiary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
              >
                <span className="flex items-center gap-2">
                  <Upload className="size-4 text-text-secondary" aria-hidden="true" />
                  {localize('com_ui_import_wizard_embedded_open')}
                </span>
                <ArrowRight className="size-4 shrink-0 text-text-secondary" aria-hidden="true" />
              </a>
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-border-light bg-surface-dialog px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4 sm:px-6 sm:pb-4">
          <div className="flex items-center gap-1">
            {step > 0 && (
              <button
                type="button"
                onClick={() => setStep((current) => Math.max(0, current - 1))}
                data-testid="onboarding-back"
                className="inline-flex min-h-11 items-center gap-1 rounded-full px-3 py-2 text-sm font-medium text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
              >
                <ArrowLeft className="size-4" aria-hidden="true" />
                {localize('com_ui_back')}
              </button>
            )}
            <button
              type="button"
              onClick={skip}
              data-testid="onboarding-skip"
              className="min-h-11 rounded-full px-3 py-2 text-sm font-medium text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
            >
              {localize('com_ui_skip')}
            </button>
          </div>
          {step < TOTAL_STEPS - 1 ? (
            <button
              type="button"
              onClick={() => setStep((current) => Math.min(TOTAL_STEPS - 1, current + 1))}
              data-testid="onboarding-next"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-surface-submit px-4 py-2 text-sm font-medium text-text-inverted transition-colors hover:bg-surface-submit-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
            >
              {localize('com_ui_next')}
              <ArrowRight className="size-4" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              onClick={finish}
              data-testid="onboarding-done"
              className="inline-flex min-h-11 items-center rounded-full bg-surface-submit px-4 py-2 text-sm font-medium text-text-inverted transition-colors hover:bg-surface-submit-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
            >
              {localize('com_ui_done')}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
