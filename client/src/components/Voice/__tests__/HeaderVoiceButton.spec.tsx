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
});
