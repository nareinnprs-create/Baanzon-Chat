import React from 'react';
import { WrapText } from 'lucide-react';
import { TooltipAnchor } from '@librechat/client';
import { useLocalize, type TranslationKeys } from '~/hooks';
import cn from '~/utils/cn';

interface CodeWrapButtonProps {
  isWrapped: boolean;
  onToggle: () => void;
  tabIndex?: number;
  className?: string;
}

/** Toggles soft line wrapping for a code block. Labels fall back to English
 *  until the locale keys are added. */
export default function CodeWrapButton({
  isWrapped,
  onToggle,
  tabIndex,
  className,
}: CodeWrapButtonProps) {
  const localize = useLocalize();
  const fallback = isWrapped ? 'Disable line wrap' : 'Enable line wrap';
  const key = (
    isWrapped ? 'com_ui_code_wrap_disable' : 'com_ui_code_wrap_enable'
  ) as TranslationKeys;
  const localized = localize(key);
  const label = localized === key ? fallback : localized;

  return (
    <TooltipAnchor
      description={label}
      render={
        <button
          type="button"
          data-testid="code-wrap-toggle"
          onClick={onToggle}
          tabIndex={tabIndex}
          aria-label={label}
          aria-pressed={isWrapped}
          className={cn(
            'inline-flex select-none items-center justify-center rounded-lg p-1.5 text-text-secondary transition-all duration-200 ease-out',
            'hover:bg-surface-hover hover:text-text-primary',
            'focus-visible:outline focus-visible:outline-2 focus-visible:outline-border-heavy',
            '[@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:min-w-11',
            isWrapped && 'bg-surface-hover text-text-primary',
            className,
          )}
        >
          <WrapText size={18} aria-hidden="true" />
        </button>
      }
    />
  );
}
