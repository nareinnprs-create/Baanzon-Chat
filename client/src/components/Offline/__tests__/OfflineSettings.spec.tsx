import { Provider, createStore } from 'jotai';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  LOW_DATA_ATTR,
  LOW_DATA_STORAGE_KEY,
  applyLowDataMode,
} from '~/components/Offline/lowData';
import OfflineSettings, { formatAge } from '~/components/Offline/OfflineSettings';
import { getOfflineActionQueue } from '~/hooks/useOfflineQueue';
import { getOfflineCache } from '~/utils/offlineCache';

jest.mock('~/hooks/useLocalize', () => ({
  __esModule: true,
  default: () => (key: string) => key,
}));

const setOnline = (online: boolean): void => {
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: online });
};

const renderSettings = () =>
  render(
    <Provider store={createStore()}>
      <OfflineSettings />
    </Provider>,
  );

describe('OfflineSettings', () => {
  beforeEach(() => {
    localStorage.clear();
    getOfflineActionQueue().clear();
    getOfflineActionQueue().setHandler(null);
    getOfflineCache().clear();
    applyLowDataMode(false);
    setOnline(true);
    delete (navigator as Navigator & { connection?: unknown }).connection;
  });

  afterEach(() => {
    getOfflineActionQueue().clear();
    getOfflineActionQueue().setHandler(null);
    getOfflineCache().clear();
    applyLowDataMode(false);
    setOnline(true);
    delete (navigator as Navigator & { connection?: unknown }).connection;
    localStorage.clear();
  });

  it('localizes cache ages through copy keys with English fallbacks', () => {
    const now = 10 * 60 * 60 * 1000;
    const fallbackCopy = (_key: string, fallback: string) => fallback;

    expect(formatAge(now - 10_000, fallbackCopy, now)).toBe('just now');
    expect(formatAge(now - 5 * 60_000, fallbackCopy, now)).toBe('5m ago');
    expect(formatAge(now - 3 * 60 * 60_000, fallbackCopy, now)).toBe('3h ago');
    expect(formatAge(now - 2 * 24 * 60 * 60_000, fallbackCopy, now)).toBe('2d ago');

    const translatedCopy = (key: string, fallback: string) =>
      key === 'com_ui_offline_cache_age_minutes'
        ? '{{count}} मिनट पहले'
        : key === 'com_ui_offline_cache_age_just_now'
          ? 'अभी'
          : fallback;
    expect(formatAge(now - 10_000, translatedCopy, now)).toBe('अभी');
    expect(formatAge(now - 5 * 60_000, translatedCopy, now)).toBe('5 मिनट पहले');
  });

  it('shows the network summary', () => {
    setOnline(false);
    Object.defineProperty(navigator, 'connection', {
      configurable: true,
      value: {
        saveData: true,
        effectiveType: '2g',
        addEventListener: jest.fn(),
        removeEventListener: jest.fn(),
      },
    });

    renderSettings();

    const network = screen.getByTestId('offline-settings-network');
    expect(network).toHaveTextContent('Offline');
    expect(network).toHaveTextContent('2g');
    expect(network).toHaveTextContent('Save-Data');
    expect(screen.getByTestId('low-data-savedata-note')).toBeInTheDocument();
  });

  it('toggles and persists low-data mode, applying it to the document', () => {
    renderSettings();
    const toggle = screen.getByTestId('low-data-toggle');
    expect(toggle).not.toBeChecked();

    fireEvent.click(toggle);

    expect(toggle).toBeChecked();
    expect(localStorage.getItem(LOW_DATA_STORAGE_KEY)).toBe('1');
    expect(document.documentElement.getAttribute(LOW_DATA_ATTR)).toBe('true');

    fireEvent.click(toggle);

    expect(toggle).not.toBeChecked();
    expect(localStorage.getItem(LOW_DATA_STORAGE_KEY)).toBeNull();
    expect(document.documentElement.getAttribute(LOW_DATA_ATTR)).toBeNull();
  });

  it('lists cached workspace payloads and clears them', () => {
    getOfflineCache().write('notes', [{ id: 'n1' }]);
    getOfflineCache().write('today', { greeting: 'hi' });

    renderSettings();

    expect(screen.getByTestId('offline-cache-notes')).toHaveTextContent('notes');
    expect(screen.getByTestId('offline-cache-today')).toHaveTextContent('today');

    fireEvent.click(screen.getByTestId('offline-cache-clear'));

    expect(screen.getByTestId('offline-cache-empty')).toBeInTheDocument();
    expect(getOfflineCache().keys()).toEqual([]);
    expect(screen.getByTestId('offline-settings-status')).toHaveTextContent(
      'Cached workspace data cleared.',
    );
  });

  it('shows failed actions, clears their errors and syncs pending ones', async () => {
    getOfflineActionQueue().enqueue({ type: 'note.save', payload: { id: 'n1' } });
    await getOfflineActionQueue().flush(() => {
      throw new Error('down');
    });

    renderSettings();

    expect(screen.getByTestId('offline-settings-queue')).toHaveTextContent('1 failed.');
    fireEvent.click(screen.getByTestId('offline-settings-clear-failed'));

    expect(screen.getByTestId('offline-settings-status')).toHaveTextContent('Cleared 1 error(s)');
    expect(screen.queryByTestId('offline-settings-clear-failed')).not.toBeInTheDocument();

    const handler = jest.fn(async () => true);
    getOfflineActionQueue().setHandler(handler);
    await act(async () => {
      fireEvent.click(screen.getByTestId('offline-settings-sync'));
    });

    await waitFor(() => expect(handler).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId('offline-settings-status')).toHaveTextContent(
      'Synced 1 item(s), 0 still queued.',
    );
  });
});
