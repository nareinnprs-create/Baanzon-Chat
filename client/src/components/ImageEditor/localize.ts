import { useCallback } from 'react';
import type { TranslationKeys } from '~/hooks';
import { useLocalize } from '~/hooks';
import defaults from './i18n.json';

export type ImageEditorKey = keyof typeof defaults;

function interpolate(template: string, values?: Record<string, string | number>): string {
  if (!values) {
    return template;
  }
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(values, name) ? String(values[name]) : match,
  );
}

/**
 * Localizes Image Editor keys through useLocalize, falling back to the
 * component's i18n.json English copy until the keys are promoted into the
 * global locale bundle.
 */
export function useImageEditorLocalize(): (
  key: ImageEditorKey,
  values?: Record<string, string | number>,
) => string {
  const localize = useLocalize();
  return useCallback(
    (key: ImageEditorKey, values?: Record<string, string | number>) => {
      const translated = localize(key as TranslationKeys);
      const base = translated && translated !== key ? translated : defaults[key];
      return interpolate(base, values);
    },
    [localize],
  );
}

/** Non-hook variant for pure helpers that receive a translate function. */
export function imageEditorDefault(key: ImageEditorKey): string {
  return defaults[key];
}
