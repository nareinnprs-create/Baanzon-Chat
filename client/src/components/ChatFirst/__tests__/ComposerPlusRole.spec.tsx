import { fireEvent, render, screen } from '@testing-library/react';
import ComposerPlusMenu from '~/components/Chat/Input/ComposerPlusMenu';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));
jest.mock('~/hooks/useKeyboardShortcuts', () => ({
  useShortcutDisplay: () => 'Ctrl+Shift+U',
}));

describe('ComposerPlusMenu role switching', () => {
  it('lists role modes and switches the active role from chat', () => {
    const onSelectRole = jest.fn();
    render(
      <ComposerPlusMenu
        onAttach={jest.fn()}
        canAttach
        onOpenTools={jest.fn()}
        onPromptLab={jest.fn()}
        canPromptLab
        onImageGen={jest.fn()}
        activeRole="student"
        onSelectRole={onSelectRole}
      />,
    );
    fireEvent.click(screen.getByTestId('composer-plus-button'));
    expect(screen.getByTestId('composer-plus-role-student')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('composer-plus-role-research'));
    expect(onSelectRole).toHaveBeenCalledWith('research');

    fireEvent.click(screen.getByTestId('composer-plus-button'));
    fireEvent.click(screen.getByTestId('composer-plus-role-student'));
    expect(onSelectRole).toHaveBeenCalledWith(null);
  });
});
