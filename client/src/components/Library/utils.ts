import type { LocalizeFunction } from '~/common';

/** Shared count copy for every Library tab; singular uses the existing one-result key. */
export function formatResultCount(localize: LocalizeFunction, count: number): string {
  return localize(count === 1 ? 'com_ui_search_result_count' : 'com_ui_search_results_count', {
    count,
  });
}
