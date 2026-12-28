import React from 'react';
import { Provider, createStore } from 'jotai';
import { act, renderHook } from '@testing-library/react';
import '@testing-library/jest-dom';
import { settingsDialogOpenAtom } from '~/components/Nav/Settings/state';
import useCommandPaletteActions from '../useCommandPaletteActions';

const mockNavigate = jest.fn();
const mockStartNewChat = jest.fn();

jest.mock('react-router-dom', () => ({
  ...jest.requireActual('react-router-dom'),
  useNavigate: () => mockNavigate,
}));

jest.mock('~/hooks/Chat/useNewChat', () => ({
  __esModule: true,
  default: () => ({ startNewChat: mockStartNewChat }),
}));

const ROUTES: Array<[string, string]> = [
  ['nav-library', '/library'],
  ['nav-files', '/files'],
  ['nav-artifacts', '/artifacts'],
  ['nav-chat-first-audit', '/chat-first/audit'],
  ['nav-admin-enterprise', '/admin/enterprise'],
  ['nav-admin-console', '/admin/console'],
  ['nav-admin-flags', '/admin/flags'],
  ['nav-offline', '/offline'],
  ['nav-pricing', '/pricing'],
  ['nav-help', '/help'],
  ['nav-docs', '/docs'],
  ['nav-status', '/status'],
  ['nav-changelog', '/changelog'],
  ['nav-notifications', '/notifications'],
  ['nav-developer', '/developer'],
  ['nav-onboarding', '/onboarding'],
  ['nav-trust-center', '/trust-center'],
  ['nav-sla', '/sla'],
  ['nav-support', '/support'],
];

describe('useCommandPaletteActions', () => {
  beforeEach(() => {
    mockNavigate.mockReset();
    mockStartNewChat.mockReset();
  });

  it.each(ROUTES)('navigates to %s -> %s', (id, path) => {
    const { result } = renderHook(() => useCommandPaletteActions());
    const item = result.current.find((entry) => entry.id === id);
    expect(item).toBeDefined();
    act(() => item?.run());
    expect(mockNavigate).toHaveBeenCalledWith(path);
  });

  it('opens settings through shared state instead of clicking the user menu', () => {
    const store = createStore();
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <Provider store={store}>{children}</Provider>
    );
    const { result } = renderHook(() => useCommandPaletteActions(), { wrapper });
    const item = result.current.find((entry) => entry.id === 'open-settings');
    expect(item).toBeDefined();
    act(() => item?.run());
    expect(store.get(settingsDialogOpenAtom)).toBe(true);
    expect(mockNavigate).not.toHaveBeenCalled();
  });
});
