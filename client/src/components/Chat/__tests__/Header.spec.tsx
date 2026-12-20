/* eslint-disable i18next/no-literal-string */
import React from 'react';
import { RecoilRoot } from 'recoil';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

let mockTemporaryAccess = true;
let mockStartupConfig: Record<string, unknown> | undefined = {
  interface: { presets: true, modelSelect: true },
  sharedLinksEnabled: false,
};

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
  useHasAccess: () => mockTemporaryAccess,
}));

jest.mock('~/data-provider', () => ({
  __esModule: true,
  useGetStartupConfig: () => ({ data: mockStartupConfig }),
}));

jest.mock('~/store', () => {
  const { atom } = jest.requireActual('recoil');
  return {
    __esModule: true,
    default: {
      sidebarExpanded: atom({ key: 'header-spec-sidebar-expanded', default: false }),
    },
  };
});

jest.mock('../Menus/OpenSidebar', () => ({
  __esModule: true,
  default: () => <button data-testid="mock-open-sidebar">open</button>,
}));
jest.mock('../Menus/NewChat', () => ({
  __esModule: true,
  default: ({ className }: { className?: string }) => (
    <a data-testid="mock-new-chat" className={className} href="/c/new">
      new
    </a>
  ),
}));
jest.mock('../Menus/HeaderMenu', () => ({
  __esModule: true,
  default: (props: { readOnly?: boolean; showPresets?: boolean; startupConfig?: unknown }) => (
    <button
      data-testid="mock-header-menu"
      data-readonly={String(props.readOnly)}
      data-presets={String(props.showPresets)}
    >
      menu
    </button>
  ),
}));
jest.mock('../Menus/Endpoints/ModelSelector', () => ({
  __esModule: true,
  default: () => <button data-testid="mock-model-selector">model</button>,
}));
jest.mock('../BranchTree', () => ({
  __esModule: true,
  default: () => <button data-testid="mock-branch-tree">tree</button>,
}));
jest.mock('~/components/Aurora', () => ({
  AuroraPulse: () => <span data-testid="mock-aurora" />,
}));
jest.mock('../SubagentThreadLink', () => ({
  __esModule: true,
  default: () => <button data-testid="mock-subagent-link">back</button>,
}));
jest.mock('../TemporaryChat', () => ({
  TemporaryChatIndicator: () => <span data-testid="mock-temp-indicator" />,
}));
jest.mock('~/components/Voice/HeaderVoiceButton', () => ({
  __esModule: true,
  default: () => <button data-testid="mock-voice">voice</button>,
}));

import Header from '../Header';

function renderHeader(initialPath = '/c/abc', props: React.ComponentProps<typeof Header> = {}) {
  return render(
    <RecoilRoot>
      <MemoryRouter initialEntries={[initialPath]}>
        <Routes>
          <Route path="/c/:conversationId" element={<Header {...props} />} />
          <Route path="/c/new" element={<Header {...props} />} />
        </Routes>
      </MemoryRouter>
    </RecoilRoot>,
  );
}

describe('Chat Header', () => {
  beforeEach(() => {
    mockTemporaryAccess = true;
    mockStartupConfig = {
      interface: { presets: true, modelSelect: true },
      sharedLinksEnabled: false,
    };
  });

  it('keeps only the essential controls in the bar', () => {
    renderHeader();

    expect(screen.getByTestId('mock-open-sidebar')).toBeInTheDocument();
    expect(screen.getByTestId('mock-aurora')).toBeInTheDocument();
    expect(screen.getByTestId('mock-branch-tree')).toBeInTheDocument();
    expect(screen.getByTestId('mock-model-selector')).toBeInTheDocument();
    expect(screen.getByTestId('mock-voice')).toBeInTheDocument();
    expect(screen.getByTestId('mock-header-menu')).toBeInTheDocument();
    /** Secondary actions live in the overflow menu, not inline in the bar. */
    expect(screen.queryByTestId('recap-button')).not.toBeInTheDocument();
    expect(screen.queryByTestId('arena-button')).not.toBeInTheDocument();
    expect(screen.queryByTestId('export-menu-button')).not.toBeInTheDocument();
    expect(screen.queryByTestId('bookmark-menu')).not.toBeInTheDocument();
  });

  it('passes permission-gated preset visibility to the overflow menu', () => {
    renderHeader();
    expect(screen.getByTestId('mock-header-menu')).toHaveAttribute('data-presets', 'true');
    expect(screen.getByTestId('mock-header-menu')).toHaveAttribute('data-readonly', 'false');
  });

  it('hides presets when the interface disables them', () => {
    mockStartupConfig = { interface: { presets: false, modelSelect: true } };
    renderHeader();
    expect(screen.getByTestId('mock-header-menu')).toHaveAttribute('data-presets', 'false');
  });

  it('hides model selector and voice in read-only threads and marks menu read-only', () => {
    renderHeader('/c/abc', { readOnly: true });

    expect(screen.queryByTestId('mock-model-selector')).not.toBeInTheDocument();
    expect(screen.queryByTestId('mock-voice')).not.toBeInTheDocument();
    expect(screen.getByTestId('mock-header-menu')).toHaveAttribute('data-readonly', 'true');
    expect(screen.getByTestId('mock-header-menu')).toHaveAttribute('data-presets', 'false');
  });

  it('offers new chat on mobile only when there is a conversation to leave', () => {
    const { unmount } = renderHeader('/c/abc');
    expect(screen.getByTestId('mock-new-chat')).toHaveClass('md:hidden');
    unmount();

    renderHeader('/c/new');
    expect(screen.queryByTestId('mock-new-chat')).not.toBeInTheDocument();
  });

  it('shows the temporary-chat indicator only with permission', () => {
    mockTemporaryAccess = false;
    renderHeader();
    expect(screen.queryByTestId('mock-temp-indicator')).not.toBeInTheDocument();
  });

  it('shows the subagent back link when given a parent conversation', () => {
    renderHeader('/c/abc', { parentConversationId: 'parent-1' });
    expect(screen.getByTestId('mock-subagent-link')).toBeInTheDocument();
  });
});
