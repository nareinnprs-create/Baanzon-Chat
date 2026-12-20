import { useId } from 'react';
import type { TranslationKeys } from '~/hooks/useLocalize';
import type { ResearchScope } from './types';
import {
  RESEARCH_SCOPE_DATE_LABEL_KEYS,
  RESEARCH_SCOPE_DEPTH_LABEL_KEYS,
  RESEARCH_SCOPE_LANGUAGE_LABEL_KEYS,
  RESEARCH_SCOPE_REGION_LABEL_KEYS,
  RESEARCH_TEMPLATE_IDS,
  RESEARCH_TEMPLATE_LABEL_KEYS,
} from './labels';
import useLocalize from '~/hooks/useLocalize';

export type SetupFieldsProps = {
  templateId: string;
  scope: ResearchScope;
  disabled?: boolean;
  onTemplateChange?: (templateId: string) => void;
  onScopeChange?: (scope: ResearchScope) => void;
};

const selectClass =
  'h-9 w-full rounded-lg border border-border-light bg-surface-primary px-3 text-sm text-text-primary disabled:cursor-not-allowed disabled:opacity-50';

const SCOPE_FIELDS: Array<{
  key: keyof ResearchScope;
  labelKey: TranslationKeys;
  labelMap: Record<string, TranslationKeys>;
  options: string[];
  testId: string;
}> = [
  {
    key: 'region',
    labelKey: 'com_ui_deep_research_scope_region',
    labelMap: RESEARCH_SCOPE_REGION_LABEL_KEYS,
    options: ['global', 'IN', 'US', 'EU'],
    testId: 'deep-research-scope-region',
  },
  {
    key: 'dateRange',
    labelKey: 'com_ui_deep_research_scope_date',
    labelMap: RESEARCH_SCOPE_DATE_LABEL_KEYS,
    options: ['any', 'year', 'month'],
    testId: 'deep-research-scope-date',
  },
  {
    key: 'depth',
    labelKey: 'com_ui_deep_research_scope_depth',
    labelMap: RESEARCH_SCOPE_DEPTH_LABEL_KEYS,
    options: ['quick', 'standard', 'deep'],
    testId: 'deep-research-scope-depth',
  },
  {
    key: 'language',
    labelKey: 'com_ui_deep_research_scope_language',
    labelMap: RESEARCH_SCOPE_LANGUAGE_LABEL_KEYS,
    options: ['en', 'hi'],
    testId: 'deep-research-scope-language',
  },
];

/**
 * Template and scope controls shared by the topic form and the plan editor.
 * Purely presentational: the view owns the selected values and sends them to
 * the executor when a plan is generated or regenerated.
 */
export default function SetupFields({
  templateId,
  scope,
  disabled = false,
  onTemplateChange,
  onScopeChange,
}: SetupFieldsProps) {
  const localize = useLocalize();
  const baseId = useId();
  const templateFieldId = `${baseId}-template`;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <label htmlFor={templateFieldId} className="text-sm font-medium text-text-primary">
          {localize('com_ui_deep_research_template')}
        </label>
        <select
          id={templateFieldId}
          value={templateId}
          disabled={disabled}
          onChange={(event) => onTemplateChange?.(event.target.value)}
          className={selectClass}
          data-testid="deep-research-template"
        >
          {RESEARCH_TEMPLATE_IDS.map((id) => (
            <option key={id} value={id}>
              {localize(RESEARCH_TEMPLATE_LABEL_KEYS[id])}
            </option>
          ))}
        </select>
      </div>

      <fieldset className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <legend className="mb-1 text-sm font-medium text-text-primary">
          {localize('com_ui_deep_research_scope')}
        </legend>
        {SCOPE_FIELDS.map((field) => {
          const fieldId = `${baseId}-scope-${field.key}`;
          return (
            <label
              key={field.key}
              htmlFor={fieldId}
              className="flex flex-col gap-1 text-xs text-text-secondary"
            >
              {localize(field.labelKey)}
              <select
                id={fieldId}
                value={scope[field.key]}
                disabled={disabled}
                onChange={(event) =>
                  onScopeChange?.({ ...scope, [field.key]: event.target.value } as ResearchScope)
                }
                className={selectClass}
                data-testid={field.testId}
              >
                {field.options.map((option) => (
                  <option key={option} value={option}>
                    {localize(field.labelMap[option] as TranslationKeys)}
                  </option>
                ))}
              </select>
            </label>
          );
        })}
      </fieldset>
    </div>
  );
}
