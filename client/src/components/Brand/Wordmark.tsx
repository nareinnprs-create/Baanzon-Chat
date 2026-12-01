import { cn } from '~/utils';

/**
 * Theme-aware Baanzon lockup.
 *
 * The mark is the supplied 3D emblem render (`assets/brand-mark.png`, 112px for
 * a 28px slot), not a vector approximation: the brand kit forbids redrawing it,
 * and a simplified SVG derivative reads as a different logo. It needs no
 * light/dark variant at this size - the graphite shell and emerald ribbon carry
 * on both surfaces, and the opaque loop hole reads as a highlight rather than a
 * hole. The wordmark stays live text so it is crisp, selectable and localizable.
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
      <img
        src="/assets/brand-mark.png"
        alt={markOnly ? 'Baanzon Chat' : ''}
        aria-hidden={markOnly ? undefined : true}
        className="h-7 w-7 shrink-0"
        width={28}
        height={28}
        decoding="async"
      />
      {!markOnly && (
        <span className="flex items-baseline gap-1.5 leading-none">
          <span className="text-[15px] font-semibold tracking-[0.16em]">BAANZON</span>{' '}
          <span className="text-[10px] font-medium tracking-[0.32em] text-text-secondary">
            CHAT
          </span>
        </span>
      )}
    </span>
  );
}
