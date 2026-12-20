import React, { useMemo, useEffect } from 'react';
import { SearchX } from 'lucide-react';
import { Spinner } from '@librechat/client';
import { PermissionBits } from 'librechat-data-provider';
import type t from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';
import { useMarketplaceAgentsInfiniteQuery } from '~/data-provider/Agents';
import { useInfiniteScroll } from '~/hooks/useInfiniteScroll';
import { useAgentCategories, useLocalize } from '~/hooks';
import { useHasData } from './SmartLoader';
import ErrorDisplay from './ErrorDisplay';
import AgentCard from './AgentCard';

interface AgentGridProps {
  category: string;
  searchQuery: string;
  onSelectAgent: (agent: t.Agent) => void;
  scrollElementRef?: React.RefObject<HTMLElement>;
  blockedAgentIds?: string[];
}

/**
 * Component for displaying a grid of agent cards
 */
const AgentGrid: React.FC<AgentGridProps> = ({
  category,
  searchQuery,
  onSelectAgent,
  scrollElementRef,
  blockedAgentIds,
}) => {
  const localize = useLocalize();

  // Get category data from API
  const { categories } = useAgentCategories();

  // Build query parameters based on current state
  const queryParams = useMemo(() => {
    const params: {
      requiredPermission: number;
      category?: string;
      search?: string;
      limit: number;
      promoted?: 0 | 1;
    } = {
      requiredPermission: PermissionBits.VIEW, // View permission for marketplace viewing
      limit: 6,
    };

    // Handle search
    if (searchQuery) {
      params.search = searchQuery;
      // Include category filter for search if it's not 'all' or 'promoted'
      if (category !== 'all' && category !== 'promoted') {
        params.category = category;
      }
    } else {
      // Handle category-based queries
      if (category === 'promoted') {
        params.promoted = 1;
      } else if (category !== 'all') {
        params.category = category;
      }
      // For 'all' category, no additional filters needed
    }

    return params;
  }, [category, searchQuery]);

  // Use infinite query for marketplace agents
  const {
    data,
    isLoading,
    error,
    isFetching,
    fetchNextPage,
    hasNextPage,
    refetch,
    isFetchingNextPage,
  } = useMarketplaceAgentsInfiniteQuery(queryParams);

  // Flatten all pages into a single array of agents, hiding blocked agents
  const blockedSet = useMemo(() => new Set(blockedAgentIds), [blockedAgentIds]);
  const currentAgents = useMemo(() => {
    if (!data?.pages) return [];
    const agents = data.pages.flatMap((page) => page.data || []);
    return blockedSet.size === 0 ? agents : agents.filter((agent) => !blockedSet.has(agent.id));
  }, [data?.pages, blockedSet]);

  // Check if we have meaningful data to prevent unnecessary loading states
  const hasData = useHasData(data?.pages?.[0]);

  // Set up infinite scroll
  const { setScrollElement } = useInfiniteScroll({
    hasNextPage,
    isLoading: isFetching || isFetchingNextPage,
    fetchNextPage: () => {
      if (hasNextPage && !isFetching) {
        fetchNextPage();
      }
    },
    threshold: 0.8, // Trigger when 80% scrolled
    throttleMs: 200,
  });

  // Connect the scroll element when it's provided
  useEffect(() => {
    const scrollElement = scrollElementRef?.current;
    if (scrollElement) {
      setScrollElement(scrollElement);
    }
  }, [scrollElementRef, setScrollElement]);

  /**
   * Get category display name from API data or use fallback
   */
  const getCategoryDisplayName = (categoryValue: string) => {
    const categoryData = categories.find((cat) => cat.value === categoryValue);
    if (categoryData) {
      return categoryData.label?.startsWith('com_')
        ? localize(categoryData.label as TranslationKeys)
        : categoryData.label;
    }

    // Fallback for special categories or unknown categories
    if (categoryValue === 'promoted') {
      return localize('com_agents_top_picks');
    }
    if (categoryValue === 'all') {
      return localize('com_agents_all_category');
    }

    // Simple capitalization for unknown categories
    return categoryValue.charAt(0).toUpperCase() + categoryValue.slice(1);
  };

  // Loading skeleton with spinner
  const loadingSpinner = (
    <div
      className="flex flex-col gap-4"
      role="status"
      aria-live="polite"
      aria-label={localize('com_agents_loading')}
    >
      <div className="flex justify-center py-4">
        <Spinner className="h-8 w-8 text-text-primary" aria-hidden="true" />
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-5" aria-hidden="true">
        {[0, 1, 2, 3].map((index) => (
          <div
            key={index}
            className="flex min-h-32 animate-pulse items-center gap-4 rounded-2xl border border-border-light bg-surface-secondary p-5"
          >
            <div className="size-12 shrink-0 rounded-full bg-surface-tertiary" />
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <div className="h-4 w-1/2 rounded bg-surface-tertiary" />
              <div className="h-3 w-full rounded bg-surface-tertiary" />
              <div className="h-3 w-2/3 rounded bg-surface-tertiary" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );

  // Handle error state with enhanced error display
  if (error) {
    return (
      <ErrorDisplay
        error={error || 'Unknown error occurred'}
        onRetry={() => refetch()}
        context={{
          searchQuery,
          category,
        }}
      />
    );
  }

  // Main content component with proper semantic structure
  const mainContent = (
    <div
      className="space-y-6"
      role="tabpanel"
      id={`category-panel-${category}`}
      aria-labelledby={`category-tab-${category}`}
      aria-live="polite"
      aria-busy={isLoading && !hasData}
    >
      {/* Handle empty results with enhanced accessibility */}
      {(!currentAgents || currentAgents.length === 0) && !isLoading && !isFetching ? (
        <div
          className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border-medium bg-surface-primary/60 px-6 py-14 text-center text-text-secondary"
          role="status"
          aria-live="polite"
          aria-label={
            searchQuery
              ? localize('com_agents_search_empty_heading')
              : localize('com_agents_empty_state_heading')
          }
        >
          <div className="mb-3 flex size-12 items-center justify-center rounded-xl bg-surface-secondary">
            <SearchX className="size-6 text-text-secondary" aria-hidden="true" />
          </div>
          <h3 className="mb-1 text-lg font-semibold text-text-primary">
            {localize('com_agents_empty_state_heading')}
          </h3>
          <p className="max-w-sm text-sm text-text-secondary">
            {searchQuery
              ? localize('com_agents_search_empty_description' as TranslationKeys)
              : localize('com_agents_empty_state_description' as TranslationKeys)}
          </p>
        </div>
      ) : (
        <>
          {/* Announcement for screen readers */}
          <div id="search-results-count" className="sr-only" aria-live="polite" aria-atomic="true">
            {localize('com_agents_grid_announcement', {
              count: currentAgents?.length || 0,
              category: getCategoryDisplayName(category),
            })}
          </div>

          {/* Agent grid - 2 per row with proper semantic structure */}
          {currentAgents && currentAgents.length > 0 && (
            <div
              className="grid grid-cols-1 items-stretch gap-4 md:grid-cols-2 md:gap-5"
              role="grid"
              aria-label={localize('com_agents_grid_announcement', {
                count: currentAgents.length,
                category: getCategoryDisplayName(category),
              })}
            >
              {currentAgents.map((agent: t.Agent, index: number) => (
                <div key={`${agent.id}-${index}`} role="gridcell" className="h-full">
                  <AgentCard agent={agent} onSelect={onSelectAgent} />
                </div>
              ))}
            </div>
          )}

          {/* Loading indicator when fetching more with accessibility */}
          {isFetchingNextPage && (
            <div
              className="flex justify-center py-8"
              role="status"
              aria-live="polite"
              aria-label={localize('com_agents_loading')}
            >
              <Spinner className="h-6 w-6 text-text-primary" />
              <span className="sr-only">{localize('com_agents_loading')}</span>
            </div>
          )}

          {/* End of results indicator */}
          {!hasNextPage && currentAgents && currentAgents.length > 0 && (
            <div className="mt-8 text-center">
              <p className="text-sm text-text-secondary">
                {localize('com_agents_no_more_results')}
              </p>
            </div>
          )}
        </>
      )}
    </div>
  );

  if ((isLoading || (isFetching && !isFetchingNextPage)) && !hasData) {
    return loadingSpinner;
  }
  return mainContent;
};

export default AgentGrid;
