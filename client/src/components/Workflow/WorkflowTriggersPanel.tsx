/* eslint-disable no-nested-ternary */
import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Input, Label, Spinner } from '@librechat/client';
import type {
  CreateWorkflowTriggerInput,
  WorkflowManagementApi,
  WorkflowTriggerKind,
  WorkflowTriggerSummary,
} from './managementApi';
import { createWorkflowManagementApi, triggerIdOf } from './managementApi';
import { WORKFLOW_LABELS as L, formatLabel } from './labels';
import { cn } from '~/utils';

export interface WorkflowTriggersPanelProps {
  workflowId: string;
  api?: WorkflowManagementApi;
  className?: string;
}

const TYPE_LABELS: Record<WorkflowTriggerKind, string> = {
  once: L.triggerTypeOnce,
  interval: L.triggerTypeInterval,
  cron: L.triggerTypeCron,
  webhook: L.triggerTypeWebhook,
};

function scheduleSummary(trigger: WorkflowTriggerSummary): string {
  if (trigger.type === 'once') {
    return trigger.at ?? '';
  }
  if (trigger.type === 'interval') {
    return trigger.everyMs != null ? `${trigger.everyMs} ms` : '';
  }
  if (trigger.type === 'cron') {
    return [trigger.expression, trigger.timezone].filter(Boolean).join(' · ');
  }
  return '';
}

/** Lists, creates and deletes schedule/webhook triggers for one workflow. */
export default function WorkflowTriggersPanel({
  workflowId,
  api: apiProp,
  className,
}: WorkflowTriggersPanelProps) {
  const [api] = useState<WorkflowManagementApi>(() => apiProp ?? createWorkflowManagementApi());
  const [triggers, setTriggers] = useState<WorkflowTriggerSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [type, setType] = useState<WorkflowTriggerKind>('once');
  const [name, setName] = useState('');
  const [at, setAt] = useState('');
  const [everyMs, setEveryMs] = useState('');
  const [expression, setExpression] = useState('');
  const [timezone, setTimezone] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [createdToken, setCreatedToken] = useState<{ token: string; path?: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setTriggers(await api.listTriggers(workflowId));
    } catch {
      setError(L.triggerError);
    } finally {
      setLoading(false);
    }
  }, [api, workflowId]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async () => {
    const input: CreateWorkflowTriggerInput = { type };
    if (name.trim() !== '') {
      input.name = name.trim();
    }
    if (type === 'once') {
      input.at = at.trim();
    } else if (type === 'interval') {
      input.everyMs = Number(everyMs);
    } else if (type === 'cron') {
      input.expression = expression.trim();
      if (timezone.trim() !== '') {
        input.timezone = timezone.trim();
      }
    }
    setSubmitting(true);
    setError(null);
    try {
      const result = await api.createTrigger(workflowId, input);
      setTriggers((current) => [result.trigger, ...current]);
      if (result.token) {
        setCreatedToken({ token: result.token, path: result.webhookPath });
      } else {
        setCreatedToken(null);
      }
      setName('');
      setAt('');
      setEveryMs('');
      setExpression('');
      setTimezone('');
    } catch {
      setError(L.triggerError);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (triggerId: string) => {
    setError(null);
    try {
      await api.deleteTrigger(triggerId);
      setTriggers((current) => current.filter((item) => triggerIdOf(item) !== triggerId));
    } catch {
      setError(L.triggerError);
    }
  };

  return (
    <section
      aria-label={L.triggersHeading}
      data-testid="workflow-triggers-panel"
      className={cn('flex min-w-0 flex-col gap-3', className)}
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-text-primary">{L.triggersHeading}</h2>
        <Button type="button" size="sm" variant="outline" onClick={() => void load()}>
          {L.triggersRefresh}
        </Button>
      </header>

      {error != null ? <Alert variant="error">{error}</Alert> : null}

      <div className="flex flex-col gap-2 rounded-lg border border-border-light bg-surface-primary p-3">
        <div className="flex flex-col gap-1">
          <Label htmlFor="workflow-trigger-type">{L.triggerTypeLabel}</Label>
          <select
            id="workflow-trigger-type"
            className="h-9 rounded-md border border-border-light bg-surface-primary px-2 text-sm text-text-primary"
            value={type}
            onChange={(event) => setType(event.target.value as WorkflowTriggerKind)}
          >
            {(['once', 'interval', 'cron', 'webhook'] as WorkflowTriggerKind[]).map((kind) => (
              <option key={kind} value={kind}>
                {TYPE_LABELS[kind]}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="workflow-trigger-name">{L.triggerNameLabel}</Label>
          <Input
            id="workflow-trigger-name"
            value={name}
            placeholder={L.triggerNamePlaceholder}
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        {type === 'once' ? (
          <div className="flex flex-col gap-1">
            <Label htmlFor="workflow-trigger-at">{L.triggerAtLabel}</Label>
            <Input
              id="workflow-trigger-at"
              value={at}
              placeholder={L.triggerAtPlaceholder}
              onChange={(event) => setAt(event.target.value)}
            />
          </div>
        ) : null}
        {type === 'interval' ? (
          <div className="flex flex-col gap-1">
            <Label htmlFor="workflow-trigger-every">{L.triggerEveryMsLabel}</Label>
            <Input
              id="workflow-trigger-every"
              inputMode="numeric"
              value={everyMs}
              placeholder={L.triggerEveryMsPlaceholder}
              onChange={(event) => setEveryMs(event.target.value)}
            />
          </div>
        ) : null}
        {type === 'cron' ? (
          <>
            <div className="flex flex-col gap-1">
              <Label htmlFor="workflow-trigger-cron">{L.triggerCronLabel}</Label>
              <Input
                id="workflow-trigger-cron"
                value={expression}
                placeholder={L.triggerCronPlaceholder}
                onChange={(event) => setExpression(event.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="workflow-trigger-timezone">{L.triggerTimezoneLabel}</Label>
              <Input
                id="workflow-trigger-timezone"
                value={timezone}
                placeholder={L.triggerTimezonePlaceholder}
                onChange={(event) => setTimezone(event.target.value)}
              />
            </div>
          </>
        ) : null}
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" disabled={submitting} onClick={() => void handleCreate()}>
            {L.triggerCreate}
          </Button>
        </div>
        {createdToken != null ? (
          <p role="status" className="break-words text-xs text-status-warning">
            {formatLabel(L.triggerWebhookTokenNotice, { path: createdToken.path ?? '' })}{' '}
            <code className="font-mono text-text-primary">{createdToken.token}</code>
          </p>
        ) : null}
      </div>

      {loading ? (
        <div role="status" className="flex items-center gap-2 text-sm text-text-secondary">
          <Spinner className="size-4" aria-hidden="true" />
        </div>
      ) : triggers.length === 0 ? (
        <p className="text-sm text-text-secondary">{L.triggersEmpty}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {triggers.map((trigger) => {
            const id = triggerIdOf(trigger);
            const label = trigger.name?.trim() || TYPE_LABELS[trigger.type];
            const summary = scheduleSummary(trigger);
            return (
              <li
                key={id}
                data-testid={`workflow-trigger-${id}`}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-light bg-surface-primary p-3"
              >
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="truncate text-sm font-medium text-text-primary">{label}</span>
                  <span className="text-xs text-text-secondary">
                    {TYPE_LABELS[trigger.type]}
                    {summary ? ` · ${summary}` : ''} ·{' '}
                    {trigger.enabled ? L.triggerEnabled : L.triggerDisabled}
                  </span>
                  {trigger.nextRunAt ? (
                    <span className="text-xs text-text-secondary">
                      {formatLabel(L.triggerNextRun, { at: trigger.nextRunAt })}
                    </span>
                  ) : null}
                  {trigger.lastError ? (
                    <span className="break-words text-xs text-status-error">
                      {formatLabel(L.triggerLastError, { error: trigger.lastError })}
                    </span>
                  ) : null}
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  aria-label={formatLabel(L.triggerDeleteFor, { trigger: label })}
                  onClick={() => void handleDelete(id)}
                >
                  {L.triggerDelete}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
