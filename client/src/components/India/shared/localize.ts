import type { TOptions } from 'i18next';
import type { TranslationKeys } from '~/hooks/useLocalize';

type Localize = (key: TranslationKeys, options?: TOptions) => string;

/** Resolve a locale key, falling back to English when the key is not translated yet. */
export function localizeOrFallback(
  localize: Localize,
  key: string,
  fallback: string,
  options?: TOptions,
): string {
  const value = localize(key as TranslationKeys, { defaultValue: fallback, ...options });
  return value == null || value === '' || value === key ? fallback : value;
}
