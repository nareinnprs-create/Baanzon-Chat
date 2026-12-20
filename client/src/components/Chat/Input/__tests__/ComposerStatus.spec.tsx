import { createStore, Provider } from 'jotai';
import { fireEvent, render, screen } from '@testing-library/react';
import type { OfflineSendItem } from '~/utils/offline';
import { offlineOnlineAtom, offlinePendingSendsAtom } from '~/utils/offline';
import ComposerStatus from '../ComposerStatus';

jest.setTimeout(30000);

const mockFlush = jest.fn();

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

jest.mock('~/utils/offline', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { atom } = require('jotai');
  return {
    offlineOnlineAtom: atom(true),
    offlinePendingSendsAtom: atom([]),
    getOfflineQueue: () => ({ flush: mockFlush }),
  };
});

const pendingItem = (overrides: Partial<OfflineSendItem> = {}): OfflineSendItem => ({
  id: 'item-1',
  draftId: 'draft-1',
  conversationId: 'convo-1',
  text: 'hello',
  createdAt: 1,
  attempts: 0,
  status: 'pending',
  ...overrides,
});

function renderStatus(initial?: { online?: boolean; pending?: OfflineSendItem[] }) {
  const store = createStore();
  if (initial?.online !== undefined) {
    store.set(offlineOnlineAtom, initial.online);
  }
  if (initial?.pending !== undefined) {
    store.set(offlinePendingSendsAtom, initial.pending);
  }
  return render(
    <Provider store={store}>
      <ComposerStatus conversationId="convo-1" />
    </Provider>,
  );
}

describe('ComposerStatus', () => {
  it('renders nothing while online with an empty queue', () => {
    const { container } = renderStatus();
    expect(container).toBeEmptyDOMElement();
  });

  it('shows the offline state as a polite live region', () => {
    renderStatus({ online: false });
    const status = screen.getByTestId('composer-status');
    expect(status).toHaveAttribute('role', 'status');
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(status).toHaveTextContent('com_ui_offline');
    expect(status).toHaveTextContent("Messages will send when you're back online.");
  });

  it('shows a queued notice when back online with pending sends', () => {
    renderStatus({ pending: [pendingItem()] });
    expect(screen.getByTestId('composer-status')).toHaveTextContent('com_ui_offline_send_queued');
  });

  it('offers retry for failed offline sends', () => {
    renderStatus({ pending: [pendingItem({ status: 'failed', error: 'network' })] });
    const status = screen.getByTestId('composer-status');
    expect(status).toHaveTextContent('com_ui_offline_send_failed');

    fireEvent.click(screen.getByTestId('composer-status-retry'));
    expect(mockFlush).toHaveBeenCalledWith({ conversationId: 'convo-1' });
  });
});
