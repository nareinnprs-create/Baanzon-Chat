import userEvent from '@testing-library/user-event';
import { render, screen } from '@testing-library/react';
import CapabilityCards from '../CapabilityCards';

const mockNavigate = jest.fn();

jest.mock('react-router-dom', () => ({
  useNavigate: () => mockNavigate,
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

describe('CapabilityCards', () => {
  beforeEach(() => mockNavigate.mockClear());

  it('shows the four core mode cards without a show-more toggle', () => {
    render(<CapabilityCards />);
    expect(screen.getByRole('heading', { name: 'com_ui_explore' })).toBeInTheDocument();
    expect(screen.getByTestId('capability-card-chat')).toBeInTheDocument();
    expect(screen.getByTestId('capability-card-voice')).toBeInTheDocument();
    expect(screen.getByTestId('capability-card-research')).toBeInTheDocument();
    expect(screen.getByTestId('capability-card-workspace')).toBeInTheDocument();
    expect(screen.queryByTestId('capability-cards-more')).not.toBeInTheDocument();
  });

  it('navigates to the surface each card names', async () => {
    render(<CapabilityCards />);
    await userEvent.click(screen.getByTestId('capability-card-voice'));
    expect(mockNavigate).toHaveBeenCalledWith('/voice');
    await userEvent.click(screen.getByTestId('capability-card-research'));
    expect(mockNavigate).toHaveBeenCalledWith('/deep-research');
    await userEvent.click(screen.getByTestId('capability-card-workspace'));
    expect(mockNavigate).toHaveBeenCalledWith('/projects');
  });

  it('focuses the composer for the chat card instead of sending', async () => {
    const onAsk = jest.fn();
    render(<CapabilityCards onAsk={onAsk} />);
    await userEvent.click(screen.getByTestId('capability-card-chat'));
    expect(onAsk).toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('falls back to focusing the composer textarea when no handler is passed', async () => {
    render(<CapabilityCards />);
    const textarea = document.createElement('textarea');
    textarea.setAttribute('data-testid', 'text-input');
    document.body.appendChild(textarea);
    await userEvent.click(screen.getByTestId('capability-card-chat'));
    expect(textarea).toHaveFocus();
    textarea.remove();
  });
});
