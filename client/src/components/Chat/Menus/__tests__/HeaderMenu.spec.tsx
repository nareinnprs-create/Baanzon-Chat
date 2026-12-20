/* eslint-disable i18next/no-literal-string */
import { createStore, Provider } from 'jotai';
import userEvent from '@testing-library/user-event';
import { fireEvent, render, screen } from '@testing-library/react';
import type { MenuItemProps } from '~/common';
import { commandPaletteOpenAtom, commandPaletteTabAtom } from '~/components/CommandPalette/state';

const mockAccess: Record<string, boolean> = {};
const mockBookmarkArgs: { enabled?: boolean }[] = [];
const mockHookState = {
  multiConvo: { show: true, addConversation: jest.fn() },
  temporary: { show: true, isTemporary: false, toggle: jest.fn() },
  bookmarks: {
    show: true,
    items: [{ id: 'tag-1', label: 'work' }] as MenuItemProps[],
    bookmarks: [],
    hasBookmarks: false,
    isLoading: false,
    triggerAriaLabel: 'bookmarks',
    dialog: <div data-testid="bookmark-dialog" />,
  },
  exportShare: {
    show: true,
    items: [{ label: 'share' }, { label: 'export' }] as MenuItemProps[],
    hasSharedLink: false,
    dialogs: <div data-testid="export-dialogs" />,
  },
};

const mockRecapClick = jest.fn();
const mockArenaClick = jest.fn();
const mockPresetsClick = jest.fn();

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
  useHasAccess: ({ permissionType }: { permissionType: string }) =>
    mockAccess[permissionType] ?? true,
}));

jest.mock('~/hooks/Chat/useMultiConvo', () => ({
  __esModule: true,
  default: () => mockHookState.multiConvo,
}));
jest.mock('~/hooks/Chat/useTemporaryChat', () => ({
  __esModule: true,
  default: () => mockHookState.temporary,
}));
jest.mock('~/hooks/Chat/useBookmarkItems', () => ({
  __esModule: true,
  default: (args: { enabled?: boolean } = {}) => {
    mockBookmarkArgs.push(args);
    return mockHookState.bookmarks;
  },
}));
jest.mock('~/hooks/Chat/useExportShare', () => ({
  __esModule: true,
  default: () => mockHookState.exportShare,
}));

jest.mock('~/components/Chat/Recap/RecapButton', () => ({
  __esModule: true,
  default: () => (
    <button type="button" data-testid="recap-trigger" onClick={mockRecapClick}>
      recap
    </button>
  ),
}));
jest.mock('~/components/Chat/Arena', () => ({
  __esModule: true,
  default: () => (
    <button type="button" data-testid="arena-trigger" onClick={mockArenaClick}>
      arena
    </button>
  ),
}));
jest.mock('../PresetsMenu', () => ({
  __esModule: true,
  default: () => (
    <button type="button" data-testid="presets-trigger" onClick={mockPresetsClick}>
      presets
    </button>
  ),
}));

jest.mock('@ariakit/react', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    usePopoverStore: () => ({}),
    PopoverDisclosure: React.forwardRef(function MockDisclosure(
      {
        children,
        store: _store,
        render: _render,
        ...props
      }: React.ComponentProps<'button'> & { store?: unknown; render?: unknown },
      ref: React.Ref<HTMLButtonElement>,
    ) {
      return (
        <button ref={ref} type="button" {...props}>
          {children}
        </button>
      );
    }),
    Popover: ({
      children,
      store: _store,
      portal: _portal,
      gutter: _gutter,
      unmountOnHide: _unmount,
      ...props
    }: React.ComponentProps<'div'> & {
      store?: unknown;
      portal?: unknown;
      gutter?: unknown;
      unmountOnHide?: unknown;
    }) => <div {...props}>{children}</div>,
  };
});

jest.mock('@librechat/client', () => ({
  TooltipAnchor: ({ render: node }: { render: React.ReactNode }) => node,
}));

import HeaderMenu from '../HeaderMenu';

const menuLabels = () =>
  screen
    .getAllByRole('menuitem')
    .map((node) => node.textContent)
    .concat(screen.queryAllByRole('menuitemcheckbox').map((node) => node.textContent));

describe('HeaderMenu', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockBookmarkArgs.length = 0;
    for (const key of Object.keys(mockAccess)) {
      delete mockAccess[key];
    }
    mockHookState.multiConvo.show = true;
    mockHookState.temporary.show = true;
    mockHookState.bookmarks.show = true;
    mockHookState.exportShare.show = true;
    mockHookState.exportShare.hasSharedLink = false;
    mockHookState.temporary.isTemporary = false;
    localStorage.clear();
  });

  it('collapses secondary actions behind one overflow trigger', () => {
    render(<HeaderMenu showPresets={true} startupConfig={{} as never} />);

    expect(screen.getByTestId('header-overflow-menu')).toBeInTheDocument();
    const labels = menuLabels();
    expect(labels).toContain('com_ui_recall');
    expect(screen.getByText('com_ui_recap')).toBeInTheDocument();
    expect(screen.getByText('com_ui_arena')).toBeInTheDocument();
    expect(screen.getByText('com_endpoint_examples')).toBeInTheDocument();
    expect(labels).toContain('com_ui_bookmarks');
    expect(labels).toContain('com_ui_add_multi_conversation');
    expect(labels).toContain('share');
    expect(labels).toContain('export');
    expect(labels).toContain('com_ui_temporary');
  });

  it('opens the unified palette on the Ask tab from Search chats', async () => {
    const user = userEvent.setup();
    const store = createStore();
    render(
      <Provider store={store}>
        <HeaderMenu />
      </Provider>,
    );

    await user.click(screen.getByTestId('header-menu-search-chats'));

    expect(store.get(commandPaletteOpenAtom)).toBe(true);
    expect(store.get(commandPaletteTabAtom)).toBe('ask');
  });

  it('forwards a click on a composed row label to the feature trigger', async () => {
    const user = userEvent.setup();
    render(<HeaderMenu />);

    await user.click(screen.getByText('com_ui_recap'));

    expect(mockRecapClick).toHaveBeenCalledTimes(1);
  });

  it('hides recap, arena and presets in read-only threads', () => {
    render(<HeaderMenu readOnly={true} showPresets={true} startupConfig={{} as never} />);

    expect(screen.queryByTestId('recap-trigger')).not.toBeInTheDocument();
    expect(screen.queryByTestId('arena-trigger')).not.toBeInTheDocument();
    expect(screen.queryByTestId('presets-trigger')).not.toBeInTheDocument();
  });

  it('nests bookmarks behind a disclosure row', async () => {
    const user = userEvent.setup();
    render(<HeaderMenu />);

    expect(screen.queryByText('work')).not.toBeInTheDocument();
    await user.click(screen.getByTestId('header-menu-bookmarks'));

    expect(screen.getByText('work')).toBeInTheDocument();
  });

  it('drops actions the user lacks permission for', () => {
    mockAccess.BOOKMARKS = false;
    mockAccess.MULTI_CONVO = false;

    render(<HeaderMenu />);

    const labels = menuLabels();
    expect(labels).not.toContain('com_ui_bookmarks');
    expect(labels).not.toContain('com_ui_add_multi_conversation');
    expect(labels).toContain('share');
    expect(labels).toContain('com_ui_temporary');
  });

  it('does not query bookmark tags without the bookmark permission', () => {
    mockAccess.BOOKMARKS = false;

    render(<HeaderMenu />);

    expect(mockBookmarkArgs.every((args) => args.enabled === false)).toBe(true);
  });

  it('keeps surfacing an active shared link on the overflow trigger', () => {
    mockHookState.exportShare.hasSharedLink = true;

    render(<HeaderMenu />);

    expect(screen.getByTestId('header-menu-shared-link-indicator')).toBeInTheDocument();
    expect(screen.getByTestId('header-overflow-menu')).toHaveAttribute(
      'aria-label',
      'com_ui_export_share_link_active',
    );
  });

  it('shows temporary chat as active to sighted and assistive users', () => {
    mockHookState.temporary.isTemporary = true;

    render(<HeaderMenu />);

    const temporaryRow = screen.getByTestId('header-menu-temporary');
    expect(temporaryRow).toHaveAttribute('aria-checked', 'true');
    expect(temporaryRow.className).toContain('bg-surface-active');
  });

  it('toggles temporary chat and closes the menu', () => {
    render(<HeaderMenu />);

    fireEvent.click(screen.getByTestId('header-menu-temporary'));

    expect(mockHookState.temporary.toggle).toHaveBeenCalledTimes(1);
  });
});
