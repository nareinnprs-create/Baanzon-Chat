import type { EvalRunWithTrace } from './evalCompare';
import type { TranslationKeys } from '~/hooks';
import EvalComparePanel from './EvalComparePanel';
import { useEvalRuns } from '~/data-provider';
import { useLocalize } from '~/hooks';

/**
 * Standalone eval compare/regression page. Mount it from the router (see the
 * route snippet reported to the routing agent) without touching routes/index.tsx.
 */
export default function EvalComparePage() {
  const localize = useLocalize();
  const runs = useEvalRuns({ limit: 50 });
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 p-4">
      <h2 className="text-base font-semibold text-text-primary">
        {localize('com_ui_eval_compare' as TranslationKeys)}
      </h2>
      <EvalComparePanel runs={(runs.data?.runs ?? []) as unknown as EvalRunWithTrace[]} />
    </div>
  );
}
