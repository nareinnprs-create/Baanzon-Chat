import { useState } from 'react';
import { useAtomValue, useSetAtom } from 'jotai';
import { Button, EmptyState, Input, Label, Textarea } from '@librechat/client';
import {
  ChevronDown,
  ChevronUp,
  CircleAlert,
  Clock,
  GitBranch,
  Globe,
  LayoutTemplate,
  Plus,
  Puzzle,
  Repeat,
  ShieldCheck,
  Trash2,
  Wrench,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ChangeEvent } from 'react';
import type {
  WorkflowDraft,
  WorkflowStep,
  WorkflowStepType,
  WorkflowToolDefinition,
  WorkflowToolPatch,
} from './types';
import type {
  WorkflowAction,
  WorkflowStepIssue,
  WorkflowToolIssue,
  WorkflowToolText,
} from './state';
import type { WorkflowTemplate } from './templates';
import {
  dispatchWorkflowAtom,
  workflowDraftAtom,
  workflowNameValidAtom,
  workflowReadyAtom,
} from './atoms';
import { createDraftState, parseInputText, toWorkflowDraft } from './state';
import { WORKFLOW_LABELS as L, formatLabel } from './labels';
import { WORKFLOW_TEMPLATES } from './templates';
import { cn } from '~/utils';

/**
 * Defines and edits a workflow: name, description and the ordered step list.
 * Steps render as a connected timeline of cards; selecting a card opens its
 * inspector. Every field is validated inline through the reducer, so the same
 * issues gate the save and run actions here and the run button in
 * {@link WorkflowRunPanel}.
 */

export interface WorkflowEditorProps {
  className?: string;
  /** Called with the validated document when the user saves. */
  onSave?: (workflow: WorkflowDraft) => void;
  /** Called with the validated document when the user runs it. */
  onRun?: (workflow: WorkflowDraft) => void;
  /** Renders the editor's own save/run row. `false` when a shell header owns them. */
  showActions?: boolean;
}

const STEP_TYPE_OPTIONS: ReadonlyArray<{ value: WorkflowStepType; label: string }> = [
  { value: 'transform', label: L.stepTypeTransform },
  { value: 'http', label: L.stepTypeHttp },
  { value: 'tool', label: L.stepTypeTool },
  { value: 'branch', label: L.stepTypeBranch },
  { value: 'delay', label: L.stepTypeDelay },
  { value: 'approval', label: L.stepTypeApproval },
  { value: 'custom', label: L.stepTypeCustom },
];

const STEP_TYPE_ICONS: Record<WorkflowStepType, LucideIcon> = {
  transform: Repeat,
  http: Globe,
  tool: Wrench,
  branch: GitBranch,
  delay: Clock,
  approval: ShieldCheck,
  custom: Puzzle,
};

const STEP_TYPE_LABELS: Record<WorkflowStepType, string> = {
  transform: L.stepTypeTransform,
  http: L.stepTypeHttp,
  tool: L.stepTypeTool,
  branch: L.stepTypeBranch,
  delay: L.stepTypeDelay,
  approval: L.stepTypeApproval,
  custom: L.stepTypeCustom,
};

const INPUT_PLACEHOLDERS: Record<WorkflowStepType, string> = {
  transform: L.inputPlaceholderTransform,
  http: L.inputPlaceholderHttp,
  tool: L.inputPlaceholderTool,
  branch: L.inputPlaceholderBranch,
  delay: L.inputPlaceholderDelay,
  approval: L.inputPlaceholderApproval,
  custom: L.inputPlaceholderCustom,
};

const BUILT_IN_TOOLS = [
  'calculator',
  'http_request',
  'json_extract',
  'date_format',
  'template',
] as const;

const BUILT_IN_CUSTOM_HANDLERS = ['template'] as const;

const TOOL_METHOD_OPTIONS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'] as const;

const ISSUE_MESSAGES: Record<WorkflowStepIssue['code'], string> = {
  stepIdRequired: L.stepIdRequired,
  stepIdUniqueError: L.stepIdUniqueError,
  stepTypeMissingError: L.stepTypeMissingError,
  branchNeedsEdgesError: L.branchNeedsEdgesError,
  delayNeedsValueError: L.delayNeedsValueError,
  stepInputInvalidJson: L.stepInputInvalidJson,
};

const TOOL_ISSUE_MESSAGES: Record<WorkflowToolIssue['code'], string> = {
  toolNameRequired: L.toolNameRequired,
  toolNameUnique: L.toolNameUniqueError,
  toolUrlInvalid: L.toolUrlInvalid,
  toolHeadersInvalidJson: L.toolHeadersInvalidJson,
  toolBodyInvalidJson: L.toolBodyInvalidJson,
};

function fieldIssue(
  issues: WorkflowStepIssue[],
  stepId: string,
  field: WorkflowStepIssue['field'],
): WorkflowStepIssue | undefined {
  return issues.find((issue) => issue.stepId === stepId && issue.field === field);
}

function parsePositive(value: string): number | undefined {
  if (value.trim() === '') {
    return undefined;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function parseNonNegative(value: string): number | undefined {
  if (value.trim() === '') {
    return undefined;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

function stepLabel(step: WorkflowStep, index: number): string {
  return `${L.stepHeader} ${index + 1} (${step.name?.trim() || step.id || '—'})`;
}

function TypeBadge({ type, withIcon = false }: { type: WorkflowStepType; withIcon?: boolean }) {
  const Icon = STEP_TYPE_ICONS[type] ?? Puzzle;
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-border-light bg-surface-secondary px-2 py-0.5 text-xs text-text-secondary">
      {withIcon ? <Icon className="size-3" aria-hidden="true" /> : null}
      {STEP_TYPE_LABELS[type] ?? type}
    </span>
  );
}

interface FieldMessageProps {
  id: string;
  issue: WorkflowStepIssue | undefined;
}

function FieldMessage({ id, issue }: FieldMessageProps) {
  if (issue == null) {
    return null;
  }
  return (
    <p id={id} className="text-xs text-status-error">
      {ISSUE_MESSAGES[issue.code]}
    </p>
  );
}

function ToolFieldMessage({ id, issue }: { id: string; issue: WorkflowToolIssue | undefined }) {
  if (issue == null) {
    return null;
  }
  return (
    <p id={id} className="text-xs text-status-error">
      {TOOL_ISSUE_MESSAGES[issue.code]}
    </p>
  );
}

function toolFieldIssue(
  issues: WorkflowToolIssue[],
  toolIndex: number,
  field: WorkflowToolIssue['field'],
): WorkflowToolIssue | undefined {
  return issues.find((issue) => issue.toolIndex === toolIndex && issue.field === field);
}

interface ToolFieldsProps {
  tool: WorkflowToolDefinition;
  index: number;
  text: WorkflowToolText | undefined;
  issues: WorkflowToolIssue[];
  dispatch: (action: WorkflowAction) => void;
}

function ToolFields({ tool, index, text, issues, dispatch }: ToolFieldsProps) {
  const idPrefix = `workflow-tool-${index}`;
  const nameIssue = toolFieldIssue(issues, index, 'name');
  const urlIssue = toolFieldIssue(issues, index, 'url');
  const headersIssue = toolFieldIssue(issues, index, 'headers');
  const bodyIssue = toolFieldIssue(issues, index, 'body');
  const httpTool = tool.type === 'http' ? tool : undefined;

  const patch = (value: WorkflowToolPatch) =>
    dispatch({ type: 'update_tool', index, patch: value });

  return (
    <fieldset
      data-testid="workflow-tool"
      className="flex flex-col gap-3 rounded-lg border border-border-light p-3"
    >
      <div className="flex items-center justify-between gap-2">
        <legend className="px-1 text-sm font-medium text-text-primary">
          {`${L.toolHeader} ${index + 1}`}
        </legend>
        <Button
          type="button"
          size="icon-sm"
          variant="outline"
          aria-label={L.removeTool}
          onClick={() => dispatch({ type: 'remove_tool', index })}
        >
          <Trash2 className="size-4" aria-hidden="true" />
        </Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <Label htmlFor={`${idPrefix}-name`}>{L.toolNameLabel}</Label>
          <Input
            id={`${idPrefix}-name`}
            value={tool.name}
            placeholder={L.toolNamePlaceholder}
            aria-invalid={nameIssue != null}
            aria-describedby={nameIssue != null ? `${idPrefix}-name-error` : undefined}
            onChange={(event) => patch({ name: event.target.value })}
          />
          <ToolFieldMessage id={`${idPrefix}-name-error`} issue={nameIssue} />
        </div>

        <div className="flex flex-col gap-1">
          <Label htmlFor={`${idPrefix}-method`}>{L.toolMethodLabel}</Label>
          <select
            id={`${idPrefix}-method`}
            value={httpTool?.method ?? 'GET'}
            disabled={httpTool == null}
            className="h-9 w-full rounded-lg border border-border-medium bg-transparent px-3 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
            onChange={(event) => patch({ method: event.target.value })}
          >
            {TOOL_METHOD_OPTIONS.map((method) => (
              <option key={method} value={method}>
                {method}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="flex flex-col gap-1">
        <Label htmlFor={`${idPrefix}-url`}>{L.toolUrlLabel}</Label>
        <Input
          id={`${idPrefix}-url`}
          value={httpTool?.url ?? ''}
          placeholder={L.toolUrlPlaceholder}
          disabled={httpTool == null}
          aria-invalid={urlIssue != null}
          aria-describedby={urlIssue != null ? `${idPrefix}-url-error` : undefined}
          onChange={(event) => patch({ url: event.target.value })}
        />
        <ToolFieldMessage id={`${idPrefix}-url-error`} issue={urlIssue} />
      </div>

      <div className="flex flex-col gap-1">
        <Label htmlFor={`${idPrefix}-headers`}>{L.toolHeadersLabel}</Label>
        <Textarea
          id={`${idPrefix}-headers`}
          value={text?.headers ?? ''}
          placeholder={L.toolHeadersPlaceholder}
          aria-invalid={headersIssue != null}
          aria-describedby={headersIssue != null ? `${idPrefix}-headers-error` : undefined}
          onChange={(event) =>
            dispatch({
              type: 'update_tool_text',
              index,
              field: 'headers',
              text: event.target.value,
            })
          }
        />
        <ToolFieldMessage id={`${idPrefix}-headers-error`} issue={headersIssue} />
      </div>

      <div className="flex flex-col gap-1">
        <Label htmlFor={`${idPrefix}-body`}>{L.toolBodyLabel}</Label>
        <Textarea
          id={`${idPrefix}-body`}
          value={text?.body ?? ''}
          placeholder={L.toolBodyPlaceholder}
          aria-invalid={bodyIssue != null}
          aria-describedby={bodyIssue != null ? `${idPrefix}-body-error` : undefined}
          onChange={(event) =>
            dispatch({
              type: 'update_tool_text',
              index,
              field: 'body',
              text: event.target.value,
            })
          }
        />
        <ToolFieldMessage id={`${idPrefix}-body-error`} issue={bodyIssue} />
      </div>
    </fieldset>
  );
}

interface StepInspectorProps {
  step: WorkflowStep;
  index: number;
  inputText: string;
  issues: WorkflowStepIssue[];
  toolNames: string[];
  dispatch: (action: WorkflowAction) => void;
}

function StepInspector({
  step,
  index,
  inputText,
  issues,
  toolNames,
  dispatch,
}: StepInspectorProps) {
  const idPrefix = `workflow-step-${index}`;
  const idIssue = fieldIssue(issues, step.id, 'id');
  const typeIssue = fieldIssue(issues, step.id, 'type');
  const inputIssue = fieldIssue(issues, step.id, 'input');
  const onTrueIssue = fieldIssue(issues, step.id, 'onTrue');
  const onFalseIssue = fieldIssue(issues, step.id, 'onFalse');
  const delayIssue = fieldIssue(issues, step.id, 'delayMs');
  const retry = step.retry;
  const inputHintId = `${idPrefix}-input-hint`;
  const inputDescribedBy =
    [inputIssue != null ? `${idPrefix}-input-error` : null, inputHintId]
      .filter(Boolean)
      .join(' ') || undefined;

  const patch = (value: Partial<WorkflowStep>) =>
    dispatch({ type: 'update_step', stepId: step.id, patch: value });

  const setOptionalString = (key: 'next' | 'onTrue' | 'onFalse') => (value: string) => {
    const next = value.trim() === '' ? undefined : value;
    if (key === 'next') {
      patch({ next });
      return;
    }
    if (key === 'onTrue') {
      patch({ onTrue: next });
      return;
    }
    patch({ onFalse: next });
  };

  const onRetryAttempts = (event: ChangeEvent<HTMLInputElement>) => {
    const maxAttempts = parsePositive(event.target.value);
    if (maxAttempts == null) {
      patch({ retry: undefined });
      return;
    }
    patch({
      retry: {
        maxAttempts,
        backoffMs: retry?.backoffMs ?? 0,
        ...(retry?.backoffMultiplier != null ? { backoffMultiplier: retry.backoffMultiplier } : {}),
        ...(retry?.maxBackoffMs != null ? { maxBackoffMs: retry.maxBackoffMs } : {}),
      },
    });
  };

  const onRetryBackoff = (event: ChangeEvent<HTMLInputElement>) => {
    const backoffMs = parseNonNegative(event.target.value) ?? 0;
    patch({
      retry: {
        maxAttempts: retry?.maxAttempts ?? 1,
        backoffMs,
        ...(retry?.backoffMultiplier != null ? { backoffMultiplier: retry.backoffMultiplier } : {}),
        ...(retry?.maxBackoffMs != null ? { maxBackoffMs: retry.maxBackoffMs } : {}),
      },
    });
  };

  const parsedInput = parseInputText(inputText) ?? {};
  const handlerField = step.type === 'tool' ? 'name' : 'handler';
  const handlerValue =
    typeof parsedInput[handlerField] === 'string' ? (parsedInput[handlerField] as string) : '';
  const setHandler = (value: string) => {
    const nextInput = { ...parsedInput, [handlerField]: value };
    dispatch({
      type: 'update_step_input_text',
      stepId: step.id,
      text: JSON.stringify(nextInput, null, 2),
    });
  };

  return (
    <section
      aria-label={L.stepInspectorHeading}
      data-testid="workflow-step-inspector"
      className="flex min-w-0 flex-col gap-3 rounded-xl border border-border-light bg-surface-primary p-3 sm:p-4"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-semibold text-text-primary">
          {`${L.stepHeader} ${index + 1}`}
        </h4>
        <TypeBadge type={step.type} withIcon />
      </header>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <Label htmlFor={`${idPrefix}-id`}>{L.stepIdLabel}</Label>
          <Input
            id={`${idPrefix}-id`}
            value={step.id}
            placeholder={L.stepIdPlaceholder}
            aria-invalid={idIssue != null}
            aria-describedby={idIssue != null ? `${idPrefix}-id-error` : undefined}
            onChange={(event) => patch({ id: event.target.value })}
          />
          <FieldMessage id={`${idPrefix}-id-error`} issue={idIssue} />
        </div>

        <div className="flex flex-col gap-1">
          <Label htmlFor={`${idPrefix}-type`}>{L.stepTypeLabel}</Label>
          <select
            id={`${idPrefix}-type`}
            value={step.type}
            aria-invalid={typeIssue != null}
            aria-describedby={typeIssue != null ? `${idPrefix}-type-error` : undefined}
            className="h-9 w-full rounded-lg border border-border-medium bg-transparent px-3 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
            onChange={(event) => patch({ type: event.target.value as WorkflowStepType })}
          >
            {STEP_TYPE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <FieldMessage id={`${idPrefix}-type-error`} issue={typeIssue} />
        </div>
      </div>

      <div className="flex flex-col gap-1">
        <Label htmlFor={`${idPrefix}-name`}>{L.stepNameLabel}</Label>
        <Input
          id={`${idPrefix}-name`}
          value={step.name ?? ''}
          placeholder={L.stepNamePlaceholder}
          onChange={(event) => patch({ name: event.target.value })}
        />
      </div>

      {step.type === 'tool' || step.type === 'custom' ? (
        <div className="flex flex-col gap-1">
          <Label htmlFor={`${idPrefix}-handler`}>
            {step.type === 'tool' ? L.stepToolNameLabel : L.stepCustomHandlerLabel}
          </Label>
          <Input
            id={`${idPrefix}-handler`}
            list={`${idPrefix}-handler-options`}
            value={handlerValue}
            placeholder={
              step.type === 'tool' ? L.stepToolNamePlaceholder : L.stepCustomHandlerPlaceholder
            }
            onChange={(event) => setHandler(event.target.value)}
          />
          <datalist id={`${idPrefix}-handler-options`}>
            {(step.type === 'tool'
              ? Array.from(new Set([...BUILT_IN_TOOLS, ...toolNames]))
              : BUILT_IN_CUSTOM_HANDLERS
            ).map((option) => (
              <option key={option} value={option} />
            ))}
          </datalist>
          <p className="text-xs text-text-secondary">
            {step.type === 'tool' ? L.stepToolInputHint : L.stepCustomInputHint}
          </p>
        </div>
      ) : null}

      <div className="flex flex-col gap-1">
        <Label htmlFor={`${idPrefix}-input`}>{L.stepInputLabel}</Label>
        <Textarea
          id={`${idPrefix}-input`}
          value={inputText}
          placeholder={INPUT_PLACEHOLDERS[step.type] ?? L.stepInputPlaceholder}
          aria-invalid={inputIssue != null}
          aria-describedby={inputDescribedBy}
          onChange={(event) =>
            dispatch({ type: 'update_step_input_text', stepId: step.id, text: event.target.value })
          }
        />
        <p id={inputHintId} className="text-xs text-text-secondary">
          {L.stepInputAdvancedHint}
        </p>
        <FieldMessage id={`${idPrefix}-input-error`} issue={inputIssue} />
      </div>

      {step.type === 'branch' ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <Label htmlFor={`${idPrefix}-on-true`}>{L.stepOnTrueLabel}</Label>
            <Input
              id={`${idPrefix}-on-true`}
              value={step.onTrue ?? ''}
              placeholder={L.stepOnTruePlaceholder}
              aria-invalid={onTrueIssue != null}
              aria-describedby={onTrueIssue != null ? `${idPrefix}-on-true-error` : undefined}
              onChange={(event) => setOptionalString('onTrue')(event.target.value)}
            />
            <FieldMessage id={`${idPrefix}-on-true-error`} issue={onTrueIssue} />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor={`${idPrefix}-on-false`}>{L.stepOnFalseLabel}</Label>
            <Input
              id={`${idPrefix}-on-false`}
              value={step.onFalse ?? ''}
              placeholder={L.stepOnFalsePlaceholder}
              aria-invalid={onFalseIssue != null}
              aria-describedby={onFalseIssue != null ? `${idPrefix}-on-false-error` : undefined}
              onChange={(event) => setOptionalString('onFalse')(event.target.value)}
            />
            <FieldMessage id={`${idPrefix}-on-false-error`} issue={onFalseIssue} />
          </div>
        </div>
      ) : null}

      {step.type === 'delay' ? (
        <div className="flex flex-col gap-1">
          <Label htmlFor={`${idPrefix}-delay`}>{L.stepDelayLabel}</Label>
          <Input
            id={`${idPrefix}-delay`}
            type="number"
            min="0"
            value={step.delayMs ?? ''}
            placeholder={L.stepDelayPlaceholder}
            aria-invalid={delayIssue != null}
            aria-describedby={delayIssue != null ? `${idPrefix}-delay-error` : undefined}
            onChange={(event) => patch({ delayMs: parseNonNegative(event.target.value) })}
          />
          <FieldMessage id={`${idPrefix}-delay-error`} issue={delayIssue} />
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <Label htmlFor={`${idPrefix}-next`}>{L.stepNextLabel}</Label>
          <Input
            id={`${idPrefix}-next`}
            value={step.next ?? ''}
            placeholder={L.stepNextPlaceholder}
            onChange={(event) => setOptionalString('next')(event.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor={`${idPrefix}-timeout`}>{L.stepTimeoutLabel}</Label>
          <Input
            id={`${idPrefix}-timeout`}
            type="number"
            min="0"
            value={step.timeoutMs ?? ''}
            placeholder={L.stepTimeoutPlaceholder}
            onChange={(event) => patch({ timeoutMs: parsePositive(event.target.value) })}
          />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor={`${idPrefix}-retry`}>{L.stepRetryLabel}</Label>
          <Input
            id={`${idPrefix}-retry`}
            type="number"
            min="1"
            value={retry?.maxAttempts ?? ''}
            placeholder={L.stepRetryPlaceholder}
            onChange={onRetryAttempts}
          />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor={`${idPrefix}-backoff`}>{L.stepBackoffLabel}</Label>
          <Input
            id={`${idPrefix}-backoff`}
            type="number"
            min="0"
            value={retry?.backoffMs ?? ''}
            placeholder={L.stepBackoffPlaceholder}
            onChange={onRetryBackoff}
          />
        </div>
      </div>
    </section>
  );
}

interface StepCardProps {
  step: WorkflowStep;
  index: number;
  total: number;
  selected: boolean;
  hasIssues: boolean;
  onSelect: () => void;
  onMove: (direction: 'up' | 'down') => void;
  onRemove: () => void;
}

function StepCard({
  step,
  index,
  total,
  selected,
  hasIssues,
  onSelect,
  onMove,
  onRemove,
}: StepCardProps) {
  const Icon = STEP_TYPE_ICONS[step.type] ?? Puzzle;
  const label = step.name?.trim() || step.id || `${L.stepHeader} ${index + 1}`;

  return (
    <li data-testid="workflow-step" className="relative flex gap-3 pb-3 last:pb-0">
      {index < total - 1 ? (
        <span
          aria-hidden="true"
          className="absolute left-[15px] top-8 h-[calc(100%-1.5rem)] w-px bg-border-medium"
        />
      ) : null}
      <span
        className={cn(
          'relative z-10 flex size-8 shrink-0 items-center justify-center rounded-full border bg-surface-primary',
          selected
            ? 'border-text-primary text-text-primary'
            : 'border-border-light text-text-secondary',
        )}
      >
        <Icon className="size-4" aria-hidden="true" />
      </span>

      <div
        className={cn(
          'min-w-0 flex-1 rounded-xl border p-2.5 transition-colors',
          selected
            ? 'border-text-primary bg-surface-secondary'
            : 'border-border-light bg-surface-primary hover:bg-surface-hover',
        )}
      >
        <div className="flex items-start justify-between gap-2">
          <button
            type="button"
            aria-pressed={selected}
            aria-label={formatLabel(L.selectStep, { step: label })}
            onClick={onSelect}
            className="min-w-0 flex-1 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
          >
            <span className="flex items-center gap-1.5">
              <span className="truncate text-sm font-medium text-text-primary">{label}</span>
              {hasIssues ? (
                <CircleAlert className="size-3.5 shrink-0 text-status-error" aria-hidden="true" />
              ) : null}
            </span>
            <span className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-text-secondary">
              <span className="max-w-full truncate font-mono">{step.id || '—'}</span>
              <TypeBadge type={step.type} />
            </span>
          </button>

          <div className="flex shrink-0 items-center gap-1">
            <Button
              type="button"
              size="icon-xs"
              variant="outline"
              aria-label={L.moveStepUp}
              disabled={index === 0}
              onClick={() => onMove('up')}
            >
              <ChevronUp className="size-3.5" aria-hidden="true" />
            </Button>
            <Button
              type="button"
              size="icon-xs"
              variant="outline"
              aria-label={L.moveStepDown}
              disabled={index === total - 1}
              onClick={() => onMove('down')}
            >
              <ChevronDown className="size-3.5" aria-hidden="true" />
            </Button>
            <Button
              type="button"
              size="icon-xs"
              variant="outline"
              aria-label={L.removeStep}
              onClick={onRemove}
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
            </Button>
          </div>
        </div>
      </div>
    </li>
  );
}

export default function WorkflowEditor({
  className,
  onSave,
  onRun,
  showActions = true,
}: WorkflowEditorProps) {
  const draft = useAtomValue(workflowDraftAtom);
  const ready = useAtomValue(workflowReadyAtom);
  const nameValid = useAtomValue(workflowNameValidAtom);
  const dispatch = useSetAtom(dispatchWorkflowAtom);
  const [saved, setSaved] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);

  const steps = draft.definition.steps;
  const tools = draft.definition.tools ?? [];
  const toolIssues = draft.toolIssues ?? [];
  const toolNames = Array.from(
    new Set(tools.map((tool) => tool.name.trim()).filter((name) => name.length > 0)),
  );
  const hasIssues = draft.issues.length > 0 || toolIssues.length > 0;
  const hasSteps = steps.length > 0;
  const activeIndex = hasSteps ? Math.min(Math.max(selectedIndex, 0), steps.length - 1) : -1;
  const selectedStep = activeIndex >= 0 ? steps[activeIndex] : undefined;
  const stepIssueIds = new Set(draft.issues.map((issue) => issue.stepId));

  const handleSave = () => {
    if (!ready) {
      return;
    }
    setSaved(true);
    onSave?.(toWorkflowDraft(draft));
  };

  const handleRun = () => {
    if (!ready) {
      return;
    }
    onRun?.(toWorkflowDraft(draft));
  };

  const handleAddStep = () => {
    dispatch({ type: 'add_step' });
    setSelectedIndex(steps.length);
  };

  const handleRemoveStep = (index: number) => {
    const step = steps[index];
    if (step == null) {
      return;
    }
    dispatch({ type: 'remove_step', stepId: step.id });
    setSelectedIndex((current) => {
      const remaining = steps.length - 1;
      if (remaining <= 0) {
        return 0;
      }
      if (index < current) {
        return Math.max(0, current - 1);
      }
      return Math.min(current, remaining - 1);
    });
  };

  const handleMoveStep = (index: number, direction: 'up' | 'down') => {
    const step = steps[index];
    if (step == null) {
      return;
    }
    dispatch({ type: 'move_step', stepId: step.id, direction });
    const target = direction === 'up' ? index - 1 : index + 1;
    setSelectedIndex((current) => (current === index ? target : current));
  };

  const handleApplyTemplate = (template: WorkflowTemplate) => {
    dispatch({
      type: 'set_draft',
      draft: createDraftState({
        id: draft.id,
        name: L[template.nameKey],
        description: L[template.descriptionKey],
        definition: template.definition,
      }),
    });
    setSelectedIndex(0);
    setSaved(false);
  };

  const summaryItems: Array<{ key: string; text: string; stepIndex?: number }> = [];
  if (!nameValid) {
    summaryItems.push({
      key: 'draft-name',
      text: `${L.workflowNameLabel}: ${L.nameRequired}`,
    });
  }
  draft.issues.forEach((issue, issueIndex) => {
    const stepIndex = steps.findIndex((step) => step.id === issue.stepId);
    const step = stepIndex >= 0 ? steps[stepIndex] : undefined;
    const label = step != null ? stepLabel(step, stepIndex) : issue.stepId || L.stepHeader;
    summaryItems.push({
      key: `step-${issueIndex}-${issue.stepId}-${issue.field ?? issue.code}`,
      text: `${label}: ${ISSUE_MESSAGES[issue.code]}`,
      stepIndex: stepIndex >= 0 ? stepIndex : undefined,
    });
  });
  toolIssues.forEach((issue, issueIndex) => {
    const tool = tools[issue.toolIndex];
    const label =
      tool != null && tool.name.trim().length > 0
        ? `${L.toolHeader} ${issue.toolIndex + 1} (${tool.name.trim()})`
        : `${L.toolHeader} ${issue.toolIndex + 1}`;
    summaryItems.push({
      key: `tool-${issueIndex}-${issue.toolIndex}-${issue.field ?? issue.code}`,
      text: `${label}: ${TOOL_ISSUE_MESSAGES[issue.code]}`,
    });
  });

  return (
    <section
      aria-label={L.editorHeading}
      data-testid="workflow-editor"
      className={cn('flex min-w-0 flex-col gap-4', className)}
    >
      <header className="flex flex-col gap-1">
        <h2 className="text-base font-semibold text-text-primary">{L.editorHeading}</h2>
        <p className="text-sm text-text-secondary">{L.featureDescription}</p>
      </header>

      <section aria-label={L.templatesHeading} className="flex flex-col gap-2">
        <div>
          <h3 className="text-sm font-semibold text-text-primary">{L.templatesHeading}</h3>
          <p className="text-xs text-text-secondary">{L.templatesDescription}</p>
        </div>
        <div className="grid gap-2 sm:grid-cols-3">
          {WORKFLOW_TEMPLATES.map((template) => (
            <button
              key={template.id}
              type="button"
              data-testid={`workflow-template-${template.id}`}
              aria-label={formatLabel(L.useTemplate, { name: L[template.nameKey] })}
              onClick={() => handleApplyTemplate(template)}
              className="flex flex-col items-start gap-0.5 rounded-xl border border-border-light bg-surface-primary p-2.5 text-left transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
            >
              <span className="flex items-center gap-1.5 text-xs font-medium text-text-primary">
                <LayoutTemplate className="size-3.5 text-text-secondary" aria-hidden="true" />
                {L[template.nameKey]}
              </span>
              <span className="text-xs text-text-secondary">{L[template.descriptionKey]}</span>
            </button>
          ))}
        </div>
      </section>

      <div className="flex flex-col gap-3 rounded-xl border border-border-light bg-surface-primary p-3 sm:p-4">
        <div className="flex flex-col gap-1">
          <Label htmlFor="workflow-name">{L.workflowNameLabel}</Label>
          <Input
            id="workflow-name"
            value={draft.name}
            placeholder={L.workflowNamePlaceholder}
            aria-invalid={!nameValid}
            aria-describedby={!nameValid ? 'workflow-name-error' : undefined}
            onChange={(event) => dispatch({ type: 'set_name', name: event.target.value })}
          />
          {!nameValid ? (
            <p id="workflow-name-error" className="text-xs text-status-error">
              {L.nameRequired}
            </p>
          ) : null}
        </div>

        <div className="flex flex-col gap-1">
          <Label htmlFor="workflow-description">{L.workflowDescriptionLabel}</Label>
          <Textarea
            id="workflow-description"
            value={draft.description}
            placeholder={L.workflowDescriptionPlaceholder}
            onChange={(event) =>
              dispatch({ type: 'set_description', description: event.target.value })
            }
          />
        </div>
      </div>

      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-text-primary">{L.stepsHeading}</h3>
        <Button type="button" size="sm" variant="outline" onClick={handleAddStep}>
          <Plus className="size-4" aria-hidden="true" />
          {L.addStep}
        </Button>
      </div>

      {summaryItems.length > 0 || !hasSteps ? (
        <section
          aria-label={L.validationSummary}
          data-testid="workflow-validation-summary"
          className="flex flex-col gap-2 rounded-xl border border-status-error-border bg-status-error-subtle p-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-status-error">{L.validationSummary}</h3>
            {summaryItems.length > 0 ? (
              <span className="text-xs font-medium text-status-error">
                {formatLabel(L.validationSummaryCount, { count: summaryItems.length })}
              </span>
            ) : null}
          </div>
          {!hasSteps ? <p className="text-xs text-status-error">{L.stepsEmptyError}</p> : null}
          {hasIssues ? <p className="text-xs text-status-error">{L.invalidStepsError}</p> : null}
          {summaryItems.length > 0 ? (
            <ul className="flex flex-col gap-1">
              {summaryItems.map((item) => (
                <li key={item.key} className="text-xs text-status-error">
                  {item.stepIndex != null ? (
                    <button
                      type="button"
                      onClick={() => setSelectedIndex(item.stepIndex as number)}
                      className="rounded text-left underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
                    >
                      {item.text}
                    </button>
                  ) : (
                    <span>{item.text}</span>
                  )}
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}

      {!hasSteps ? (
        <EmptyState icon={Plus} title={L.noStepsTitle} description={L.noStepsDescription} />
      ) : (
        <div className="grid gap-4 md:grid-cols-[minmax(0,15rem)_minmax(0,1fr)]">
          <ol
            aria-label={L.stepsHeading}
            data-testid="workflow-step-timeline"
            className="flex flex-col"
          >
            {steps.map((step, index) => (
              <StepCard
                key={index}
                step={step}
                index={index}
                total={steps.length}
                selected={index === activeIndex}
                hasIssues={stepIssueIds.has(step.id)}
                onSelect={() => setSelectedIndex(index)}
                onMove={(direction) => handleMoveStep(index, direction)}
                onRemove={() => handleRemoveStep(index)}
              />
            ))}
          </ol>

          {selectedStep != null ? (
            <StepInspector
              step={selectedStep}
              index={activeIndex}
              inputText={draft.inputTexts[selectedStep.id] ?? ''}
              issues={draft.issues}
              toolNames={toolNames}
              dispatch={dispatch}
            />
          ) : (
            <p className="text-sm text-text-secondary">{L.noStepSelected}</p>
          )}
        </div>
      )}

      <section aria-label={L.toolsHeading} className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-text-primary">{L.toolsHeading}</h3>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => dispatch({ type: 'add_tool' })}
          >
            <Plus className="size-4" aria-hidden="true" />
            {L.addTool}
          </Button>
        </div>
        <p className="text-sm text-text-secondary">{L.toolsDescription}</p>

        {tools.length > 0 ? (
          <ol className="flex flex-col gap-3">
            {tools.map((tool, index) => (
              <li key={index}>
                <ToolFields
                  tool={tool}
                  index={index}
                  text={draft.toolTexts?.[index]}
                  issues={toolIssues}
                  dispatch={dispatch}
                />
              </li>
            ))}
          </ol>
        ) : null}
      </section>

      {showActions ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" disabled={!ready} onClick={handleSave}>
            {L.saveWorkflow}
          </Button>
          <Button type="button" variant="outline" disabled={!ready} onClick={handleRun}>
            {L.runStart}
          </Button>
          {saved ? (
            <p role="status" className="text-sm text-text-secondary">
              {L.savedMessage}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
