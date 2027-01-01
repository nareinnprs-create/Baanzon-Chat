import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import InstallPrompt, {
  INSTALL_DISMISSED_KEY,
  isIosDevice,
  isStandalone,
} from '~/components/Offline/InstallPrompt';

jest.mock('~/hooks/useLocalize', () => ({
  __esModule: true,
  default: () => (key: string) => key,
}));

type PromptEvent = Event & {
  prompt: jest.Mock;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform?: string }>;
};

const dispatchInstallPrompt = (outcome: 'accepted' | 'dismissed' = 'accepted'): PromptEvent => {
  const event = new Event('beforeinstallprompt', { cancelable: true }) as PromptEvent;
  event.prompt = jest.fn(async () => undefined);
  event.userChoice = Promise.resolve({ outcome });
  act(() => {
    window.dispatchEvent(event);
  });
  return event;
};

describe('InstallPrompt', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
    jest.restoreAllMocks();
  });

  it('stays hidden until the browser fires beforeinstallprompt', () => {
    render(<InstallPrompt />);
    expect(screen.queryByTestId('install-prompt')).not.toBeInTheDocument();

    dispatchInstallPrompt();
    expect(screen.getByTestId('install-prompt')).toBeInTheDocument();
  });

  it('calls prompt() and hides after the user accepts', async () => {
    render(<InstallPrompt />);
    const event = dispatchInstallPrompt('accepted');

    fireEvent.click(screen.getByTestId('install-prompt-install'));

    await waitFor(() => expect(event.prompt).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByTestId('install-prompt')).not.toBeInTheDocument());
  });

  it('persists dismissal when the user declines or dismisses', async () => {
    const { unmount } = render(<InstallPrompt />);
    const event = dispatchInstallPrompt('dismissed');

    fireEvent.click(screen.getByTestId('install-prompt-install'));
    await waitFor(() => expect(event.prompt).toHaveBeenCalled());
    await waitFor(() => expect(localStorage.getItem(INSTALL_DISMISSED_KEY)).toBe('1'));

    unmount();
    render(<InstallPrompt />);
    dispatchInstallPrompt();
    expect(screen.queryByTestId('install-prompt')).not.toBeInTheDocument();
  });

  it('hides immediately when the app is installed', () => {
    render(<InstallPrompt />);
    dispatchInstallPrompt();
    expect(screen.getByTestId('install-prompt')).toBeInTheDocument();

    act(() => {
      window.dispatchEvent(new Event('appinstalled'));
    });
    expect(screen.queryByTestId('install-prompt')).not.toBeInTheDocument();
  });

  it('shows Add to Home Screen guidance on iOS Safari without beforeinstallprompt', () => {
    const originalUa = navigator.userAgent;
    const originalPlatform = navigator.platform;
    Object.defineProperty(navigator, 'userAgent', {
      configurable: true,
      value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Safari/604.1',
    });
    Object.defineProperty(navigator, 'platform', { configurable: true, value: 'iPhone' });
    try {
      expect(isIosDevice()).toBe(true);
      render(<InstallPrompt />);
      expect(screen.getByTestId('install-prompt')).toBeInTheDocument();
      expect(screen.queryByTestId('install-prompt-install')).not.toBeInTheDocument();

      fireEvent.click(screen.getByTestId('install-prompt-dismiss'));
      expect(screen.queryByTestId('install-prompt')).not.toBeInTheDocument();
      expect(localStorage.getItem(INSTALL_DISMISSED_KEY)).toBe('1');
    } finally {
      Object.defineProperty(navigator, 'userAgent', { configurable: true, value: originalUa });
      Object.defineProperty(navigator, 'platform', {
        configurable: true,
        value: originalPlatform,
      });
    }
  });

  it('treats standalone display mode as already installed', () => {
    jest.spyOn(window, 'matchMedia').mockImplementation((query: string) => ({
      matches: query === '(display-mode: standalone)',
      media: query,
      onchange: null,
      addListener: jest.fn(),
      removeListener: jest.fn(),
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      dispatchEvent: jest.fn(),
    }));

    expect(isStandalone()).toBe(true);
    render(<InstallPrompt />);
    dispatchInstallPrompt();
    expect(screen.queryByTestId('install-prompt')).not.toBeInTheDocument();
  });
});
