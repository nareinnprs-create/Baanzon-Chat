import type { TModelSpec } from 'librechat-data-provider';
import { getSpecCapabilities } from '../capabilities';
import { useLocalize } from '~/hooks';

export default function SpecCapabilities({ spec }: { spec: TModelSpec }) {
  const localize = useLocalize();
  const capabilities = getSpecCapabilities(spec);
  if (capabilities.length === 0) {
    return null;
  }
  return (
    <div className="flex flex-wrap gap-1" data-testid="spec-capabilities">
      {capabilities.map((capability) => (
        <span
          key={capability.key}
          className="rounded bg-surface-secondary px-1.5 py-0.5 text-[10px] font-normal leading-4 text-text-secondary"
        >
          {localize(capability.labelKey)}
        </span>
      ))}
    </div>
  );
}
