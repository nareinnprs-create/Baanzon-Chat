import { CHAT_FIRST_TOOLS } from 'librechat-data-provider';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import ComposerPlusMenu from '../ComposerPlusMenu';

jest.setTimeout(30000);

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

jest.mock('~/hooks/useKeyboardShortcuts', () => ({
  useShortcutDisplay: () => 'Ctrl+Shift+U',
}));

function renderMenu(overrides: Partial<ComponentProps<typeof ComposerPlusMenu>> = {}) {
  const props: ComponentProps<typeof ComposerPlusMenu> = {
    onAttach: jest.fn(),
    canAttach: true,
    onOpenTools: jest.fn(),
    onPromptLab: jest.fn(),
    canPromptLab: true,
    onImageGen: jest.fn(),
    ...overrides,
  };
  render(<ComposerPlusMenu {...props} />);
  return props;
}

const openMenu = () => {
  fireEvent.click(screen.getByTestId('composer-plus-button'));
};

describe('ComposerPlusMenu', () => {
  it('opens a unified menu with attach, tools, prompt lab and image gen', () => {
    renderMenu();

    const trigger = screen.getByTestId('composer-plus-button');
    expect(trigger).toHaveAttribute('aria-label', 'com_ui_add');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();

    openMenu();

    const menu = screen.getByRole('menu');
    expect(menu).toBeInTheDocument();
    expect(screen.getByTestId('composer-plus-attach')).toHaveTextContent(
      'com_sidepanel_attach_files',
    );
    expect(screen.getByTestId('composer-plus-attach')).toHaveTextContent('Ctrl+Shift+U');
    expect(screen.getByTestId('composer-plus-tools')).toHaveTextContent('com_ui_tools');
    expect(screen.getByTestId('composer-plus-prompt-lab')).toHaveTextContent('com_ui_prompt_lab');
    expect(screen.getByTestId('composer-plus-image-gen')).toHaveTextContent('com_ui_image_gen');
  });

  it('runs each menu action and closes the menu', () => {
    const props = renderMenu();

    openMenu();
    fireEvent.click(screen.getByTestId('composer-plus-attach'));
    expect(props.onAttach).toHaveBeenCalledTimes(1);

    openMenu();
    fireEvent.click(screen.getByTestId('composer-plus-tools'));
    expect(props.onOpenTools).toHaveBeenCalledTimes(1);

    openMenu();
    fireEvent.click(screen.getByTestId('composer-plus-prompt-lab'));
    expect(props.onPromptLab).toHaveBeenCalledTimes(1);

    openMenu();
    fireEvent.click(screen.getByTestId('composer-plus-image-gen'));
    expect(props.onImageGen).toHaveBeenCalledTimes(1);
  });

  it('disables attach when no upload path exists and prompt lab when there is no draft', () => {
    const props = renderMenu({ canAttach: false, canPromptLab: false });
    openMenu();

    const attach = screen.getByTestId('composer-plus-attach');
    const promptLab = screen.getByTestId('composer-plus-prompt-lab');
    expect(attach).toHaveAttribute('aria-disabled', 'true');
    expect(promptLab).toHaveAttribute('aria-disabled', 'true');

    fireEvent.click(attach);
    fireEvent.click(promptLab);
    expect(props.onAttach).not.toHaveBeenCalled();
    expect(props.onPromptLab).not.toHaveBeenCalled();
  });

  it('disables the trigger when the composer is disabled', () => {
    renderMenu({ disabled: true });
    expect(screen.getByTestId('composer-plus-button')).toBeDisabled();
  });

  it('shows role quick tools and inserts their slash command', () => {
    const onSelectQuickTool = jest.fn();
    const study = CHAT_FIRST_TOOLS.find((tool) => tool.id === 'study');
    renderMenu({ quickTools: study ? [study] : [], onSelectQuickTool });

    openMenu();
    const quick = screen.getByTestId('composer-plus-quick-study');
    expect(quick).toHaveTextContent('Study Mode');
    expect(quick).toHaveTextContent('/study');
    fireEvent.click(quick);
    expect(onSelectQuickTool).toHaveBeenCalledWith(study);
  });
});
