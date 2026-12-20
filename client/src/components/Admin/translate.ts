import type { TranslationKeys } from '~/hooks';

/**
 * Localize a key that is pending addition to the English catalog without
 * widening the generated TranslationKeys union.
 */
export function localizeKey(localize: (key: TranslationKeys) => string, key: string): string {
  return localize(key as TranslationKeys);
}
