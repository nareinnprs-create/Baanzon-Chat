import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import type { CitationSourceItem } from './types';
import { useLocalize, type TranslationKeys } from '~/hooks';
import CitationCard from './CitationCard';

type SourceDrawerProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sources: CitationSourceItem[];
  /** Index to reveal when the drawer opens (e.g. the citation chip clicked). */
  activeIndex?: number;
  title?: string;
};

/** Slide-over panel listing every source behind a response. Reusable from chat
 *  and research surfaces: pass the normalized sources and control visibility. */
export default function SourceDrawer({
  open,
  onOpenChange,
  sources,
  activeIndex,
  title,
}: SourceDrawerProps) {
  const localize = useLocalize();
  const closeRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLOListElement>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onOpenChange(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, onOpenChange]);

  useEffect(() => {
    if (!open || activeIndex == null) {
      return;
    }
    const target = listRef.current?.querySelector<HTMLElement>(
      `[data-source-index="${activeIndex}"]`,
    );
    target?.scrollIntoView?.({ block: 'nearest' });
  }, [open, activeIndex]);

  if (!open) {
    return null;
  }

  const heading = title ?? localize('com_sources_title' as TranslationKeys);

  return (
    <div className="fixed inset-0 z-[1000] flex justify-end" data-testid="source-drawer">
      <div
        aria-hidden="true"
        onClick={() => onOpenChange(false)}
        className="absolute inset-0 bg-surface-overlay/60 backdrop-blur-sm"
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={heading}
        className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-border-medium bg-surface-primary shadow-xl"
      >
        <header className="flex items-center justify-between gap-2 border-b border-border-light px-4 py-3">
          <h2 className="min-w-0 truncate text-sm font-semibold text-text-primary">
            {heading}
            <span className="ml-1.5 font-normal tabular-nums text-text-secondary">
              · {sources.length}
            </span>
          </h2>
          <button
            ref={closeRef}
            type="button"
            onClick={() => onOpenChange(false)}
            aria-label={localize('com_ui_close')}
            className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-text-primary [@media(pointer:coarse)]:size-11"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </header>
        <div className="flex-1 overflow-y-auto p-4">
          {sources.length === 0 ? (
            <p className="text-sm text-text-secondary">{localize('com_ui_nothing_found')}</p>
          ) : (
            <ol ref={listRef} className="flex flex-col gap-2">
              {sources.map((source, index) => (
                <li
                  key={`${source.link ?? source.title ?? 'source'}-${index}`}
                  data-source-index={index}
                >
                  <CitationCard source={source} index={index} />
                </li>
              ))}
            </ol>
          )}
        </div>
      </aside>
    </div>
  );
}
