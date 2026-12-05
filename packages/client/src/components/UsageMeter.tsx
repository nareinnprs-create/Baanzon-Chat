import { SegmentedMeter } from './SegmentedMeter';
import { cn } from '~/utils';

export interface UsageMeterProps {
  /** What is being counted, e.g. "Images today". */
  label: string;
  used: number;
  /**
   * `null` means the account has no entitlement, which the product treats as
   * unlimited - so the count is shown without a bar rather than a full one.
   */
  limit: number | null;
  /** Rendered after both numbers, e.g. "images" or "MB". */
  unit?: string;
  className?: string;
}

/**
 * One usage row for every capped action (images, research runs, exports,
 * storage). The numbers carry the meaning; the bar is decorative, because a
 * percentage alone cannot tell a screen reader whether a cap is close.
 */
export default function UsageMeter({
  label,
  used,
  limit,
  unit,
  className,
}: UsageMeterProps): JSX.Element {
  const suffix = unit != null ? ` ${unit}` : '';
  const unlimited = limit == null;

  return (
    <div className={cn('flex flex-col gap-1', className)}>
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="text-text-secondary">{label}</span>
        <span className="font-medium text-text-primary">
          {unlimited ? `${used}${suffix}` : `${used} of ${limit}${suffix}`}
        </span>
      </div>
      {!unlimited && (
        <SegmentedMeter
          aria-hidden={true}
          // A zero allowance is still a rendered row; max must never be zero.
          max={Math.max(limit, 1)}
          segments={[{ id: 'used', value: used, slot: 1 }]}
        />
      )}
    </div>
  );
}
