import { useCallback } from 'react';
import type { TOptions } from 'i18next';
import type { TranslationKeys } from '~/hooks/useLocalize';
import i18nStrings from './i18n.json';
import { useLocalize } from '~/hooks';

export type ConnectorI18nKey = keyof typeof i18nStrings;

type Localize = (key: TranslationKeys, options?: TOptions) => string;

/**
 * Localizes a connector string through the app's i18n instance. New connector
 * keys live in `./i18n.json` and ride as `defaultValue` until promoted into the
 * shared locale files.
 */
export function localizeConnector(
  localize: Localize,
  key: ConnectorI18nKey,
  options?: TOptions,
): string {
  return localize(key as unknown as TranslationKeys, {
    defaultValue: i18nStrings[key],
    ...options,
  });
}

export function useConnectorLocalize(): (key: ConnectorI18nKey, options?: TOptions) => string {
  const localize = useLocalize();
  return useCallback(
    (key: ConnectorI18nKey, options?: TOptions) => localizeConnector(localize, key, options),
    [localize],
  );
}
