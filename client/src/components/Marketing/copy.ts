import type { TranslationKeys } from '~/hooks';

/** Localize a public-page string, falling back to English until the key ships. */
export function localizeMarketing(
  localize: (key: TranslationKeys) => string,
  key: string,
  fallback: string,
): string {
  const value = localize(key as TranslationKeys);
  return value === key ? fallback : value;
}
