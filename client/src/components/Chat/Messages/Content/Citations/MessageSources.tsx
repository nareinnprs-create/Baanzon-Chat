import { useMemo, useState } from 'react';
import { BookOpen } from 'lucide-react';
import { flattenSearchResults, getSourceDomain, type SearchResultsMap } from './types';
import { useLocalize, type TranslationKeys } from '~/hooks';
import SourceDrawer from './SourceDrawer';

/** Inline source summary for a response: a "Sources · N" trigger plus up to
 *  three numbered domain chips, all opening the shared source drawer. */
export default function MessageSources({ searchResults }: { searchResults?: SearchResultsMap }) {
  const localize = useLocalize();
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState<number | undefined>(undefined);
  const sources = useMemo(() => flattenSearchResults(searchResults), [searchResults]);

  if (sources.length === 0) {
    return null;
  }

  const title = localize('com_sources_title' as TranslationKeys);

  const openAt = (index?: number) => {
    setActiveIndex(index);
    setOpen(true);
  };

  return (
    <>
      <div
        className="not-prose my-3 flex flex-wrap items-center gap-2"
        data-testid="message-sources"
      >
        <button
          type="button"
          onClick={() => openAt(undefined)}
          aria-haspopup="dialog"
          className="inline-flex min-h-8 items-center gap-2 rounded-full border border-border-light bg-surface-secondary px-3 py-1.5 text-xs font-medium text-text-secondary transition-colors hover:border-border-medium hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-text-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface-primary [@media(pointer:coarse)]:min-h-11"
        >
          <BookOpen size={14} aria-hidden="true" />
          <span>{title}</span>
          <span className="tabular-nums text-text-primary">{sources.length}</span>
        </button>
        {sources.slice(0, 3).map((source, index) => {
          const domain = getSourceDomain(source);
          if (!domain) {
            return null;
          }
          return (
            <button
              key={`${source.link ?? domain}-${index}`}
              type="button"
              onClick={() => openAt(index)}
              aria-label={`${title} ${index + 1}: ${domain}`}
              className="inline-flex min-h-8 max-w-[12rem] items-center gap-1.5 rounded-full border border-border-light bg-surface-primary px-2.5 py-1.5 text-xs text-text-secondary transition-colors hover:border-border-medium hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-text-primary [@media(pointer:coarse)]:min-h-11"
            >
              <span className="tabular-nums text-text-primary">{index + 1}</span>
              <span className="truncate">{domain}</span>
            </button>
          );
        })}
      </div>
      <SourceDrawer
        open={open}
        onOpenChange={setOpen}
        sources={sources}
        activeIndex={activeIndex}
        title={title}
      />
    </>
  );
}
