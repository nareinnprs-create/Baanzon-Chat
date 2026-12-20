import { memo } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { getSourceDomain, type CitationSourceItem } from './types';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

type CitationCardProps = {
  source: CitationSourceItem;
  index: number;
  /** Compact variant omits the snippet (used in dense lists). */
  compact?: boolean;
  className?: string;
};

/** One citation source rendered as a scannable card. Used in the source drawer
 *  and available to research surfaces that render their own source lists. */
const CitationCard = memo(function CitationCard({
  source,
  index,
  compact = false,
  className,
}: CitationCardProps) {
  const localize = useLocalize();
  const domain = getSourceDomain(source);
  const title = source.title || domain || source.link || localize('com_citation_source');

  return (
    <article
      data-testid="citation-card"
      className={cn(
        'flex min-w-0 items-start gap-3 rounded-xl border border-border-light bg-surface-secondary p-3 text-left transition-colors hover:border-border-medium',
        className,
      )}
    >
      <span
        aria-hidden="true"
        className="flex size-6 shrink-0 items-center justify-center rounded-full bg-surface-tertiary text-xs font-medium tabular-nums text-text-secondary"
      >
        {index + 1}
      </span>
      <div className="min-w-0 flex-1">
        {source.link ? (
          <a
            href={source.link}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex max-w-full items-start gap-1 rounded text-sm font-medium text-text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-text-primary"
          >
            <span className="line-clamp-2 break-words">{title}</span>
            <ArrowUpRight
              className="mt-0.5 size-3.5 shrink-0 text-text-secondary"
              aria-hidden="true"
            />
          </a>
        ) : (
          <span className="line-clamp-2 break-words text-sm font-medium text-text-primary">
            {title}
          </span>
        )}
        {domain && domain !== title && (
          <div className="mt-0.5 truncate text-xs text-text-secondary">{domain}</div>
        )}
        {!compact && source.snippet && (
          <p className="mt-1.5 line-clamp-3 break-words text-xs leading-relaxed text-text-secondary">
            {source.snippet}
          </p>
        )}
      </div>
    </article>
  );
});

export default CitationCard;
