import { useCallback } from 'react';
import type { TOptions } from 'i18next';
import type { TranslationKeys } from '~/hooks/useLocalize';
import useLocalize from '~/hooks/useLocalize';
import tasksI18n from './i18n.json';

export type TasksTranslationKey = keyof typeof tasksI18n;

/**
 * Feature-local localizer: strings live in `i18n.json` until promoted into the
 * shared locale bundles, and fall back to the staged English value meanwhile.
 */
export default function useTasksLocalize() {
  const localize = useLocalize();
  return useCallback(
    (key: TasksTranslationKey, options?: TOptions) =>
      localize(key as unknown as TranslationKeys, {
        defaultValue: tasksI18n[key],
        ...options,
      }),
    [localize],
  );
}
