import { useCallback, useEffect, useState } from 'react';
import { Download, X } from 'lucide-react';
import { localizeOrFallback } from '~/components/ChatFirst/utils';
import useLocalize from '~/hooks/useLocalize';
import cn from '~/utils/cn';

export const INSTALL_DISMISSED_KEY = 'baanzon.installPromptDismissed';

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform?: string }>;
};

export const isIosDevice = (): boolean => {
  if (typeof navigator === 'undefined') {
    return false;
  }
  const ua = navigator.userAgent || '';
  const ipadOs =
    navigator.platform === 'MacIntel' &&
    typeof navigator.maxTouchPoints === 'number' &&
    navigator.maxTouchPoints > 1;
  return /iPad|iPhone|iPod/.test(ua) || ipadOs;
};

export const isStandalone = (): boolean => {
  if (typeof window === 'undefined') {
    return false;
  }
  const standalone =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(display-mode: standalone)').matches
      : false;
  const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return standalone || iosStandalone;
};

const readDismissed = (): boolean => {
  try {
    return localStorage.getItem(INSTALL_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
};

/**
 * PWA install prompt: listens for `beforeinstallprompt`, hides itself when
 * already installed (standalone display mode) or dismissed, and persists the
 * dismissal. Browsers without the event (iOS Safari) simply render nothing.
 */
export default function InstallPrompt({ className }: { className?: string }) {
  const localize = useLocalize();
  const copy = (key: string, fallback: string): string =>
    localizeOrFallback(localize, key, fallback);
  const [promptEvent, setPromptEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState<boolean>(isStandalone);
  const [dismissed, setDismissed] = useState<boolean>(readDismissed);

  useEffect(() => {
    const onPrompt = (event: Event): void => {
      event.preventDefault();
      setPromptEvent(event as BeforeInstallPromptEvent);
    };
    const onInstalled = (): void => {
      setInstalled(true);
      setPromptEvent(null);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const dismiss = useCallback((): void => {
    setDismissed(true);
    try {
      localStorage.setItem(INSTALL_DISMISSED_KEY, '1');
    } catch {
      // Blocked storage: dismissed for this session only.
    }
  }, []);

  const install = async (): Promise<void> => {
    if (promptEvent == null) {
      return;
    }
    const event = promptEvent;
    setPromptEvent(null);
    try {
      await event.prompt();
      const choice = await event.userChoice.catch(() => ({ outcome: 'dismissed' as const }));
      if (choice.outcome !== 'accepted') {
        dismiss();
      }
    } catch {
      dismiss();
    }
  };

  if (installed || dismissed) {
    return null;
  }

  if (promptEvent == null) {
    if (!isIosDevice()) {
      return null;
    }
    return (
      <div
        data-testid="install-prompt"
        role="region"
        aria-label={copy('com_ui_install_app', 'Install app')}
        className={cn(
          'flex flex-wrap items-center gap-2 border-b border-border-light bg-surface-secondary px-3 py-2 text-xs text-text-secondary',
          className,
        )}
      >
        <Download className="size-3.5 shrink-0" aria-hidden="true" />
        <span className="flex-1">
          {copy(
            'com_ui_install_ios_body',
            'Tap Share, then "Add to Home Screen" to install Baanzon.',
          )}
        </span>
        <button
          type="button"
          data-testid="install-prompt-dismiss"
          aria-label={copy('com_ui_dismiss', 'Dismiss')}
          onClick={dismiss}
          className={cn(
            'inline-flex size-11 items-center justify-center rounded-lg text-text-secondary',
            'transition-colors hover:bg-surface-hover',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary',
          )}
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>
    );
  }

  return (
    <div
      data-testid="install-prompt"
      role="region"
      aria-label={copy('com_ui_install_app', 'Install app')}
      className={cn(
        'flex flex-wrap items-center gap-2 border-b border-border-light bg-surface-secondary px-3 py-2 text-xs text-text-secondary',
        className,
      )}
    >
      <Download className="size-3.5 shrink-0" aria-hidden="true" />
      <span className="flex-1">
        {copy(
          'com_ui_install_app_body',
          'Install Baanzon for faster launches and offline access to cached notes.',
        )}
      </span>
      <button
        type="button"
        data-testid="install-prompt-install"
        onClick={() => void install()}
        className={cn(
          'inline-flex min-h-11 items-center rounded-lg border border-border-light px-2.5',
          'font-medium text-text-primary transition-colors hover:bg-surface-hover',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary',
        )}
      >
        {copy('com_ui_install_app', 'Install app')}
      </button>
      <button
        type="button"
        data-testid="install-prompt-dismiss"
        aria-label={copy('com_ui_dismiss', 'Dismiss')}
        onClick={dismiss}
        className={cn(
          'inline-flex size-11 items-center justify-center rounded-lg text-text-secondary',
          'transition-colors hover:bg-surface-hover',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary',
        )}
      >
        <X className="size-4" aria-hidden="true" />
      </button>
    </div>
  );
}
