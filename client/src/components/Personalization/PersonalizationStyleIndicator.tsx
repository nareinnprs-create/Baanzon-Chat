import { useEffect } from 'react';
import { useAtom } from 'jotai';
import { Sparkles } from 'lucide-react';
import { Chip } from '@librechat/client';
import { isPersonalizationBuiltinStyleId } from 'librechat-data-provider';
import { indicatorLoadedAtom, indicatorProfileAtom } from './atoms';
import { useLocalize, type TranslationKeys } from '~/hooks';
import { getPersonalizationProfile } from './api';
import { STYLE_LABEL_KEYS } from './styleKeys';

export interface PersonalizationStyleIndicatorProps {
  /** Optional click handler, e.g. to open the personalization settings panel. */
  onClick?: () => void;
  className?: string;
}

/**
 * Compact composer chip showing the active response style. Renders nothing when
 * personalization is off, no style is selected, or the profile cannot be loaded.
 */
export default function PersonalizationStyleIndicator({
  onClick,
  className,
}: PersonalizationStyleIndicatorProps) {
  const localize = useLocalize();
  const [indicator, setIndicator] = useAtom(indicatorProfileAtom);
  const [loaded, setLoaded] = useAtom(indicatorLoadedAtom);

  useEffect(() => {
    if (loaded) {
      return;
    }
    let cancelled = false;
    getPersonalizationProfile()
      .then((data) => {
        if (cancelled) {
          return;
        }
        setIndicator({
          responseStyle: data.profile.responseStyle,
          customStyleId: data.profile.customStyleId,
          applyToNewChats: data.profile.applyToNewChats,
          customStyles: data.styles.custom,
        });
        setLoaded(true);
      })
      .catch(() => {
        if (!cancelled) {
          setLoaded(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [loaded, setIndicator, setLoaded]);

  if (!indicator || !indicator.applyToNewChats || indicator.responseStyle === 'default') {
    return null;
  }

  let styleLabel: string | null = null;
  if (isPersonalizationBuiltinStyleId(indicator.responseStyle)) {
    styleLabel = localize(STYLE_LABEL_KEYS[indicator.responseStyle] as TranslationKeys);
  } else if (indicator.responseStyle === 'custom' && indicator.customStyleId) {
    styleLabel =
      indicator.customStyles.find((style) => style.id === indicator.customStyleId)?.name ?? null;
  }

  if (!styleLabel) {
    return null;
  }

  const chip = (
    <Chip
      tone="info"
      size="sm"
      leading={<Sparkles className="size-3" aria-hidden="true" />}
      title={localize('com_ui_personalization_indicator_title', { style: styleLabel })}
    >
      {styleLabel}
    </Chip>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`inline-flex items-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-text-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface-primary ${className ?? ''}`}
        aria-label={localize('com_ui_personalization_indicator_label', { style: styleLabel })}
      >
        {chip}
      </button>
    );
  }

  return <span className={className}>{chip}</span>;
}
