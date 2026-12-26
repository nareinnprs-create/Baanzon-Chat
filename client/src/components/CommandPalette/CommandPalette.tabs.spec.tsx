import { createStore, Provider } from 'jotai';
import userEvent from '@testing-library/user-event';
import { render, screen, waitFor } from '@testing-library/react';
import type { TSearchAllResponse } from 'librechat-data-provider';
import type { CommandPaletteItem, CommandPaletteTab } from './types';
import { useCrossEntitySearch } from '~/data-provider/CrossSearch/queries';
import { commandPaletteOpenAtom, commandPaletteTabAtom } from './state';
import CommandPalette from './CommandPalette';

jest.mock('~/data-provider/CrossSearch/queries', () => ({
  ...jest.requireActual('~/data-provider/CrossSearch/queries'),
  useCrossEntitySearch: jest.fn(),
}));

const mockRecall = {
  hits: [] as Array<{ conversationId: string; title: string; snippet: string }>,
  isFetching: false,
  error: null as Error | null,
  refetch: jest.fn(),
  answer: null as {
    answer: string;
    hits: Array<{ conversationId: string; title: string; snippet: string }>;
  } | null,
  isAnswering: false,
  answerError: null as Error | null,
  ask: jest.fn(),
  resetAnswer: jest.fn(),
};

jest.mock('./useRecallSearch', () => ({
  useRecallSearch: () => mockRecall,
}));

const mockedUseCrossEntitySearch = jest.mocked(useCrossEntitySearch);

function mockSearchResult(data?: TSearchAllResponse, isFetching = false) {
  mockedUseCrossEntitySearch.mockReturnValue({
    data,
    isFetching,
  } as unknown as ReturnType<typeof useCrossEntitySearch>);
}

const items: CommandPaletteItem[] = [
  {
    id: 'new-chat',
    group: 'actions',
    labelKey: 'com_ui_command_palette_action_new_chat',
    keywords: ['new', 'chat'],
    run: jest.fn(),
  },
  {
    id: 'nav-agents',
    group: 'navigation',
    labelKey: 'com_ui_command_palette_nav_agents',
    keywords: ['agents'],
    run: jest.fn(),
  },
];

function renderPalette(
  props: Partial<React.ComponentProps<typeof CommandPalette>> = {},
  initialTab: CommandPaletteTab = 'all',
) {
  const store = createStore();
  store.set(commandPaletteOpenAtom, true);
  store.set(commandPaletteTabAtom, initialTab);
  return render(
    <Provider store={store}>
      <CommandPalette items={items} onNavigate={jest.fn()} {...props} />
    </Provider>,
  );
}

describe('CommandPalette unified surface', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    mockSearchResult(undefined);
    mockRecall.hits = [];
    mockRecall.error = null;
    mockRecall.answer = null;
    mockRecall.answerError = null;
    mockRecall.isFetching = false;
    mockRecall.isAnswering = false;
  });

  it('exposes tabs for chats, projects, agents, skills, actions and ask', () => {
    renderPalette();

    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((tab) => tab.textContent)).toEqual([
      'All',
      'Chats',
      'Projects',
      'Memories',
      'Files',
      'Artifacts',
      'Agents',
      'Skills & Prompts',
      'Actions',
      'Ask',
    ]);
    expect(screen.getByRole('tab', { name: 'All' })).toHaveAttribute('aria-selected', 'true');
  });

  it('shows keyboard hints in the footer', () => {
    renderPalette();

    expect(screen.getByText('Navigate')).toBeInTheDocument();
    expect(screen.getByText('Select')).toBeInTheDocument();
    expect(screen.getByText('Close')).toBeInTheDocument();
  });

  it('navigates tabs with arrow keys', async () => {
    const user = userEvent.setup();
    renderPalette();

    await user.click(screen.getByRole('tab', { name: 'All' }));
    await user.keyboard('{ArrowRight}');

    expect(screen.getByRole('tab', { name: 'Chats' })).toHaveAttribute('aria-selected', 'true');
  });

  it('lists agents and filters them by name in the Agents tab', async () => {
    const user = userEvent.setup();
    const onNavigate = jest.fn();
    renderPalette(
      {
        onNavigate,
        agents: [
          {
            id: 'a1',
            name: 'Support Agent',
            description: 'Billing help',
            href: '/agents',
            kind: 'agent',
          },
          {
            id: 'a2',
            name: 'Research Agent',
            description: 'Deep dives',
            href: '/agents',
            kind: 'agent',
          },
        ],
      },
      'agents',
    );

    expect(screen.getByRole('option', { name: /Support Agent/ })).toBeInTheDocument();
    await user.type(screen.getByRole('combobox'), 'research');
    expect(screen.queryByRole('option', { name: /Support Agent/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('option', { name: /Research Agent/ }));
    expect(onNavigate).toHaveBeenCalledWith('/agents');
  });

  it('lists skills and prompts in one tab and opens the selected entity', async () => {
    const user = userEvent.setup();
    const onNavigate = jest.fn();
    renderPalette(
      {
        onNavigate,
        skills: [
          {
            id: 's1',
            name: 'Invoice Skill',
            description: 'Parses invoices',
            href: '/skills/s1',
            kind: 'skill',
          },
        ],
        prompts: [
          {
            id: 'p1',
            name: 'Weekly Update',
            description: 'Status template',
            href: '/prompts/p1',
            kind: 'prompt',
          },
        ],
      },
      'skills',
    );

    expect(screen.getByRole('option', { name: /Invoice Skill/ })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /Weekly Update/ })).toBeInTheDocument();
    await user.click(screen.getByRole('option', { name: /Weekly Update/ }));
    expect(onNavigate).toHaveBeenCalledWith('/prompts/p1');
  });

  it('shows dedicated Memories, Files and Artifacts tabs filtered to their type and navigates hits', async () => {
    const user = userEvent.setup();
    const onNavigate = jest.fn();
    mockSearchResult({
      results: [
        {
          type: 'memory',
          id: 'mem-1',
          title: 'diet: vegetarian',
          updatedAt: '2026-10-27T10:00:00Z',
          href: '/library?tab=memories',
        },
        {
          type: 'file',
          id: 'file-1',
          title: 'Q3 budget.xlsx',
          updatedAt: '2026-10-26T10:00:00Z',
          href: '/c/conv-1',
        },
        {
          type: 'artifact',
          id: 'art-1',
          title: 'Launch brief',
          updatedAt: '2026-10-25T10:00:00Z',
          href: '/canvas?artifactId=art-1',
        },
      ],
    });
    const memoriesView = renderPalette({ onNavigate }, 'memories');

    expect(screen.getByRole('tab', { name: 'Memories' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('Type at least two characters to search.')).toBeInTheDocument();

    await user.type(screen.getByRole('combobox'), 'bud');
    expect(screen.getByRole('option', { name: 'diet: vegetarian' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Q3 budget.xlsx' })).not.toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Launch brief' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('option', { name: 'diet: vegetarian' }));
    expect(onNavigate).toHaveBeenCalledWith('/library?tab=memories');
    memoriesView.unmount();

    const filesView = renderPalette({ onNavigate }, 'files');
    await user.type(screen.getByRole('combobox'), 'bud');
    expect(screen.getByRole('option', { name: 'Q3 budget.xlsx' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'diet: vegetarian' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('option', { name: 'Q3 budget.xlsx' }));
    expect(onNavigate).toHaveBeenCalledWith('/c/conv-1');
    filesView.unmount();

    renderPalette({ onNavigate }, 'artifacts');
    await user.type(screen.getByRole('combobox'), 'bud');
    await user.click(screen.getByRole('option', { name: 'Launch brief' }));
    expect(onNavigate).toHaveBeenCalledWith('/canvas?artifactId=art-1');
  });

  it('shows Recall hits and asks the AI from the Ask tab', async () => {
    const user = userEvent.setup();
    const onNavigate = jest.fn();
    mockRecall.hits = [
      { conversationId: 'c1', title: 'Budget review', snippet: 'We cut travel spend' },
    ];
    renderPalette({ onNavigate }, 'ask');

    await user.type(screen.getByRole('combobox'), 'budget');

    expect(screen.getByRole('option', { name: /Budget review/ })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /Ask AI/ })).toBeInTheDocument();

    await user.click(screen.getByRole('option', { name: /Ask AI/ }));
    expect(mockRecall.ask).toHaveBeenCalledWith('budget');

    await user.click(screen.getByRole('option', { name: /Budget review/ }));
    expect(onNavigate).toHaveBeenCalledWith('/c/c1');
  });

  it('renders a synthesized answer with clickable sources', async () => {
    const user = userEvent.setup();
    const onNavigate = jest.fn();
    mockRecall.answer = {
      answer: 'Travel spend was reduced.',
      hits: [{ conversationId: 'c1', title: 'Budget review', snippet: 'We cut travel spend' }],
    };
    renderPalette({ onNavigate }, 'ask');

    await user.type(screen.getByRole('combobox'), 'budget');

    expect(screen.getByTestId('palette-recall-answer')).toHaveTextContent(
      'Travel spend was reduced.',
    );
    await user.click(screen.getByRole('button', { name: 'Budget review' }));
    expect(onNavigate).toHaveBeenCalledWith('/c/c1');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('shows Recall errors with a retry action', async () => {
    const user = userEvent.setup();
    mockRecall.error = new Error('offline');
    renderPalette({}, 'ask');

    await user.type(screen.getByRole('combobox'), 'budget');

    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't search chats");
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(mockRecall.refetch).toHaveBeenCalledTimes(1);
  });

  it('remembers recently run commands and surfaces them as chips', async () => {
    const user = userEvent.setup();
    const first = renderPalette();
    await user.click(screen.getByRole('option', { name: 'New chat' }));
    first.unmount();

    renderPalette();
    const chip = screen.getByRole('button', { name: 'New chat' });
    expect(chip).toBeInTheDocument();
    await user.click(chip);
    expect(items[0].run).toHaveBeenCalledTimes(2);
  });
});
