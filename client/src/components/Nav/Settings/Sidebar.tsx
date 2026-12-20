import * as Tabs from '@radix-ui/react-tabs';
import { Search, X, ChevronRight } from 'lucide-react';
import type { SettingsContextValue, SettingsTab } from './types';
import { GROUPS, TABS } from './types';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

interface SidebarProps {
  ctx: SettingsContextValue;
  query: string;
  onQueryChange: (q: string) => void;
  onSelectTab: (tab: SettingsTab) => void;
  showChevron?: boolean;
  hideTabs?: boolean;
}

export default function Sidebar({
  ctx,
  query,
  onQueryChange,
  onSelectTab,
  showChevron = false,
  hideTabs = false,
}: SidebarProps) {
  const localize = useLocalize();
  const tabs = TABS.filter((t) => !t.show || t.show(ctx));
  const grouped = GROUPS.map((group) => ({
    group,
    tabs: tabs.filter((tab) => (tab.group ?? 'personal') === group.id),
  })).filter(({ tabs: groupTabs }) => groupTabs.length > 0);

  return (
    <div className="flex w-full flex-col gap-3 md:w-[230px]">
      <div className="relative">
        <Search
          className="pointer-events-none absolute left-2 top-1/2 h-4 w-4 -translate-y-1/2 text-text-tertiary"
          aria-hidden="true"
        />
        <input
          type="text"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && query.length > 0) {
              e.preventDefault();
              e.stopPropagation();
              onQueryChange('');
            }
          }}
          placeholder={localize('com_ui_settings_search_placeholder')}
          aria-label={localize('com_ui_settings_search_placeholder')}
          className="w-full rounded-lg bg-surface-secondary py-2 pl-8 pr-8 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-text-primary"
        />
        {query.length > 0 && (
          <button
            type="button"
            onClick={() => onQueryChange('')}
            aria-label={localize('com_ui_clear_search')}
            className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-text-primary"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>
      {!hideTabs && (
        <Tabs.List
          aria-label={localize('com_nav_settings')}
          className="flex min-h-0 flex-col gap-3 overflow-y-auto overflow-x-visible pr-0.5"
        >
          {grouped.map(({ group, tabs: groupTabs }) => (
            <div
              key={group.id}
              role="group"
              aria-labelledby={`settings-group-${group.id}`}
              className="flex flex-col gap-1"
            >
              <div
                id={`settings-group-${group.id}`}
                className="px-3 pb-0.5 text-[11px] font-semibold uppercase tracking-wide text-text-tertiary"
              >
                {localize(group.labelKey)}
              </div>
              {groupTabs.map((tab) => (
                <Tabs.Trigger
                  key={tab.id}
                  value={tab.id}
                  onClick={() => onSelectTab(tab.id)}
                  className={cn(
                    'flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-sm text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-text-primary md:py-2',
                    'radix-state-active:bg-surface-tertiary radix-state-active:text-text-primary',
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    {tab.icon}
                    <span className="truncate whitespace-nowrap">{localize(tab.labelKey)}</span>
                  </span>
                  {showChevron && (
                    <ChevronRight
                      className="h-4 w-4 flex-shrink-0 text-text-tertiary"
                      aria-hidden="true"
                    />
                  )}
                </Tabs.Trigger>
              ))}
            </div>
          ))}
        </Tabs.List>
      )}
    </div>
  );
}
