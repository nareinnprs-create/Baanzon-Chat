import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import type { TOptions } from 'i18next';
import messages from './i18n.json';

export type CollabMessageKey = keyof typeof messages;
export type CollabLocalize = (key: CollabMessageKey, options?: TOptions) => string;

/**
 * Localizes a Collaboration label from the feature's own key registry. The
 * keys are also carried in `./i18n.json` so they can be promoted to the shared
 * locale bundles without touching component code; until then the JSON copy is
 * the English fallback.
 */
export function useCollabLocalize(): CollabLocalize {
  const { t } = useTranslation();
  const translate = t as unknown as (key: string, options?: TOptions) => string;
  return useCallback(
    (key: CollabMessageKey, options?: TOptions) => {
      const fallback = messages[key];
      return translate(key, { defaultValue: fallback, ...options }) || fallback;
    },
    [translate],
  );
}
