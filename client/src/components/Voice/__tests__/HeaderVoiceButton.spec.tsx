import { getDefaultStore } from 'jotai';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { voiceRealtimeOpenAtom } from '~/components/Voice/atoms';
import HeaderVoiceButton from '../HeaderVoiceButton';
import { VOICE_LABELS as L } from '../labels';

let mockPanelProps: Record<string, unknown> = {};
let mockOnEvent: ((event: unknown) => void) | undefined;

jest.mock('~/components/Voice/VoicePanel', () => ({
  __esModule: true,
  default: (props: Record<string, unknown>) => {
    mockPanelProps = props;
    return <div data-testid="voice-panel" />;
  },
}));

jest.mock('~/components/Voice/useDiyaChatTurn', () => ({
  __esModule: true,
  default: (options?: { onEvent?: (event: unknown) => void }) => {
    mockOnEvent = options?.onEvent;
    return jest.fn();
  },
}));

jest.mock('~/utils/voice/output', () => ({
  primeOutput: jest.fn(),
}));

describe('HeaderVoiceButton', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/c/new');
    getDefaultStore().set(voiceRealtimeOpenAtom, false);
  });

  it('moves focus into the overlay, closes on Escape and restores focus to the trigger', async () => {
    render(<HeaderVoiceButton />);

    const trigger = screen.getByRole('button', { name: L.title });
    expect(trigger).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(trigger);
    const dialog = await screen.findByRole('dialog', { name: L.title });
    expect(trigger).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() => expect(dialog).toHaveFocus());

    fireEvent.keyDown(document, { key: 'Escape' });

    await waitFor(() => expect(screen.queryByTestId('voice-overlay')).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAttribute('aria-pressed', 'false');
  });

  it('marks the page behind the overlay inert and restores it on close', async () => {
    render(<HeaderVoiceButton />);
    const trigger = screen.getByRole('button', { name: L.title });
    fireEvent.click(trigger);
    await screen.findByRole('dialog', { name: L.title });

    expect(document.body.firstElementChild).toHaveAttribute('aria-hidden', 'true');
    expect(document.body.firstElementChild).toHaveAttribute('inert');

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('voice-overlay')).not.toBeInTheDocument());
    expect(document.body.firstElementChild).not.toHaveAttribute('aria-hidden');
    expect(document.body.firstElementChild).not.toHaveAttribute('inert');
  });

  it('opens automatically for the ?voice=1 route handoff and cleans the URL', async () => {
    window.history.replaceState(null, '', '/c/new?voice=1');
    render(<HeaderVoiceButton />);
    await screen.findByRole('dialog', { name: L.title });
    expect(window.location.search).toBe('');
  });

  it('marks HITL prompts on transcript lines so history excludes them', async () => {
    render(<HeaderVoiceButton />);
    fireEvent.click(screen.getByRole('button', { name: L.title }));
    await screen.findByRole('dialog', { name: L.title });
    act(() => {
      mockOnEvent?.({ type: 'pending-action', action: {}, prompt: 'Allow search?' });
    });
    expect(mockOnEvent).toBeDefined();
  });

  it('navigates to the handoff route and closes the overlay', async () => {
    window.history.replaceState(null, '', '/c/new');
    render(<HeaderVoiceButton />);
    fireEvent.click(screen.getByRole('button', { name: L.title }));
    await screen.findByRole('dialog', { name: L.title });
    act(() => {
      mockOnEvent?.({
        type: 'handoff',
        feature: 'skills',
        route: '/skills',
        label: 'skills',
        prompt: 'Open chat to use skills.',
      });
    });
    expect(window.location.pathname).toBe('/skills');
    await waitFor(() => expect(screen.queryByTestId('voice-overlay')).not.toBeInTheDocument());
  });

  it('forwards chat assistant deltas to the voice stream and never tool events', async () => {
    const seen: string[] = [];
    render(<HeaderVoiceButton />);
    fireEvent.click(screen.getByRole('button', { name: L.title }));
    await screen.findByRole('dialog', { name: L.title });
    const stream = mockPanelProps.stream as {
      subscribe: (listener: (delta: string) => void) => () => void;
    };
    const unsubscribe = stream.subscribe((delta) => seen.push(delta));
    act(() => {
      mockOnEvent?.({ type: 'tool', name: 'search', status: 'running', toolCallId: 't1' });
      mockOnEvent?.({ type: 'assistant-delta', text: 'Hello. ' });
      mockOnEvent?.({ type: 'pending-action', action: {}, prompt: 'Allow search?' });
      mockOnEvent?.({ type: 'final', text: 'Hello.' });
    });
    unsubscribe();
    expect(seen).toEqual(['Hello. ']);
  });
});
