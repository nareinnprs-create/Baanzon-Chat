import { useState, useMemo } from 'react';
import { useRecoilValue } from 'recoil';
import { Spinner } from '@librechat/client';
import { useParams } from 'react-router-dom';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import type { TSkillListResponse } from 'librechat-data-provider';
import { useLocalize, useDebounce, useNavScrolling } from '~/hooks';
import SkillListSkeleton from '../lists/SkillListSkeleton';
import { useSkillsInfiniteQuery } from '~/data-provider';
import SkillListPanel from '../lists/SkillList';
import { PanelContent } from '~/components/ui';
import FilterSkills from './FilterSkills';
import { cn } from '~/utils';
import store from '~/store';

interface SkillsSidePanelProps {
  className?: string;
}

/**
 * Skills sidebar panel.
 * Header: filter input + create menu, matching the other side panels.
 */

export default function SkillsSidePanel({ className }: SkillsSidePanelProps) {
  const localize = useLocalize();
  const { skillId: activeSkillId } = useParams();
  const [searchTerm, setSearchTerm] = useState('');
  const [sectionOpen, setSectionOpen] = useState(true);
  const debouncedSearch = useDebounce(searchTerm, 250);

  const listQuery = useSkillsInfiniteQuery({ search: debouncedSearch || undefined, limit: 20 });

  const pages = useMemo(() => listQuery.data?.pages ?? [], [listQuery.data]);
  const skills = useMemo(() => pages.flatMap((page) => page.skills), [pages]);

  const lastPage = pages[pages.length - 1];
  const nextCursor = lastPage?.has_more === true ? lastPage.after : null;

  /** A collapsed sidebar keeps this panel mounted, so stop draining pages into it */
  const sidebarExpanded = useRecoilValue(store.sidebarExpanded);

  const { containerRef } = useNavScrolling<TSkillListResponse>({
    nextCursor,
    isFetchingNext: listQuery.isFetchingNextPage,
    fetchNextPage: listQuery.fetchNextPage,
    enabled: sidebarExpanded && sectionOpen,
  });

  return (
    <div
      className={cn(
        'flex h-full w-full flex-col overflow-hidden border-r border-border-light pt-2',
        className,
      )}
    >
      <FilterSkills
        className="shrink-0 px-3 pb-2"
        searchTerm={searchTerm}
        onSearchChange={(e) => setSearchTerm(e.target.value)}
      />

      {/* Only the list scrolls */}
      <PanelContent
        ref={containerRef}
        isLoading={listQuery.isLoading}
        skeleton={<SkillListSkeleton />}
        className="px-3 pb-3"
      >
        {listQuery.isError ? (
          <div
            role="alert"
            className="flex flex-col items-center gap-2 rounded-xl border border-border-light bg-surface-secondary/50 px-3 py-5 text-center text-xs text-text-secondary"
          >
            <AlertTriangle className="size-5 text-text-destructive" aria-hidden="true" />
            <p>{localize('com_ui_skill_not_found_description')}</p>
            <button
              type="button"
              onClick={() => listQuery.refetch?.()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border-light px-2.5 py-1 text-xs font-medium text-text-primary hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
            >
              <RotateCcw className="size-3" aria-hidden="true" />
              {localize('com_ui_retry')}
            </button>
          </div>
        ) : (
          <SkillListPanel
            skills={skills}
            activeSkillId={activeSkillId}
            sectionOpen={sectionOpen}
            onSectionOpenChange={setSectionOpen}
          />
        )}
        {/* Appending the next page, so the loaded rows stay put */}
        {listQuery.isFetchingNextPage && (
          <div className="flex shrink-0 justify-center py-2">
            <Spinner className="size-4" />
            <span className="sr-only" aria-live="polite" aria-atomic="true">
              {localize('com_ui_loading')}
            </span>
          </div>
        )}
      </PanelContent>
    </div>
  );
}
