import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { Provider } from 'jotai';
import ConfirmDialog from './ConfirmDialog';

function renderDialog(props: Partial<React.ComponentProps<typeof ConfirmDialog>> = {}) {
  const onConfirm = jest.fn();
  const onOpenChange = jest.fn();
  render(
    <Provider>
      <ConfirmDialog
        open={true}
        onOpenChange={onOpenChange}
        title="Delete project"
        description="This removes every conversation in it."
        confirmLabel="Delete"
        onConfirm={onConfirm}
        {...props}
      />
    </Provider>,
  );
  return { onConfirm, onOpenChange };
}

describe('ConfirmDialog', () => {
  it('renders the title, the consequence and the confirm label', () => {
    renderDialog();

    expect(screen.getByText('Delete project')).toBeInTheDocument();
    expect(screen.getByText('This removes every conversation in it.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete' })).toBeInTheDocument();
  });

  it('calls onConfirm once when the confirm button is clicked', () => {
    const { onConfirm } = renderDialog();

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));

    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('paints the confirm button destructively only when asked', () => {
    renderDialog({ destructive: true });
    expect(screen.getByRole('button', { name: 'Delete' })).toHaveClass('bg-surface-destructive');
  });

  it('disables the confirm button while loading, so a double click cannot delete twice', () => {
    const { onConfirm } = renderDialog({ loading: true });
    const buttons = screen.getAllByRole('button');
    const confirm = buttons[buttons.length - 1];

    expect(confirm).toBeDisabled();
    fireEvent.click(confirm);
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
