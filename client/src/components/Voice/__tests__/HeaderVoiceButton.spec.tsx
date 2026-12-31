import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import HeaderVoiceButton from '../HeaderVoiceButton';
import { VOICE_LABELS as L } from '../labels';

jest.mock('~/components/Voice/VoicePanel', () => ({
  __esModule: true,
  default: () => <div data-testid="voice-panel" />,
}));

jest.mock('~/components/Voice/useDiyaChatTurn', () => ({
  __esModule: true,
  default: () => jest.fn(),
}));

jest.mock('~/utils/voice/output', () => ({
  primeOutput: jest.fn(),
}));

describe('HeaderVoiceButton', () => {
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
});
