import type { SearchResultData } from 'librechat-data-provider';

/** Normalized citation shape shared by the citation card, the source drawer
 *  and the inline source chips. */
export type CitationSourceItem = {
  title?: string;
  link?: string;
  attribution?: string;
  snippet?: string;
  imageUrl?: string;
};

export type SearchResultsMap = { [key: string]: SearchResultData } | undefined | null;

/** Flattens a turn-keyed `searchResults` map into a de-duplicated source list,
 *  preserving the order the provider returned them in. */
export function flattenSearchResults(searchResults: SearchResultsMap): CitationSourceItem[] {
  if (!searchResults) {
    return [];
  }
  const sources: CitationSourceItem[] = [];
  const seen = new Set<string>();
  const push = (source: Partial<CitationSourceItem> | undefined | null) => {
    if (!source) {
      return;
    }
    const link = typeof source.link === 'string' ? source.link.trim() : '';
    const title = typeof source.title === 'string' ? source.title.trim() : '';
    if (!link && !title) {
      return;
    }
    const key = (link || title).toLowerCase();
    if (seen.has(key)) {
      return;
    }
    seen.add(key);
    sources.push({
      title: title || undefined,
      link: link || undefined,
      attribution:
        typeof source.attribution === 'string' ? source.attribution.trim() || undefined : undefined,
      snippet: typeof source.snippet === 'string' ? source.snippet.trim() || undefined : undefined,
      imageUrl:
        typeof source.imageUrl === 'string' ? source.imageUrl.trim() || undefined : undefined,
    });
  };

  for (const turn of Object.values(searchResults)) {
    if (!turn || typeof turn !== 'object') {
      continue;
    }
    for (const item of turn.organic ?? []) {
      push(item);
    }
    for (const item of turn.topStories ?? []) {
      push(item);
    }
    for (const item of turn.news ?? []) {
      push(item);
    }
    for (const item of turn.references ?? []) {
      push(item);
    }
    if (sources.length >= 20) {
      break;
    }
  }

  return sources.slice(0, 20);
}

export function getSourceDomain(source: CitationSourceItem): string {
  if (source.link) {
    try {
      return new URL(source.link).hostname.replace(/^www\./, '');
    } catch {
      // Fall through to the attribution or raw link.
    }
  }
  return source.attribution || source.link || '';
}
