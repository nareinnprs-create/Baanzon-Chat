import { Provider, createStore } from 'jotai';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  LOW_DATA_ATTR,
  LOW_DATA_STORAGE_KEY,
  applyLowDataMode,
} from '~/components/Offline/lowData';
import { getOfflineActionQueue } from '~/hooks/useOfflineQueue';
import OfflineBanner from '~/components/Offline/OfflineBanner';

jest.mock('~/hooks/useLocalize', () => ({
  __esModule: true,
  default: () => (key: string) => key,
}));

const setOnline = (online: boolean): void => {
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: online });
};

const installConnection = (initial: { saveData?: boolean; effectiveType?: string } = {}) => {
  const connection = {
    saveData: initial.saveData ?? false,
    effectiveType: initial.effectiveType ?? '4g',
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
  };
  Object.defineProperty(navigator, 'connection', { configurable: true, value: connection });
  return connection;
};

const renderBanner = () =>
  render(
    <Provider store={createStore()}>
      <OfflineBanner />
    </Provider>,
  );

describe('OfflineBanner', () => {
  beforeEach(() => {
    localStorage.clear();
    getOfflineActionQueue().clear();
    getOfflineActionQueue().setHandler(null);
    setOnline(true);
    delete (navigator as Navigator & { connection?: unknown }).connection;
    applyLowDataMode(false);
  });

  afterEach(() => {
    getOfflineActionQueue().clear();
    getOfflineActionQueue().setHandler(null);
    setOnline(true);
    delete (navigator as Navigator & { connection?: unknown }).connection;
    applyLowDataMode(false);
    localStorage.clear();
  });

  it('renders nothing while online on a normal connection with an empty queue', () => {
    const { container } = renderBanner();
    expect(container).toBeEmptyDOMElement();
  });

  it('shows a polite offline banner with queued action count', () => {
    setOnline(false);
    getOfflineActionQueue().enqueue({ type: 'task.complete', payload: { id: 't1' } });

    renderBanner();

    const banner = screen.getByTestId('offline-banner');
    expect(banner).toHaveAttribute('role', 'status');
    expect(banner).toHaveAttribute('aria-live', 'polite');
    expect(banner).toHaveTextContent('Offline');
    expect(banner).toHaveTextContent('Cached notes and drafts are available');
    expect(screen.getByTestId('offline-banner-queued')).toHaveTextContent('1 item(s) saved');
  });

  it('prompts for low-data mode on a slow connection and persists the choice', () => {
    setOnline(true);
    installConnection({ effectiveType: '2g', saveData: false });

    renderBanner();

    expect(screen.getByTestId('offline-banner-slow')).toHaveTextContent('Slow connection (2g)');

    fireEvent.click(screen.getByTestId('offline-banner-low-data'));

    expect(localStorage.getItem(LOW_DATA_STORAGE_KEY)).toBe('1');
    expect(document.documentElement.getAttribute(LOW_DATA_ATTR)).toBe('true');
  });

  it('activates low-data mode automatically when Save-Data is on', () => {
    setOnline(true);
    installConnection({ effectiveType: '4g', saveData: true });

    const { container } = renderBanner();

    expect(container).toBeEmptyDOMElement();
    expect(document.documentElement.getAttribute(LOW_DATA_ATTR)).toBe('true');
  });

  it('shows failed actions and drains them after Retry', async () => {
    getOfflineActionQueue().enqueue({ type: 'note.save', payload: { id: 'n1' } });
    await getOfflineActionQueue().flush(() => {
      throw new Error('down');
    });

    renderBanner();

    expect(screen.getByTestId('offline-banner-failed')).toHaveTextContent(
      "Couldn't sync 1 saved item(s).",
    );

    const handler = jest.fn(async () => true);
    getOfflineActionQueue().setHandler(handler);
    fireEvent.click(screen.getByTestId('offline-banner-retry'));

    await waitFor(() => expect(handler).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByTestId('offline-banner')).not.toBeInTheDocument());
  });

  it('shows queued actions with a Sync now button when back online', async () => {
    getOfflineActionQueue().enqueue({ type: 'task.complete', payload: { id: 't1' } });
    const handler = jest.fn(async () => true);
    getOfflineActionQueue().setHandler(handler);

    renderBanner();

    expect(screen.getByTestId('offline-banner-queued')).toHaveTextContent(
      '1 saved item(s) waiting to sync.',
    );
    await act(async () => {
      fireEvent.click(screen.getByTestId('offline-banner-sync'));
    });

    await waitFor(() => expect(handler).toHaveBeenCalledTimes(1));
  });
});
