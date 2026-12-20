import { useCallback } from 'react';
import type { TOptions } from 'i18next';
import type { TranslationKeys } from '~/hooks';
import { useLocalize } from '~/hooks';

/**
 * Localizes a composer string and falls back to the English copy while the
 * matching key is still pending in the shared locale files.
 */
export default function useComposerCopy() {
  const localize = useLocalize();
  return useCallback(
    (key: string, fallback: string, options?: TOptions) => {
      const value = localize(key as TranslationKeys, options);
      return value === key ? fallback : value;
    },
    [localize],
  );
}
