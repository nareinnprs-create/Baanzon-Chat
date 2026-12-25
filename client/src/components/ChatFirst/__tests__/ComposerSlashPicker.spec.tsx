import { createRef } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import ComposerSlashPicker, {
  getComposerSlashQuery,
  type ComposerSlashPickerHandle,
} from '../ComposerSlashPicker';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

describe('ComposerSlashPicker', () => {
  it('derives the query only while typing a bare slash command token', () => {
    expect(getComposerSlashQuery('/')).toBe('');
    expect(getComposerSlashQuery('  /st')).toBe('st');
    expect(getComposerSlashQuery('/study ')).toBeNull();
    expect(getComposerSlashQuery('/study notes')).toBeNull();
    expect(getComposerSlashQuery('/study\nmore')).toBeNull();
    expect(getComposerSlashQuery('hello /study')).toBeNull();
    expect(getComposerSlashQuery('')).toBeNull();
  });

  it('lists matching commands by command or description with combobox/listbox roles', () => {
    render(<ComposerSlashPicker value="/stu" onSelect={jest.fn()} />);
    const picker = screen.getByTestId('composer-slash-picker');
    expect(picker).toHaveAttribute('role', 'listbox');
    expect(screen.getByTestId('composer-slash-option-study')).toBeInTheDocument();
    expect(screen.getByTestId('composer-slash-option-study')).toHaveAttribute('role', 'option');
    expect(screen.queryByTestId('composer-slash-option-billing')).not.toBeInTheDocument();
  });

  it('matches descriptions as well as commands', () => {
    render(<ComposerSlashPicker value="/invoice" onSelect={jest.fn()} />);
    expect(screen.getByTestId('composer-slash-option-invoice')).toBeInTheDocument();
    expect(screen.queryByTestId('composer-slash-option-study')).not.toBeInTheDocument();
  });

  it('renders nothing once the command token is followed by a space', () => {
    const { container } = render(<ComposerSlashPicker value="/study notes" onSelect={jest.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('selects the clicked command', () => {
    const onSelect = jest.fn();
    render(<ComposerSlashPicker value="/role" onSelect={onSelect} />);
    fireEvent.click(screen.getByTestId('composer-slash-option-role'));
    expect(onSelect).toHaveBeenCalledWith('role');
  });

  it('navigates with arrow keys and selects with Enter', () => {
    const onSelect = jest.fn();
    const ref = createRef<ComposerSlashPickerHandle>();
    render(<ComposerSlashPicker ref={ref} value="/project" onSelect={onSelect} />);
    const picker = screen.getByTestId('composer-slash-picker');
    const options = screen.getAllByRole('option');
    expect(options[0]).toHaveAttribute('aria-selected', 'true');

    fireEvent.keyDown(picker, { key: 'ArrowDown' });
    expect(screen.getAllByRole('option')[1]).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(picker, { key: 'ArrowUp' });
    expect(screen.getAllByRole('option')[0]).toHaveAttribute('aria-selected', 'true');

    fireEvent.keyDown(picker, { key: 'Enter' });
    expect(onSelect).toHaveBeenCalledWith('project');

    onSelect.mockClear();
    expect(ref.current?.handleKeyDown({ key: 'Enter', preventDefault: jest.fn() })).toBe(true);
    expect(onSelect).toHaveBeenCalledWith('project');
  });

  it('closes on Escape', () => {
    const onClose = jest.fn();
    render(<ComposerSlashPicker value="/st" onSelect={jest.fn()} onClose={onClose} />);
    fireEvent.keyDown(screen.getByTestId('composer-slash-picker'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('ignores navigation keys when no command matches', () => {
    const onSelect = jest.fn();
    const ref = createRef<ComposerSlashPickerHandle>();
    render(<ComposerSlashPicker ref={ref} value="/zzzzzz" onSelect={onSelect} />);
    expect(ref.current?.handleKeyDown({ key: 'ArrowDown', preventDefault: jest.fn() })).toBe(false);
    expect(ref.current?.handleKeyDown({ key: 'Enter', preventDefault: jest.fn() })).toBe(false);
    expect(onSelect).not.toHaveBeenCalled();
  });
});
