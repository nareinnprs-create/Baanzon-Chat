import { useMemo } from 'react';
import { History } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useConversationsInfiniteQuery } from '~/data-provider';
import { useLocalize } from '~/hooks';

/**
 * "Continue where you left off" on the landing page.
 *
 * A returning user with an empty composer has to remember what they were doing
 * and find it in the sidebar. This shows the most recently touched chat instead.
 * The query key matches the sidebar's, so on a normal load this reads the list
 * the sidebar already fetched rather than making a second request.
 */
export default function ContinueCard() {
  const localize = useLocalize();
  const { data } = useConversationsInfiniteQuery(
    { tags: undefined, search: undefined },
    { staleTime: 30000, cacheTime: 300000 },
  );

  const recent = useMemo(() => {
    const first = data?.pages?.[0]?.conversations?.[0];
    if (!first?.conversationId) {
      return null;
    }
    return first;
  }, [data]);

  if (!recent) {
    return null;
  }

  return (
    <section
      aria-label={localize('com_ui_continue_where_left_off')}
      className="animate-fadeIn mt-4 w-full max-w-md motion-reduce:animate-none"
    >
      <Link
        to={`/c/${recent.conversationId}`}
        data-testid="continue-where-left-off"
        className="flex w-full items-center gap-3 rounded-2xl border border-border-light bg-surface-secondary px-4 py-3 text-left transition-colors hover:border-border-heavy hover:bg-surface-tertiary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
      >
        <History className="size-4 shrink-0 text-text-secondary" aria-hidden="true" />
        <span className="flex min-w-0 flex-col">
          <span className="text-xs text-text-secondary">
            {localize('com_ui_continue_where_left_off')}
          </span>
          <span className="truncate text-sm font-medium text-text-primary">
            {recent.title?.trim() || localize('com_ui_new_chat')}
          </span>
        </span>
      </Link>
    </section>
  );
}
