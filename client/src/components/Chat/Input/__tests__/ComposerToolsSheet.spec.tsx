import userEvent from '@testing-library/user-event';
import { fireEvent, render, screen } from '@testing-library/react';
import ComposerToolsSheet from '../ComposerToolsSheet';

jest.setTimeout(30000);

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

const tool = <span data-testid="tool" />;

describe('ComposerToolsSheet', () => {
  it('renders nothing while closed', () => {
    render(
      <ComposerToolsSheet open={false} onClose={jest.fn()}>
        {tool}
      </ComposerToolsSheet>,
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows its tools and closes from the close button', async () => {
    const onClose = jest.fn();
    render(
      <ComposerToolsSheet open onClose={onClose}>
        {tool}
      </ComposerToolsSheet>,
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByTestId('tool')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'com_ui_close' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('closes on Escape', async () => {
    const onClose = jest.fn();
    render(
      <ComposerToolsSheet open onClose={onClose}>
        {tool}
      </ComposerToolsSheet>,
    );
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalled();
  });

  it('moves focus into the sheet and back to the trigger on close', async () => {
    const trigger = document.createElement('button');
    trigger.textContent = 'trigger';
    document.body.appendChild(trigger);
    trigger.focus();

    const { rerender } = render(
      <ComposerToolsSheet open onClose={jest.fn()}>
        {tool}
      </ComposerToolsSheet>,
    );
    expect(screen.getByRole('button', { name: 'com_ui_close' })).toHaveFocus();

    rerender(
      <ComposerToolsSheet open={false} onClose={jest.fn()}>
        {tool}
      </ComposerToolsSheet>,
    );
    expect(trigger).toHaveFocus();
    trigger.remove();
  });

  it('renders a desktop popover without a modal backdrop', async () => {
    const onClose = jest.fn();
    render(
      <ComposerToolsSheet open onClose={onClose} variant="popover">
        {tool}
      </ComposerToolsSheet>,
    );

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('data-testid', 'composer-tools-popover');
    expect(dialog).not.toHaveAttribute('aria-modal', 'true');
    expect(screen.getByTestId('tool')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'com_ui_close' })).toHaveFocus();

    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalled();
  });

  it('closes the desktop popover on an outside pointer press', () => {
    const onClose = jest.fn();
    const triggerLabel = 'trigger';
    render(
      <div>
        <button type="button" data-composer-tools-trigger>
          {triggerLabel}
        </button>
        <ComposerToolsSheet open onClose={onClose} variant="popover">
          {tool}
        </ComposerToolsSheet>
      </div>,
    );

    fireEvent.mouseDown(screen.getByText(triggerLabel));
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.mouseDown(document.body);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
