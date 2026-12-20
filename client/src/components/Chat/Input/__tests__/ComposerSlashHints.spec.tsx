import { render, screen } from '@testing-library/react';
import ComposerSlashHints from '../ComposerSlashHints';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

jest.mock('~/utils/shortcuts', () => ({
  isMacPlatform: false,
}));

describe('ComposerSlashHints', () => {
  it('renders nothing while hidden', () => {
    render(<ComposerSlashHints visible={false} enterToSend />);
    expect(screen.queryByTestId('composer-slash-hints')).not.toBeInTheDocument();
  });

  it('shows Enter-to-send, newline, slash prompts and mention hints', () => {
    render(<ComposerSlashHints visible enterToSend />);
    const hints = screen.getByTestId('composer-slash-hints');
    expect(hints).toHaveAttribute('role', 'note');
    expect(hints).toHaveTextContent('Enter');
    expect(hints).toHaveTextContent('com_nav_send_message');
    expect(hints).toHaveTextContent('Shift+Enter');
    expect(hints).toHaveTextContent('New line');
    expect(hints).toHaveTextContent('/');
    expect(hints).toHaveTextContent('com_shortcut_open_prompts');
    expect(hints).toHaveTextContent('@');
    expect(hints).toHaveTextContent('Mention');
  });

  it('advertises Ctrl+Enter when Enter inserts a newline', () => {
    render(<ComposerSlashHints visible enterToSend={false} />);
    expect(screen.getByTestId('composer-slash-hints')).toHaveTextContent('Ctrl+Enter');
  });
});
