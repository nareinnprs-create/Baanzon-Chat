import { useId } from 'react';
import { ArrowDown, ArrowUp, ListChecks, Plus, Trash2 } from 'lucide-react';
import { Alert, Button, EmptyState, FieldMessage, Input, Textarea } from '@librechat/client';
import type { ResearchPlan, ResearchScope } from './types';
import { DEFAULT_RESEARCH_SCOPE } from './types';
import { localizeDeepResearch } from './labels';
import useLocalize from '~/hooks/useLocalize';
import SetupFields from './SetupFields';
import cn from '~/utils/cn';

export type PlanEditorProps = {
  plan: ResearchPlan;
  disabled?: boolean;
  templateId?: string;
  scope?: ResearchScope;
  onTopicChange?: (topic: string) => void;
  onTemplateChange?: (templateId: string) => void;
  onScopeChange?: (scope: ResearchScope) => void;
  onAddStep: () => void;
  onRemoveStep: (stepId: string) => void;
  onRenameStep: (stepId: string, title: string) => void;
  onQueryChange?: (stepId: string, query: string) => void;
  onMoveStep: (stepId: string, direction: 'up' | 'down') => void;
};

/** Ids of steps whose title is blank, in order. */
export function findEmptyStepIds(plan: ResearchPlan): string[] {
  return plan.steps.filter((step) => step.title.trim().length === 0).map((step) => step.id);
}

/** A plan is runnable only when it has steps and every step has a title. */
export function isPlanValid(plan: ResearchPlan): boolean {
  return plan.steps.length > 0 && findEmptyStepIds(plan).length === 0;
}

/**
 * Editable list of research steps: add, remove, reorder, rename and edit the
 * query, with template/scope controls and a validation summary. Purely
 * presentational — the plan and the edit callbacks are supplied by the view,
 * which owns the reducer.
 */
export default function PlanEditor({
  plan,
  disabled = false,
  templateId = 'market',
  scope = DEFAULT_RESEARCH_SCOPE,
  onTopicChange,
  onTemplateChange,
  onScopeChange,
  onAddStep,
  onRemoveStep,
  onRenameStep,
  onQueryChange,
  onMoveStep,
}: PlanEditorProps) {
  const localize = useLocalize();
  const baseId = useId();
  const emptyStepIds = findEmptyStepIds(plan);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 rounded-xl border border-border-light bg-surface-secondary p-4">
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${baseId}-topic`} className="text-sm font-medium text-text-primary">
            {localizeDeepResearch(localize, 'planTopicLabel')}
          </label>
          <Input
            id={`${baseId}-topic`}
            value={plan.topic}
            disabled={disabled}
            onChange={(event) => onTopicChange?.(event.target.value)}
          />
        </div>
        <SetupFields
          templateId={templateId}
          scope={scope}
          disabled={disabled}
          onTemplateChange={onTemplateChange}
          onScopeChange={onScopeChange}
        />
      </div>

      {plan.steps.length === 0 ? (
        <EmptyState
          icon={ListChecks}
          title={localizeDeepResearch(localize, 'planEmptyTitle')}
          description={localizeDeepResearch(localize, 'planEmptyDescription')}
          action={
            <Button type="button" variant="outline" size="sm" onClick={onAddStep}>
              <Plus className="size-4" aria-hidden="true" />
              {localizeDeepResearch(localize, 'addStep')}
            </Button>
          }
        />
      ) : (
        <>
          {emptyStepIds.length > 0 ? (
            <Alert variant="warning" role="status" data-testid="deep-research-plan-validation">
              <div className="flex flex-col gap-0.5">
                <span className="text-sm font-medium">
                  {localizeDeepResearch(localize, 'planInvalid')}
                </span>
                <span className="text-xs">
                  {localizeDeepResearch(localize, 'validationSummary', {
                    count: emptyStepIds.length,
                  })}
                </span>
              </div>
            </Alert>
          ) : null}

          <ol
            aria-label={localizeDeepResearch(localize, 'planHeading')}
            className="flex list-none flex-col gap-3 p-0"
          >
            {plan.steps.map((step, index) => {
              const isEmpty = emptyStepIds.includes(step.id);
              const inputId = `${baseId}-step-${step.id}`;
              const queryId = `${baseId}-query-${step.id}`;
              const messageId = `${inputId}-message`;
              const isFirst = index === 0;
              const isLast = index === plan.steps.length - 1;
              return (
                <li
                  key={step.id}
                  data-testid={`deep-research-plan-step-${step.id}`}
                  className="flex flex-col gap-3 rounded-xl border border-border-light bg-surface-primary p-3 sm:p-4"
                >
                  <div className="flex items-start gap-3">
                    <span
                      className="mt-1 flex size-7 shrink-0 items-center justify-center rounded-full border border-border-light bg-surface-secondary text-xs font-semibold tabular-nums text-text-secondary"
                      aria-hidden="true"
                    >
                      {index + 1}
                    </span>
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <label htmlFor={inputId} className="sr-only">
                        {`${localizeDeepResearch(localize, 'stepTitleLabel')} ${index + 1}`}
                      </label>
                      <Input
                        id={inputId}
                        value={step.title}
                        disabled={disabled}
                        placeholder={localizeDeepResearch(localize, 'stepTitlePlaceholder')}
                        aria-invalid={isEmpty || undefined}
                        aria-describedby={isEmpty ? messageId : undefined}
                        onChange={(event) => onRenameStep(step.id, event.target.value)}
                      />
                      <FieldMessage
                        id={messageId}
                        message={
                          isEmpty ? localizeDeepResearch(localize, 'stepTitleRequired') : null
                        }
                      />
                    </div>
                  </div>

                  <div className="flex flex-col gap-1 pl-0 sm:pl-10">
                    <label htmlFor={queryId} className="sr-only">
                      {`${localizeDeepResearch(localize, 'stepQueryLabel')} ${index + 1}`}
                    </label>
                    <Textarea
                      id={queryId}
                      value={step.query}
                      rows={2}
                      disabled={disabled}
                      placeholder={localizeDeepResearch(localize, 'stepQueryPlaceholder')}
                      className="min-h-16"
                      onChange={(event) => onQueryChange?.(step.id, event.target.value)}
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-1 sm:pl-10">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={localizeDeepResearch(localize, 'moveStepUp')}
                      disabled={disabled || isFirst}
                      onClick={() => onMoveStep(step.id, 'up')}
                    >
                      <ArrowUp className="size-4" aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={localizeDeepResearch(localize, 'moveStepDown')}
                      disabled={disabled || isLast}
                      onClick={() => onMoveStep(step.id, 'down')}
                    >
                      <ArrowDown className="size-4" aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={localizeDeepResearch(localize, 'removeStep')}
                      disabled={disabled}
                      onClick={() => onRemoveStep(step.id)}
                      className={cn('text-text-secondary hover:text-status-error')}
                    >
                      <Trash2 className="size-4" aria-hidden="true" />
                    </Button>
                  </div>
                </li>
              );
            })}
          </ol>

          <div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onAddStep}
              disabled={disabled}
            >
              <Plus className="size-4" aria-hidden="true" />
              {localizeDeepResearch(localize, 'addStep')}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
