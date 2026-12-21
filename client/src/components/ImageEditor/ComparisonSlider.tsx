import { useState } from 'react';
import { Slider } from '@librechat/client';
import { useImageEditorLocalize } from './localize';
import { cn } from '~/utils';

export interface ComparisonSliderProps {
  beforeUrl: string;
  afterUrl: string;
  beforeAlt?: string;
  afterAlt?: string;
  className?: string;
}

/** Before/after comparison with an accessible range control. */
export default function ComparisonSlider({
  beforeUrl,
  afterUrl,
  beforeAlt,
  afterAlt,
  className,
}: ComparisonSliderProps) {
  const l = useImageEditorLocalize();
  const [position, setPosition] = useState(50);

  return (
    <div className={cn('flex flex-col gap-2', className)}>
      <div className="relative overflow-hidden rounded-xl border border-border-light bg-surface-secondary">
        <img
          src={beforeUrl}
          alt={beforeAlt ?? l('com_ui_image_editor_before')}
          className="block max-h-[52vh] w-full object-contain"
          draggable={false}
        />
        <img
          src={afterUrl}
          alt={afterAlt ?? l('com_ui_image_editor_after')}
          className="absolute inset-0 block h-full w-full object-contain"
          style={{ clipPath: `inset(0 0 0 ${position}%)` }}
          draggable={false}
        />
        <span className="pointer-events-none absolute left-2 top-2 rounded-md bg-surface-primary/85 px-2 py-0.5 text-xs font-medium text-text-primary">
          {l('com_ui_image_editor_before')}
        </span>
        <span className="pointer-events-none absolute right-2 top-2 rounded-md bg-surface-primary/85 px-2 py-0.5 text-xs font-medium text-text-primary">
          {l('com_ui_image_editor_after')}
        </span>
      </div>
      <Slider
        aria-label={l('com_ui_image_editor_compare')}
        min={0}
        max={100}
        step={1}
        value={[position]}
        onValueChange={(values) => setPosition(values[0] ?? 50)}
      />
    </div>
  );
}
