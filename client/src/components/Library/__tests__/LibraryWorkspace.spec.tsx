/* eslint-disable react-hooks/rules-of-hooks */
import { MemoryRouter, useLocation } from 'react-router-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import LibraryWorkspace from '../LibraryWorkspace';

jest.mock('../LibraryPrompts', () => ({
  __esModule: true,
  default: ({ onCountChange }: { onCountChange?: (count: number | null) => void }) => {
    const React = jest.requireActual<typeof import('react')>('react');
    React.useEffect(() => {
      onCountChange?.(3);
    }, [onCountChange]);
    return React.createElement('div', { 'data-testid': 'panel-prompts' }, 'Prompts panel');
  },
}));

jest.mock('../LibraryBookmarks', () => ({
  __esModule: true,
  default: ({ onCountChange }: { onCountChange?: (count: number | null) => void }) => {
    const React = jest.requireActual<typeof import('react')>('react');
    React.useEffect(() => {
      onCountChange?.(2);
    }, [onCountChange]);
    return React.createElement('div', { 'data-testid': 'panel-bookmarks' }, 'Bookmarks panel');
  },
}));

jest.mock('../LibraryKnowledge', () => ({
  __esModule: true,
  default: ({ onCountChange }: { onCountChange?: (count: number | null) => void }) => {
    const React = jest.requireActual<typeof import('react')>('react');
    React.useEffect(() => {
      onCountChange?.(1);
    }, [onCountChange]);
    return React.createElement('div', { 'data-testid': 'panel-knowledge' }, 'Knowledge panel');
  },
}));

jest.mock('../LibraryMemories', () => ({
  __esModule: true,
  default: ({ onCountChange }: { onCountChange?: (count: number | null) => void }) => {
    const React = jest.requireActual<typeof import('react')>('react');
    React.useEffect(() => {
      onCountChange?.(4);
    }, [onCountChange]);
    return React.createElement('div', { 'data-testid': 'panel-memories' }, 'Memories panel');
  },
}));

jest.mock('../LibrarySchedules', () => ({
  __esModule: true,
  default: ({ onCountChange }: { onCountChange?: (count: number | null) => void }) => {
    const React = jest.requireActual<typeof import('react')>('react');
    React.useEffect(() => {
      onCountChange?.(0);
    }, [onCountChange]);
    return React.createElement('div', { 'data-testid': 'panel-schedules' }, 'Schedules panel');
  },
}));

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location">{`${location.pathname}${location.search}`}</div>;
}

function renderWorkspace(route = '/library') {
  return render(
    <MemoryRouter initialEntries={[route]}>
      <LibraryWorkspace />
      <LocationProbe />
    </MemoryRouter>,
  );
}

describe('LibraryWorkspace', () => {
  it('renders the unified shell with all five tabs and defaults to Prompts', async () => {
    renderWorkspace();

    expect(screen.getByRole('heading', { name: 'Library' })).toBeInTheDocument();
    const tabs = screen.getAllByRole('tab');
    expect(tabs).toHaveLength(5);
    expect(tabs[0]).toHaveTextContent('Prompts');
    expect(tabs[1]).toHaveTextContent('Bookmarks');
    expect(tabs[2]).toHaveTextContent('Knowledge');
    expect(tabs[3]).toHaveTextContent('Memories');
    expect(tabs[4]).toHaveTextContent('Scheduled chats');
    expect(screen.getByTestId('panel-prompts')).toBeInTheDocument();
    expect(screen.getByRole('tabpanel')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole('tab', { name: 'Prompts (3)' })).toBeInTheDocument(),
    );
  });

  it('switches tabs on click and keeps the tab in the URL', async () => {
    renderWorkspace();

    fireEvent.click(screen.getByRole('tab', { name: /Bookmarks/ }));

    expect(await screen.findByTestId('panel-bookmarks')).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('/library?tab=bookmarks');
    expect(screen.getByRole('tab', { name: /Bookmarks/ })).toHaveAttribute('aria-selected', 'true');
    await waitFor(() =>
      expect(screen.getByRole('tab', { name: 'Bookmarks (2)' })).toBeInTheDocument(),
    );
  });

  it('supports arrow, Home and End keys across the tablist', async () => {
    renderWorkspace();
    const promptsTab = screen.getByRole('tab', { name: /Prompts/ });
    promptsTab.focus();

    fireEvent.keyDown(promptsTab, { key: 'ArrowRight' });
    expect(await screen.findByTestId('panel-bookmarks')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Bookmarks/ })).toHaveFocus();

    fireEvent.keyDown(screen.getByRole('tab', { name: /Bookmarks/ }), { key: 'End' });
    expect(await screen.findByTestId('panel-schedules')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Scheduled chats/ })).toHaveFocus();

    fireEvent.keyDown(screen.getByRole('tab', { name: /Scheduled chats/ }), { key: 'Home' });
    expect(await screen.findByTestId('panel-prompts')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Prompts/ })).toHaveFocus();

    fireEvent.keyDown(screen.getByRole('tab', { name: /Prompts/ }), { key: 'ArrowLeft' });
    expect(await screen.findByTestId('panel-schedules')).toBeInTheDocument();
  });

  it('opens the tab named by the query string and falls back to Prompts for unknown values', async () => {
    const first = renderWorkspace('/library?tab=knowledge');
    expect(await screen.findByTestId('panel-knowledge')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Knowledge/ })).toHaveAttribute('aria-selected', 'true');
    first.unmount();

    renderWorkspace('/library?tab=unknown');
    expect(screen.getByTestId('panel-prompts')).toBeInTheDocument();
  });
});
