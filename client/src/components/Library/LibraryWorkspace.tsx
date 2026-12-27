import { useCallback, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Bookmark, Brain, CalendarClock, LibraryBig, NotebookPen } from 'lucide-react';
import type { WorkspaceTab } from '~/components/Workspace';
import { WorkspaceShell } from '~/components/Workspace';
import LibraryBookmarks from './LibraryBookmarks';
import LibraryKnowledge from './LibraryKnowledge';
import LibrarySchedules from './LibrarySchedules';
import LibraryMemories from './LibraryMemories';
import LibraryPrompts from './LibraryPrompts';
import { useLocalize } from '~/hooks';

const LIBRARY_TABS = ['prompts', 'bookmarks', 'knowledge', 'memories', 'schedules'] as const;
type LibraryTab = (typeof LIBRARY_TABS)[number];
type TabCounts = Partial<Record<LibraryTab, number | null>>;

function isLibraryTab(value: string | null): value is LibraryTab {
  return value != null && (LIBRARY_TABS as readonly string[]).includes(value);
}

function tabLabel(label: string, count?: number | null) {
  return count == null ? label : `${label} (${count})`;
}

export default function LibraryWorkspace() {
  const localize = useLocalize();
  const [searchParams, setSearchParams] = useSearchParams();
  const [counts, setCounts] = useState<TabCounts>({});
  const tabParam = searchParams.get('tab');
  const activeTab: LibraryTab = isLibraryTab(tabParam) ? tabParam : 'prompts';

  const handleTabChange = useCallback(
    (id: string) => {
      if (!isLibraryTab(id) || id === activeTab) {
        return;
      }
      const nextParams = new URLSearchParams(searchParams);
      nextParams.set('tab', id);
      setSearchParams(nextParams, { replace: true });
    },
    [activeTab, searchParams, setSearchParams],
  );

  /** WorkspaceShell owns the tablist; arrow/Home/End keys move between its tabs here. */
  const handleTabKeyDown = useCallback((event: React.KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    if (target.getAttribute('role') !== 'tab') {
      return;
    }
    const tablist = target.closest('[role="tablist"]');
    if (!tablist) {
      return;
    }
    const tabElements = Array.from(tablist.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    const currentIndex = tabElements.indexOf(target as HTMLButtonElement);
    if (currentIndex < 0) {
      return;
    }
    let nextIndex: number;
    switch (event.key) {
      case 'ArrowRight':
        nextIndex = (currentIndex + 1) % tabElements.length;
        break;
      case 'ArrowLeft':
        nextIndex = (currentIndex - 1 + tabElements.length) % tabElements.length;
        break;
      case 'Home':
        nextIndex = 0;
        break;
      case 'End':
        nextIndex = tabElements.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    tabElements[nextIndex]?.focus();
    tabElements[nextIndex]?.click();
  }, []);

  const countHandlers = useMemo(() => {
    const setCount = (tab: LibraryTab) => (count: number | null) =>
      setCounts((previous) => (previous[tab] === count ? previous : { ...previous, [tab]: count }));
    return {
      prompts: setCount('prompts'),
      bookmarks: setCount('bookmarks'),
      knowledge: setCount('knowledge'),
      memories: setCount('memories'),
      schedules: setCount('schedules'),
    };
  }, []);

  const tabs = useMemo<WorkspaceTab[]>(
    () => [
      {
        id: 'prompts',
        label: tabLabel(localize('com_ui_prompts'), counts.prompts),
        icon: <NotebookPen className="size-3.5" aria-hidden="true" />,
      },
      {
        id: 'bookmarks',
        label: tabLabel(localize('com_ui_bookmarks'), counts.bookmarks),
        icon: <Bookmark className="size-3.5" aria-hidden="true" />,
      },
      {
        id: 'knowledge',
        label: tabLabel(localize('com_ui_knowledge'), counts.knowledge),
        icon: <LibraryBig className="size-3.5" aria-hidden="true" />,
      },
      {
        id: 'memories',
        label: tabLabel(localize('com_ui_memories'), counts.memories),
        icon: <Brain className="size-3.5" aria-hidden="true" />,
      },
      {
        id: 'schedules',
        label: tabLabel(localize('com_ui_schedules'), counts.schedules),
        icon: <CalendarClock className="size-3.5" aria-hidden="true" />,
      },
    ],
    [counts, localize],
  );

  const activeTabLabel = tabs.find((tab) => tab.id === activeTab)?.label ?? activeTab;

  /* Tabs wrap onto extra rows instead of scrolling past the right edge, so
     "Memories" and "Scheduled chats" are never cut off without a cue. */
  return (
    <div
      className="flex h-full min-h-0 w-full flex-col [&_[role=combobox]]:min-h-11 [&_[role=tablist]>button]:min-h-11 [&_[role=tablist]>button]:whitespace-nowrap [&_[role=tablist]>button]:px-3.5 [&_[role=tablist]>button]:text-sm [&_[role=tablist]]:flex-wrap [&_[role=tablist]]:gap-1.5 [&_[role=tablist]]:overflow-visible [&_input]:min-h-11"
      onKeyDown={handleTabKeyDown}
    >
      <WorkspaceShell
        title={localize('com_ui_library')}
        description={localize('com_ui_library_description')}
        icon={<LibraryBig className="size-4" aria-hidden="true" />}
        tabs={tabs}
        activeTab={activeTab}
        onTabChange={handleTabChange}
        contentClassName="p-4 sm:p-6"
      >
        <div role="tabpanel" aria-label={activeTabLabel} className="h-full min-h-0">
          {activeTab === 'prompts' ? (
            <LibraryPrompts onCountChange={countHandlers.prompts} />
          ) : null}
          {activeTab === 'bookmarks' ? (
            <LibraryBookmarks onCountChange={countHandlers.bookmarks} />
          ) : null}
          {activeTab === 'knowledge' ? (
            <LibraryKnowledge onCountChange={countHandlers.knowledge} />
          ) : null}
          {activeTab === 'memories' ? (
            <LibraryMemories onCountChange={countHandlers.memories} />
          ) : null}
          {activeTab === 'schedules' ? (
            <LibrarySchedules onCountChange={countHandlers.schedules} />
          ) : null}
        </div>
      </WorkspaceShell>
    </div>
  );
}
