import { cn } from '~/utils';

/**
 * Theme-aware Baanzon lockup. The emblem's outer shell uses `currentColor`
 * so it reads on both surfaces; the celadon ring and paper core are fixed
 * brand colours. Replaces the dark-only logo.svg on auth and marketing.
 */
export default function Wordmark({
  className,
  markOnly = false,
}: {
  className?: string;
  markOnly?: boolean;
}) {
  return (
    <span className={cn('inline-flex items-center gap-2.5 text-text-primary', className)}>
      <svg
        viewBox="40 65 260 250"
        className="h-7 w-7 shrink-0"
        role={markOnly ? 'img' : undefined}
        aria-label={markOnly ? 'Baanzon Chat' : undefined}
        aria-hidden={markOnly ? undefined : true}
      >
        <path
          d="M130 105 L190 105 Q208 105 218 122 L250 174 Q260 192 250 208 L218 260 Q208 277 190 277 L130 277 Q112 277 102 260 L70 208 Q60 192 70 174 L102 122 Q112 105 130 105 Z"
          fill="currentColor"
        />
        <path
          d="M140 137 L179 137 Q189 137 195 147 L217 181 Q223 192 217 202 L195 235 Q189 245 179 245 L140 245 Q130 245 124 235 L103 202 Q97 192 103 181 L124 147 Q130 137 140 137 Z"
          fill="#B7D6C3"
        />
        <rect x="133" y="136" width="52" height="110" rx="18" fill="#F0F0E9" />
      </svg>
      {!markOnly && (
        <span className="flex items-baseline gap-1.5 leading-none">
          <span className="text-[15px] font-semibold tracking-[0.16em]">BAANZON</span>
          <span className="text-[10px] font-medium tracking-[0.32em] text-text-secondary">
            CHAT
          </span>
        </span>
      )}
    </span>
  );
}
