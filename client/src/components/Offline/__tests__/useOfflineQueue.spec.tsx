import { Provider, createStore } from 'jotai';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { OfflineSendItem } from '~/utils/offline';
import useOfflineQueue, { MAX_PENDING_SENDS } from '~/hooks/useOfflineQueue';
import { getOfflineQueue } from '~/utils/offline';

jest.mock('@librechat/client', () => ({
  useToastContext: () => ({ showToast: jest.fn() }),
}));

jest.mock('~/hooks/useLocalize', () => ({
  __esModule: true,
  default: () => (key: string) => key,
}));

const setOnline = (online: boolean): void => {
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: online });
};

const wrapper = ({ children }: { children: ReactNode }) => (
  <Provider store={createStore()}>{children}</Provider>
);

const clearSendQueue = async (): Promise<void> => {
  const queue = getOfflineQueue();
  for (const item of await queue.list()) {
    await queue.removeForDraft(item.draftId);
  }
};

describe('useOfflineQueue (chat sends)', () => {
  beforeEach(async () => {
    setOnline(false);
    await clearSendQueue();
  });

  afterEach(async () => {
    await clearSendQueue();
    setOnline(true);
  });

  it('deduplicates identical offline sends in the same conversation', async () => {
    const send = jest.fn(async () => true);
    const { result } = renderHook(
      () => useOfflineQueue({ send, conversationId: 'dedupe-convo', notify: false }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.isOnline).toBe(false));

    let firstId = '';
    let secondId = '';
    await act(async () => {
      const first = await result.current.enqueueSend({ text: 'same message' });
      const second = await result.current.enqueueSend({ text: 'same message' });
      firstId = first.id;
      secondId = second.id;
    });

    expect(secondId).toBe(firstId);
    expect(result.current.pendingCount).toBe(1);
  });

  it('rejects sends once the queue is at MAX_PENDING_SENDS', async () => {
    const send = jest.fn(async () => true);
    const { result } = renderHook(
      () => useOfflineQueue({ send, conversationId: 'full-convo', notify: false }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.isOnline).toBe(false));

    await act(async () => {
      for (let i = 0; i < MAX_PENDING_SENDS; i++) {
        await result.current.enqueueSend({ text: `message ${i}` });
      }
    });
    expect(result.current.pendingCount).toBe(MAX_PENDING_SENDS);

    let errorMessage: string | undefined;
    await act(async () => {
      try {
        await result.current.enqueueSend({ text: 'overflow' });
      } catch (caught) {
        errorMessage = caught instanceof Error ? caught.message : String(caught);
      }
    });
    expect(errorMessage).toBe('Offline queue is full');
  });

  it('auto-drains queued sends when the browser reconnects', async () => {
    const send = jest.fn(async (_item: OfflineSendItem) => true);
    const { result } = renderHook(
      () => useOfflineQueue({ send, conversationId: 'reconnect-convo', notify: false }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.isOnline).toBe(false));

    await act(async () => {
      await result.current.enqueueSend({ text: 'send me later' });
    });
    expect(send).not.toHaveBeenCalled();

    await act(async () => {
      setOnline(true);
      window.dispatchEvent(new Event('online'));
    });

    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(result.current.pendingCount).toBe(0));
    expect(send.mock.calls[0][0]).toMatchObject({
      text: 'send me later',
      conversationId: 'reconnect-convo',
    });
  });
});
