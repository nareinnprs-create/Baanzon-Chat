import { act, render, screen } from '@testing-library/react';
import type { CollabStreamEvent } from '../types';
import { useCollabStream } from '../hooks/useCollabStream';

interface MockSseInstance {
  url: string;
  options: { headers?: Record<string, string> };
  listeners: Record<string, Array<(event: unknown) => void>>;
  onerror: (() => void) | null;
  closed: boolean;
  addEventListener: (type: string, listener: (event: unknown) => void) => void;
  emit: (type: string, event: unknown) => void;
  close: () => void;
}

const mockSseInstances: MockSseInstance[] = [];

jest.mock('sse.js', () => ({
  SSE: jest
    .fn()
    .mockImplementation((url: string, options: { headers?: Record<string, string> }) => {
      const listeners: Record<string, Array<(event: unknown) => void>> = {};
      const instance: MockSseInstance = {
        url,
        options,
        listeners,
        onerror: null,
        closed: false,
        addEventListener(type, listener) {
          listeners[type] = listeners[type] ?? [];
          listeners[type].push(listener);
        },
        emit(type, event) {
          for (const listener of listeners[type] ?? []) {
            listener(event);
          }
        },
        close() {
          instance.closed = true;
        },
      };
      mockSseInstances.push(instance);
      return instance;
    }),
}));

function Harness({
  roomId = 'room-1',
  token = 'token-1',
  initialLastEventId = null,
  onEvent,
}: {
  roomId?: string;
  token?: string;
  initialLastEventId?: number | null;
  onEvent: (event: CollabStreamEvent) => void;
}) {
  const status = useCollabStream({ roomId, token, initialLastEventId, onEvent });
  return <div data-testid="status">{status}</div>;
}

function event(seq: number): CollabStreamEvent {
  return {
    seq,
    roomId: 'room-1',
    type: 'activity',
    actor: 'user-2',
    payload: { seq },
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

describe('useCollabStream', () => {
  beforeEach(() => {
    mockSseInstances.length = 0;
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('connects with bearer auth, becomes connected on ready and forwards events', () => {
    const onEvent = jest.fn();
    render(<Harness onEvent={onEvent} />);

    expect(mockSseInstances).toHaveLength(1);
    const stream = mockSseInstances[0];
    expect(stream.url).toContain('/api/collab/rooms/room-1/events');
    expect(stream.url).not.toContain('lastEventId');
    expect(stream.options.headers).toEqual({ Authorization: 'Bearer token-1' });
    expect(screen.getByTestId('status')).toHaveTextContent('connecting');

    act(() => {
      stream.emit('ready', {
        data: JSON.stringify({ roomId: 'room-1', lastSeq: 2 }),
      });
    });
    expect(screen.getByTestId('status')).toHaveTextContent('connected');

    act(() => {
      stream.emit('activity', {
        data: JSON.stringify(event(3)),
        lastEventId: '3',
      });
    });
    expect(onEvent).toHaveBeenCalledWith(event(3));
  });

  it('reconnects with exponential backoff and resumes from the last event id', () => {
    jest.useFakeTimers();
    const onEvent = jest.fn();
    render(<Harness onEvent={onEvent} />);

    const first = mockSseInstances[0];
    act(() => {
      first.emit('ready', { data: JSON.stringify({ roomId: 'room-1', lastSeq: 1 }) });
      first.emit('activity', { data: JSON.stringify(event(2)), lastEventId: '2' });
    });

    act(() => {
      first.onerror?.();
    });
    expect(first.closed).toBe(true);
    expect(screen.getByTestId('status')).toHaveTextContent('disconnected');

    act(() => {
      jest.advanceTimersByTime(999);
    });
    expect(mockSseInstances).toHaveLength(1);

    act(() => {
      jest.advanceTimersByTime(1);
    });
    expect(mockSseInstances).toHaveLength(2);
    const second = mockSseInstances[1];
    expect(second.url).toContain('lastEventId=2');
    expect(second.options.headers?.['Last-Event-ID']).toBe('2');

    act(() => {
      second.onerror?.();
    });
    act(() => {
      jest.advanceTimersByTime(1999);
    });
    expect(mockSseInstances).toHaveLength(2);
    act(() => {
      jest.advanceTimersByTime(1);
    });
    expect(mockSseInstances).toHaveLength(3);

    // Ready resets the backoff attempt counter.
    act(() => {
      mockSseInstances[2].emit('ready', {
        data: JSON.stringify({ roomId: 'room-1', lastSeq: 2 }),
      });
      mockSseInstances[2].onerror?.();
    });
    act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(mockSseInstances).toHaveLength(4);
  });

  it('does not connect without a token and closes on unmount', () => {
    const onEvent = jest.fn();
    const { rerender, unmount } = render(<Harness token="" onEvent={onEvent} />);
    expect(mockSseInstances).toHaveLength(0);
    expect(screen.getByTestId('status')).toHaveTextContent('idle');

    rerender(<Harness token="token-1" onEvent={onEvent} />);
    expect(mockSseInstances).toHaveLength(1);
    const stream = mockSseInstances[0];
    unmount();
    expect(stream.closed).toBe(true);
  });
});
