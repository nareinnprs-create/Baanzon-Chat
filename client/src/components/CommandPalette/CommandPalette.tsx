import { Fragment, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useAtom } from 'jotai';
import {
  OGDialog,
  OGDialogContent,
  OGDialogDescription,
  OGDialogTitle,
  Spinner,
} from '@librechat/client';
import {
  Bot,
  BookOpen,
  Brain,
  Clock,
  FileText,
  Folder,
  LayoutTemplate,
  MessageSquare,
  Search,
  Sparkles,
} from 'lucide-react';
import type { TRecallHit, TSearchAllRecord, TSearchAllRecordType } from 'librechat-data-provider';
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import type {
  CommandPaletteEntry,
  CommandPaletteGroupId,
  CommandPaletteItem,
  CommandPaletteTab,
} from './types';
import type { TranslationKeys } from '~/hooks';
import {
  CROSS_SEARCH_MIN_QUERY_LENGTH,
  useCrossEntitySearch,
} from '~/data-provider/CrossSearch/queries';
import { COMMAND_PALETTE_GROUPS, COMMAND_PALETTE_TABS, matchesCommandQuery } from './types';
import { commandPaletteOpenAtom, commandPaletteTabAtom } from './state';
import { useRecallSearch } from './useRecallSearch';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

const GROUP_LABEL_KEYS: Record<CommandPaletteGroupId, TranslationKeys> = {
  actions: 'com_ui_command_palette_group_actions',
  navigation: 'com_ui_command_palette_group_navigation',
  results: 'com_ui_command_palette_group_results',
};

const TAB_LABELS: Record<CommandPaletteTab, { key: TranslationKeys; fallback?: string }> = {
  all: { key: 'com_ui_command_palette_filter_all' },
  chats: { key: 'com_ui_chats' },
  projects: { key: 'com_ui_projects' },
  memories: { key: 'com_ui_memories' },
  files: { key: 'com_ui_files' },
  artifacts: { key: 'com_ui_artifacts' },
  agents: { key: 'com_ui_agents' },
  skills: {
    key: 'com_ui_command_palette_tab_skills' as TranslationKeys,
    fallback: 'Skills & Prompts',
  },
  actions: { key: 'com_ui_command_palette_group_actions' },
  ask: { key: 'com_ui_command_palette_tab_ask' as TranslationKeys, fallback: 'Ask' },
};

type CommandPaletteProps = {
  items: CommandPaletteItem[];
  isLoading?: boolean;
  /** Client navigation for cross-entity search rows; the host supplies `useNavigate`. */
  onNavigate?: (href: string) => void;
  agents?: CommandPaletteEntry[];
  skills?: CommandPaletteEntry[];
  prompts?: CommandPaletteEntry[];
};

/** One selectable row in the listbox: a host action, a search hit or an entity. */
type PaletteRow =
  | { kind: 'command'; id: string; item: CommandPaletteItem }
  | { kind: 'result'; id: string; record: TSearchAllRecord }
  | { kind: 'entry'; id: string; entry: CommandPaletteEntry }
  | { kind: 'recall'; id: string; hit: TRecallHit }
  | { kind: 'ask'; id: string };

const RESULT_ICONS: Record<TSearchAllRecordType, typeof MessageSquare> = {
  conversation: MessageSquare,
  project: Folder,
  memory: Brain,
  file: FileText,
  artifact: LayoutTemplate,
};

const TYPE_TABS: Partial<Record<CommandPaletteTab, TSearchAllRecordType>> = {
  chats: 'conversation',
  projects: 'project',
  memories: 'memory',
  files: 'file',
  artifacts: 'artifact',
};

const RECENTS_KEY = 'baanzon.paletteRecents';
const RECENT_COMMANDS_KEY = 'baanzon.paletteRecentCommands';
const MAX_RECENTS = 6;

type RecentCommand = { id: string; label: string };

/** Last searches the user opened a result from, newest first. */
function readRecentSearches(): string[] {
  try {
    const raw = window.localStorage.getItem(RECENTS_KEY);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((value): value is string => typeof value === 'string').slice(0, MAX_RECENTS)
      : [];
  } catch {
    return [];
  }
}

function rememberSearch(query: string): void {
  const trimmed = query.trim();
  if (trimmed.length < CROSS_SEARCH_MIN_QUERY_LENGTH) {
    return;
  }
  try {
    const next = [trimmed, ...readRecentSearches().filter((item) => item !== trimmed)].slice(
      0,
      MAX_RECENTS,
    );
    window.localStorage.setItem(RECENTS_KEY, JSON.stringify(next));
  } catch {
    /** Private mode: recents simply do not persist. */
  }
}

function readRecentCommands(): RecentCommand[] {
  try {
    const raw = window.localStorage.getItem(RECENT_COMMANDS_KEY);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed
      .filter(
        (value): value is RecentCommand =>
          value != null &&
          typeof (value as RecentCommand).id === 'string' &&
          typeof (value as RecentCommand).label === 'string',
      )
      .slice(0, MAX_RECENTS);
  } catch {
    return [];
  }
}

function rememberCommand(command: RecentCommand): void {
  try {
    const next = [command, ...readRecentCommands().filter((item) => item.id !== command.id)].slice(
      0,
      MAX_RECENTS,
    );
    window.localStorage.setItem(RECENT_COMMANDS_KEY, JSON.stringify(next));
  } catch {
    /** Private mode: recents simply do not persist. */
  }
}

/**
 * Unified search/command surface. The host owns the action list and optional
 * entity catalogs, so this component keeps the dialog/listbox behavior, tabs
 * and open state only — no routing, theme or chat wiring leaks in.
 */
export default function CommandPalette({
  items,
  isLoading = false,
  onNavigate,
  agents,
  skills,
  prompts,
}: CommandPaletteProps) {
  const localize = useLocalize();
  const [open, setOpen] = useAtom(commandPaletteOpenAtom);
  const [tab, setTab] = useAtom(commandPaletteTabAtom);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [typeFilter, setTypeFilter] = useState<'all' | TSearchAllRecordType>('all');
  const [recents, setRecents] = useState<string[]>(() => readRecentSearches());
  const [recentCommands, setRecentCommands] = useState<RecentCommand[]>(() => readRecentCommands());
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const baseId = useId();
  const listboxId = `${baseId}-listbox`;

  const tr = useCallback(
    (key: string, fallback: string) => localize(key as TranslationKeys, { defaultValue: fallback }),
    [localize],
  );

  /** Component-local react-query over the shipped hook; the hook gates the
   *  request at two characters, and the gate below keeps a stale cached
   *  response from rendering for a shorter query. */
  const crossSearch = useCrossEntitySearch(query);
  const searchActive = query.trim().length >= CROSS_SEARCH_MIN_QUERY_LENGTH;
  const commandsEnabled = tab === 'all' || tab === 'actions';
  const typeTabType = TYPE_TABS[tab];

  const resultRecords = useMemo(() => {
    if (!searchActive) {
      return [];
    }
    const records = crossSearch.data?.results ?? [];
    if (typeTabType != null) {
      return records.filter((record) => record.type === typeTabType);
    }
    if (tab === 'all') {
      return records.filter((record) => typeFilter === 'all' || record.type === typeFilter);
    }
    return [];
  }, [crossSearch.data, searchActive, tab, typeFilter, typeTabType]);

  const searchFetching = searchActive && crossSearch.isFetching;
  const searchEmpty =
    searchActive &&
    !crossSearch.isFetching &&
    crossSearch.data != null &&
    resultRecords.length === 0;

  const recall = useRecallSearch({ query, enabled: open && tab === 'ask' });

  const filtered = useMemo(
    () =>
      commandsEnabled
        ? items.filter((item) => matchesCommandQuery(localize(item.labelKey), item.keywords, query))
        : [],
    [commandsEnabled, items, localize, query],
  );

  const agentRecords = useMemo(
    () =>
      tab === 'agents'
        ? (agents ?? []).filter((entry) =>
            matchesCommandQuery(entry.name, [entry.description ?? ''], query),
          )
        : [],
    [agents, query, tab],
  );

  const skillRecords = useMemo(
    () =>
      tab === 'skills'
        ? [...(skills ?? []), ...(prompts ?? [])].filter((entry) =>
            matchesCommandQuery(entry.name, [entry.description ?? ''], query),
          )
        : [],
    [prompts, query, skills, tab],
  );

  const groups = useMemo(
    () =>
      COMMAND_PALETTE_GROUPS.map((group) => ({
        group,
        items: filtered.filter((item) => item.group === group),
      })).filter((entry) => entry.items.length > 0),
    [filtered],
  );

  const rows = useMemo<PaletteRow[]>(() => {
    if (tab === 'agents') {
      return agentRecords.map((entry) => ({
        kind: 'entry',
        id: `entry-${entry.kind ?? 'agent'}-${entry.id}`,
        entry,
      }));
    }
    if (tab === 'skills') {
      return skillRecords.map((entry) => ({
        kind: 'entry',
        id: `entry-${entry.kind ?? 'skill'}-${entry.id}`,
        entry,
      }));
    }
    if (tab === 'ask') {
      if (query.trim().length < CROSS_SEARCH_MIN_QUERY_LENGTH) {
        return [];
      }
      const next: PaletteRow[] = [{ kind: 'ask', id: 'ask-ai' }];
      if (!recall.isFetching && !recall.error) {
        next.push(
          ...recall.hits.map((hit) => ({
            kind: 'recall' as const,
            id: `recall-${hit.conversationId}`,
            hit,
          })),
        );
      }
      return next;
    }
    const resultRows = resultRecords.map(
      (record): PaletteRow => ({ kind: 'result', id: `${record.type}-${record.id}`, record }),
    );
    if (typeTabType != null) {
      return resultRows;
    }
    return [
      ...filtered.map((item): PaletteRow => ({ kind: 'command', id: item.id, item })),
      ...resultRows,
    ];
  }, [
    tab,
    typeTabType,
    agentRecords,
    skillRecords,
    query,
    recall.hits,
    recall.isFetching,
    recall.error,
    resultRecords,
    filtered,
  ]);

  const indexById = useMemo(() => {
    const map = new Map<string, number>();
    rows.forEach((row, index) => map.set(row.id, index));
    return map;
  }, [rows]);

  const safeIndex = rows.length === 0 ? -1 : Math.min(activeIndex, rows.length - 1);
  const activeRow = safeIndex >= 0 ? rows[safeIndex] : undefined;
  const activeOptionId = activeRow != null ? `${baseId}-option-${activeRow.id}` : undefined;

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      setTypeFilter('all');
      setRecents(readRecentSearches());
      setRecentCommands(readRecentCommands());
    }
  }, [open]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, tab]);

  useEffect(() => {
    const active = listRef.current?.querySelector<HTMLElement>('[data-active="true"]');
    active?.scrollIntoView?.({ block: 'nearest' });
  }, [activeIndex, rows, open]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat) {
        return;
      }
      if (
        (event.metaKey || event.ctrlKey) &&
        !event.altKey &&
        !event.shiftKey &&
        event.key.toLowerCase() === 'k'
      ) {
        event.preventDefault();
        if (open) {
          setOpen(false);
        } else {
          /** Remember what had focus so closing can hand it back — the palette
           *  has no trigger element for the dialog primitive to restore to. */
          openerRef.current =
            document.activeElement instanceof HTMLElement ? document.activeElement : null;
          setTab('all');
          setOpen(true);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, setOpen, setTab]);

  const runRow = useCallback(
    (row: PaletteRow) => {
      if (row.kind === 'ask') {
        void recall.ask(query);
        return;
      }
      if (row.kind === 'command') {
        rememberCommand({ id: row.item.id, label: localize(row.item.labelKey) });
        setRecentCommands(readRecentCommands());
        setOpen(false);
        row.item.run();
        return;
      }
      if (row.kind === 'result') {
        rememberSearch(query);
        setRecents(readRecentSearches());
        setOpen(false);
        onNavigate?.(row.record.href);
        return;
      }
      if (row.kind === 'entry') {
        rememberSearch(query);
        setRecents(readRecentSearches());
        setOpen(false);
        onNavigate?.(row.entry.href);
        return;
      }
      if (row.kind === 'recall') {
        rememberSearch(query);
        setRecents(readRecentSearches());
        setOpen(false);
        onNavigate?.(`/c/${row.hit.conversationId}`);
      }
    },
    [localize, onNavigate, query, recall, setOpen],
  );

  const handleInputKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLInputElement>) => {
      if (event.nativeEvent.isComposing) {
        return;
      }
      switch (event.key) {
        case 'ArrowDown': {
          if (rows.length === 0) return;
          event.preventDefault();
          setActiveIndex((index) => (index + 1) % rows.length);
          break;
        }
        case 'ArrowUp': {
          if (rows.length === 0) return;
          event.preventDefault();
          setActiveIndex((index) => (index - 1 + rows.length) % rows.length);
          break;
        }
        case 'Home': {
          if (rows.length === 0) return;
          event.preventDefault();
          setActiveIndex(0);
          break;
        }
        case 'End': {
          if (rows.length === 0) return;
          event.preventDefault();
          setActiveIndex(rows.length - 1);
          break;
        }
        case 'Enter': {
          if (activeRow == null) return;
          event.preventDefault();
          runRow(activeRow);
          break;
        }
        case 'Escape': {
          /** The dialog primitive defers Escape to an open combobox so a popup can
           *  dismiss itself first, so the input owns the key: clear the query, or
           *  close the palette when there is nothing left to clear. */
          event.preventDefault();
          event.stopPropagation();
          if (query !== '') {
            setQuery('');
            setActiveIndex(0);
          } else {
            setOpen(false);
          }
          break;
        }
        default:
          break;
      }
    },
    [activeRow, rows, query, runRow, setOpen],
  );

  const handleTabListKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') {
        return;
      }
      event.preventDefault();
      const current = COMMAND_PALETTE_TABS.indexOf(tab);
      const offset = event.key === 'ArrowRight' ? 1 : -1;
      const next =
        COMMAND_PALETTE_TABS[
          (current + offset + COMMAND_PALETTE_TABS.length) % COMMAND_PALETTE_TABS.length
        ];
      setTab(next);
      const container = event.currentTarget;
      container.querySelector<HTMLButtonElement>(`[data-tab="${next}"]`)?.focus();
    },
    [setTab, tab],
  );

  const showResultsGroup =
    tab === 'all' && searchActive && (resultRecords.length > 0 || searchFetching || searchEmpty);
  const recallSearched = tab === 'ask' && query.trim().length >= CROSS_SEARCH_MIN_QUERY_LENGTH;

  const showNoResults =
    !isLoading &&
    query.trim() !== '' &&
    rows.length === 0 &&
    !searchFetching &&
    !(tab === 'all' && searchEmpty) &&
    !(tab === 'ask' && (recall.isFetching || recall.error));

  let emptyText: string | null = null;
  if (!isLoading && query.trim() === '') {
    if (commandsEnabled && items.length === 0) {
      emptyText = localize('com_ui_command_palette_empty');
    } else if (tab === 'ask') {
      emptyText = localize('com_ui_recall_search');
    } else if (rows.length === 0 && tab === 'agents') {
      emptyText = tr('com_ui_command_palette_no_agents', 'No agents available');
    } else if (rows.length === 0 && tab === 'skills') {
      emptyText = tr('com_ui_command_palette_no_skills', 'No skills or prompts available');
    } else if (rows.length === 0 && typeTabType != null) {
      emptyText = tr(
        'com_ui_command_palette_search_hint',
        'Type at least two characters to search.',
      );
    }
  }

  const showList =
    !isLoading &&
    (rows.length > 0 ||
      showResultsGroup ||
      (typeTabType != null && searchActive && searchFetching));

  const optionClass = (isActive: boolean) =>
    cn(
      'flex min-w-0 cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm text-text-primary',
      isActive ? 'bg-surface-hover' : 'bg-transparent',
    );

  const renderOption = (row: PaletteRow, index: number, content: ReactNode, key = row.id) => {
    const isActive = index === safeIndex;
    return (
      <li
        key={key}
        id={`${baseId}-option-${row.id}`}
        role="option"
        aria-selected={isActive}
        data-active={isActive}
        onMouseMove={() => setActiveIndex(index)}
        onClick={() => runRow(row)}
        className={optionClass(isActive)}
      >
        {content}
      </li>
    );
  };

  let resultsContent: ReactNode = null;
  if (isLoading) {
    resultsContent = (
      <div
        role="status"
        className="flex items-center justify-center gap-2 px-4 py-8 text-sm text-text-secondary"
      >
        <Spinner className="h-4 w-4" />
        {localize('com_ui_loading')}
      </div>
    );
  } else if (showList) {
    resultsContent = (
      <ul
        ref={listRef}
        id={listboxId}
        role="listbox"
        aria-label={localize('com_ui_command_palette_title')}
        className="max-h-[320px] overflow-y-auto p-2"
      >
        {commandsEnabled &&
          groups.map((entry) => (
            <Fragment key={entry.group}>
              <li
                role="presentation"
                className="px-2 pb-1 pt-2 text-[11px] font-medium uppercase tracking-wide text-text-tertiary"
              >
                {localize(GROUP_LABEL_KEYS[entry.group])}
              </li>
              {entry.items.map((item) => {
                const index = indexById.get(item.id) ?? 0;
                return renderOption(
                  { kind: 'command', id: item.id, item },
                  index,
                  localize(item.labelKey),
                );
              })}
            </Fragment>
          ))}

        {showResultsGroup && (
          <Fragment key="results">
            <li
              role="presentation"
              className="px-2 pb-1 pt-2 text-[11px] font-medium uppercase tracking-wide text-text-tertiary"
            >
              {localize('com_ui_command_palette_group_results')}
            </li>
            {resultRecords.map((record) => {
              const id = `${record.type}-${record.id}`;
              const index = indexById.get(id) ?? 0;
              const ResultIcon = RESULT_ICONS[record.type] ?? MessageSquare;
              return renderOption(
                { kind: 'result', id, record },
                index,
                <>
                  <ResultIcon className="h-4 w-4 shrink-0 text-text-secondary" aria-hidden="true" />
                  <span className="truncate">
                    {record.title?.trim() || localize('com_ui_command_palette_untitled')}
                  </span>
                </>,
              );
            })}
            {searchFetching && (
              <li
                role="presentation"
                className="flex items-center gap-2 px-3 py-2 text-sm text-text-tertiary"
              >
                <Spinner className="h-3 w-3" aria-hidden="true" />
                {localize('com_ui_command_palette_searching')}
              </li>
            )}
            {searchEmpty && (
              <li role="presentation" className="px-3 py-2 text-sm text-text-tertiary">
                {localize('com_ui_command_palette_search_empty')}
              </li>
            )}
          </Fragment>
        )}

        {typeTabType != null && (
          <Fragment key="type-results">
            <li
              role="presentation"
              className="px-2 pb-1 pt-2 text-[11px] font-medium uppercase tracking-wide text-text-tertiary"
            >
              {localize('com_ui_command_palette_group_results')}
            </li>
            {resultRecords.map((record) => {
              const id = `${record.type}-${record.id}`;
              const index = indexById.get(id) ?? 0;
              const ResultIcon = RESULT_ICONS[record.type] ?? MessageSquare;
              return renderOption(
                { kind: 'result', id, record },
                index,
                <>
                  <ResultIcon className="h-4 w-4 shrink-0 text-text-secondary" aria-hidden="true" />
                  <span className="truncate">
                    {record.title?.trim() || localize('com_ui_command_palette_untitled')}
                  </span>
                </>,
              );
            })}
            {searchFetching && (
              <li
                role="presentation"
                className="flex items-center gap-2 px-3 py-2 text-sm text-text-tertiary"
              >
                <Spinner className="h-3 w-3" aria-hidden="true" />
                {localize('com_ui_command_palette_searching')}
              </li>
            )}
          </Fragment>
        )}

        {tab === 'agents' && (
          <Fragment key="agents">
            <li
              role="presentation"
              className="px-2 pb-1 pt-2 text-[11px] font-medium uppercase tracking-wide text-text-tertiary"
            >
              {localize('com_ui_agents')}
            </li>
            {agentRecords.map((entry) => {
              const row: PaletteRow = {
                kind: 'entry',
                id: `entry-${entry.kind ?? 'agent'}-${entry.id}`,
                entry,
              };
              const index = indexById.get(row.id) ?? 0;
              return renderOption(
                row,
                index,
                <>
                  <Bot className="h-4 w-4 shrink-0 text-text-secondary" aria-hidden="true" />
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate">{entry.name}</span>
                    {entry.description != null && entry.description !== '' && (
                      <span className="truncate text-xs text-text-tertiary">
                        {entry.description}
                      </span>
                    )}
                  </span>
                </>,
              );
            })}
          </Fragment>
        )}

        {tab === 'skills' && (
          <Fragment key="skills">
            <li
              role="presentation"
              className="px-2 pb-1 pt-2 text-[11px] font-medium uppercase tracking-wide text-text-tertiary"
            >
              {tr('com_ui_command_palette_tab_skills', 'Skills & Prompts')}
            </li>
            {skillRecords.map((entry) => {
              const row: PaletteRow = {
                kind: 'entry',
                id: `entry-${entry.kind ?? 'skill'}-${entry.id}`,
                entry,
              };
              const index = indexById.get(row.id) ?? 0;
              const EntryIcon = entry.kind === 'prompt' ? BookOpen : Sparkles;
              return renderOption(
                row,
                index,
                <>
                  <EntryIcon className="h-4 w-4 shrink-0 text-text-secondary" aria-hidden="true" />
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate">{entry.name}</span>
                    {entry.description != null && entry.description !== '' && (
                      <span className="truncate text-xs text-text-tertiary">
                        {entry.description}
                      </span>
                    )}
                  </span>
                </>,
              );
            })}
          </Fragment>
        )}

        {tab === 'ask' && recallSearched && (
          <Fragment key="ask">
            <li
              role="presentation"
              className="px-2 pb-1 pt-2 text-[11px] font-medium uppercase tracking-wide text-text-tertiary"
            >
              {tr('com_ui_command_palette_group_ask', 'Ask across chats')}
            </li>
            {renderOption(
              { kind: 'ask', id: 'ask-ai' },
              indexById.get('ask-ai') ?? 0,
              <>
                <Sparkles className="h-4 w-4 shrink-0 text-text-secondary" aria-hidden="true" />
                <span className="truncate">
                  {localize('com_ui_recall_ask_ai')}
                  {query.trim() !== '' ? `: “${query.trim()}”` : ''}
                </span>
              </>,
            )}
            {recall.isFetching && (
              <li
                role="presentation"
                className="flex items-center gap-2 px-3 py-2 text-sm text-text-tertiary"
              >
                <Spinner className="h-3 w-3" aria-hidden="true" />
                {localize('com_ui_command_palette_searching')}
              </li>
            )}
            {!recall.isFetching &&
              !recall.error &&
              recall.hits.map((hit) => {
                const row: PaletteRow = {
                  kind: 'recall',
                  id: `recall-${hit.conversationId}`,
                  hit,
                };
                const index = indexById.get(row.id) ?? 0;
                return renderOption(
                  row,
                  index,
                  <>
                    <MessageSquare
                      className="h-4 w-4 shrink-0 text-text-secondary"
                      aria-hidden="true"
                    />
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate">{hit.title}</span>
                      {hit.snippet != null && hit.snippet !== '' && (
                        <span className="line-clamp-2 text-xs text-text-tertiary">
                          {hit.snippet}
                        </span>
                      )}
                    </span>
                  </>,
                );
              })}
            {!recall.isFetching &&
              !recall.error &&
              recall.hits.length === 0 &&
              !recall.isAnswering &&
              !recall.answer && (
                <li role="presentation" className="px-3 py-2 text-sm text-text-tertiary">
                  {localize('com_ui_recall_no_results')}
                </li>
              )}
          </Fragment>
        )}
      </ul>
    );
  }

  return (
    <OGDialog open={open} onOpenChange={setOpen}>
      <OGDialogContent
        showCloseButton={false}
        className="top-[15%] max-w-xl translate-y-0 gap-0 overflow-hidden p-0"
        onOpenAutoFocus={(event: Event) => {
          event.preventDefault();
          inputRef.current?.focus();
        }}
        onCloseAutoFocus={(event: Event) => {
          event.preventDefault();
          openerRef.current?.focus?.();
        }}
      >
        <OGDialogTitle className="sr-only">
          {localize('com_ui_command_palette_title')}
        </OGDialogTitle>
        <OGDialogDescription className="sr-only">
          {localize('com_ui_command_palette_description')}
        </OGDialogDescription>

        <div className="flex items-center gap-3 border-b border-border-light px-4">
          <Search className="h-4 w-4 shrink-0 text-text-secondary" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded={true}
            aria-controls={listboxId}
            aria-activedescendant={activeOptionId}
            aria-autocomplete="list"
            aria-label={localize('com_ui_command_palette_placeholder')}
            autoComplete="off"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={handleInputKeyDown}
            placeholder={localize('com_ui_command_palette_placeholder')}
            className="h-12 w-full bg-transparent text-sm text-text-primary outline-none placeholder:text-text-tertiary"
          />
        </div>

        <div
          role="tablist"
          aria-label={localize('com_ui_command_palette_title')}
          onKeyDown={handleTabListKeyDown}
          className="flex gap-1 overflow-x-auto border-b border-border-light px-3 py-1.5"
        >
          {COMMAND_PALETTE_TABS.map((value) => {
            const label = TAB_LABELS[value];
            const selected = tab === value;
            return (
              <button
                key={value}
                type="button"
                role="tab"
                data-tab={value}
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                onClick={() => setTab(value)}
                className={cn(
                  'shrink-0 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary',
                  selected
                    ? 'bg-surface-tertiary text-text-primary'
                    : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary',
                )}
              >
                {label.fallback != null
                  ? localize(label.key, { defaultValue: label.fallback })
                  : localize(label.key)}
              </button>
            );
          })}
        </div>

        {resultsContent}

        {tab === 'ask' && recallSearched && recall.error && (
          <div
            role="alert"
            className="flex items-center justify-between gap-2 border-t border-border-light px-4 py-3 text-sm text-text-secondary"
          >
            <span>{localize('com_ui_recall_error')}</span>
            <button
              type="button"
              onClick={() => recall.refetch()}
              className="shrink-0 rounded-lg px-2 py-1 text-xs font-medium text-text-primary transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
            >
              {localize('com_ui_retry')}
            </button>
          </div>
        )}

        {tab === 'ask' && recall.isAnswering && (
          <div
            role="status"
            className="flex items-center gap-2 border-t border-border-light px-4 py-3 text-sm text-text-secondary"
          >
            <Spinner className="h-3.5 w-3.5" aria-hidden="true" />
            {localize('com_ui_recall_answer_loading')}
          </div>
        )}

        {tab === 'ask' && recall.answerError && (
          <div
            role="alert"
            className="flex items-center justify-between gap-2 border-t border-border-light px-4 py-3 text-sm text-text-secondary"
          >
            <span>{localize('com_ui_recall_answer_error')}</span>
            <button
              type="button"
              onClick={() => void recall.ask(query)}
              className="shrink-0 rounded-lg px-2 py-1 text-xs font-medium text-text-primary transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
            >
              {localize('com_ui_retry')}
            </button>
          </div>
        )}

        {tab === 'ask' && recall.answer && (
          <div
            data-testid="palette-recall-answer"
            className="border-t border-border-light bg-surface-secondary/60 px-4 py-3"
          >
            <p className="whitespace-pre-wrap text-sm text-text-primary">
              {recall.answer.answer || localize('com_ui_recall_answer_empty')}
            </p>
            {recall.answer.hits.length > 0 && (
              <div className="mt-2">
                <p className="text-xs font-medium text-text-secondary">
                  {localize('com_ui_recall_answer_sources')}
                </p>
                <div className="mt-1 flex flex-wrap gap-1">
                  {recall.answer.hits.map((hit) => (
                    <button
                      key={hit.conversationId}
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        onNavigate?.(`/c/${hit.conversationId}`);
                      }}
                      className="max-w-full truncate rounded-lg border border-border-medium px-2 py-1 text-xs text-text-primary transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
                    >
                      {hit.title}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {!isLoading && showNoResults && (
          <div className="px-4 py-8 text-center text-sm text-text-secondary">
            {commandsEnabled
              ? localize('com_ui_command_palette_no_results')
              : localize('com_ui_command_palette_search_empty')}
          </div>
        )}
        {!isLoading && !showNoResults && emptyText != null && (
          <div className="px-4 py-8 text-center text-sm text-text-secondary">{emptyText}</div>
        )}

        <div className="flex flex-wrap items-center gap-2 border-t border-border-light px-4 py-2">
          {query.trim() === '' && recents.length > 0 && (
            <>
              <span className="text-[11px] uppercase tracking-wide text-text-tertiary">
                {localize('com_ui_command_palette_recent')}
              </span>
              {recents.map((recent) => (
                <button
                  key={recent}
                  type="button"
                  onClick={() => setQuery(recent)}
                  className="rounded-full border border-border-light px-2 py-0.5 text-xs text-text-secondary hover:bg-surface-hover hover:text-text-primary"
                >
                  {recent}
                </button>
              ))}
            </>
          )}
          {query.trim() === '' && recentCommands.length > 0 && (
            <>
              <span className="text-[11px] uppercase tracking-wide text-text-tertiary">
                {tr('com_ui_command_palette_recent_commands', 'Recent commands')}
              </span>
              {recentCommands.map((recent) => {
                const item = items.find((candidate) => candidate.id === recent.id);
                return (
                  <button
                    key={recent.id}
                    type="button"
                    disabled={item == null}
                    onClick={() => {
                      if (item != null) {
                        runRow({ kind: 'command', id: item.id, item });
                      }
                    }}
                    className="rounded-full border border-border-light px-2 py-0.5 text-xs text-text-secondary hover:bg-surface-hover hover:text-text-primary disabled:opacity-50"
                  >
                    {recent.label}
                  </button>
                );
              })}
            </>
          )}
          {tab === 'all' && searchActive && (
            <div
              className="flex items-center gap-1"
              role="group"
              aria-label={localize('com_ui_command_palette_filter')}
            >
              {(
                [
                  ['all', 'com_ui_command_palette_filter_all'],
                  ['conversation', 'com_ui_command_palette_filter_chats'],
                  ['project', 'com_ui_command_palette_filter_projects'],
                  ['memory', 'com_ui_memories'],
                  ['file', 'com_ui_files'],
                  ['artifact', 'com_ui_artifacts'],
                ] as const
              ).map(([value, key]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={typeFilter === value}
                  onClick={() => setTypeFilter(value)}
                  className={cn(
                    'rounded-full px-2 py-0.5 text-xs',
                    typeFilter === value
                      ? 'bg-surface-hover text-text-primary'
                      : 'text-text-secondary hover:bg-surface-hover',
                  )}
                >
                  {localize(key)}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border-light px-4 py-1.5 text-[11px] text-text-tertiary">
          <span className="inline-flex items-center gap-1">
            <kbd className="rounded border border-border-light px-1">↑</kbd>
            <kbd className="rounded border border-border-light px-1">↓</kbd>
            {tr('com_ui_command_palette_hint_navigate', 'Navigate')}
          </span>
          <span className="inline-flex items-center gap-1">
            <kbd className="rounded border border-border-light px-1">↵</kbd>
            {tr('com_ui_command_palette_hint_select', 'Select')}
          </span>
          <span className="inline-flex items-center gap-1">
            <kbd className="rounded border border-border-light px-1">{'esc'}</kbd>
            {tr('com_ui_command_palette_hint_close', 'Close')}
          </span>
          <span className="ml-auto inline-flex items-center gap-1">
            <Clock className="h-3 w-3" aria-hidden="true" />
            <kbd className="rounded border border-border-light px-1">{'⌘K'}</kbd>
          </span>
        </div>
      </OGDialogContent>
    </OGDialog>
  );
}
