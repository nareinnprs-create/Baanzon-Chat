/* eslint-disable no-nested-ternary */
import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Input, Label, Spinner } from '@librechat/client';
import type { PendingWorkflowApproval, WorkflowManagementApi } from './managementApi';
import { createWorkflowManagementApi } from './managementApi';
import { WORKFLOW_LABELS as L, formatLabel } from './labels';
import { cn } from '~/utils';

export interface WorkflowApprovalsInboxProps {
  api?: WorkflowManagementApi;
  className?: string;
  /** Called after an approval/rejection is accepted by the server. */
  onResolved?: (runId: string, approved: boolean) => void;
}

/**
 * User-scoped inbox of runs parked at an approval gate across all workflows.
 * Approve/reject post to the run control endpoints; a per-row optional reason
 * is forwarded on rejection.
 */
export default function WorkflowApprovalsInbox({
  api: apiProp,
  className,
  onResolved,
}: WorkflowApprovalsInboxProps) {
  const [api] = useState<WorkflowManagementApi>(() => apiProp ?? createWorkflowManagementApi());
  const [approvals, setApprovals] = useState<PendingWorkflowApproval[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [busyRunId, setBusyRunId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setApprovals(await api.listPendingApprovals());
    } catch {
      setError(L.approvalsInboxError);
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  const decide = async (runId: string, approved: boolean) => {
    setBusyRunId(runId);
    setError(null);
    try {
      if (approved) {
        await api.approveRun(runId);
      } else {
        const reason = reasons[runId]?.trim();
        await api.rejectRun(runId, reason || undefined);
      }
      setApprovals((current) => current.filter((item) => item.runId !== runId));
      onResolved?.(runId, approved);
    } catch {
      setError(L.approvalsInboxError);
    } finally {
      setBusyRunId(null);
    }
  };

  return (
    <section
      aria-label={L.approvalsInboxHeading}
      data-testid="workflow-approvals-inbox"
      className={cn('flex min-w-0 flex-col gap-3', className)}
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-text-primary">{L.approvalsInboxHeading}</h2>
        <Button type="button" size="sm" variant="outline" onClick={() => void load()}>
          {L.approvalsInboxRefresh}
        </Button>
      </header>

      {error != null ? <Alert variant="error">{error}</Alert> : null}

      {loading ? (
        <div role="status" className="flex items-center gap-2 text-sm text-text-secondary">
          <Spinner className="size-4" aria-hidden="true" />
        </div>
      ) : approvals.length === 0 ? (
        <p className="text-sm text-text-secondary">{L.approvalsInboxEmpty}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {approvals.map((approval) => (
            <li
              key={approval.runId}
              data-testid={`workflow-approval-${approval.runId}`}
              className="flex flex-col gap-2 rounded-lg border border-border-light bg-surface-primary p-3"
            >
              <div className="flex flex-col gap-0.5">
                <span className="truncate font-mono text-sm text-text-primary">
                  {approval.runId}
                </span>
                {approval.workflowName || approval.workflowId ? (
                  <span className="text-xs text-text-secondary">
                    {formatLabel(L.approvalsInboxWorkflow, {
                      workflow: approval.workflowName ?? approval.workflowId ?? '',
                    })}
                  </span>
                ) : null}
                <span className="text-xs text-text-secondary">
                  {formatLabel(L.approvalsInboxStep, { step: approval.stepId })}
                </span>
                {approval.prompt ? (
                  <p className="text-sm text-text-primary">{approval.prompt}</p>
                ) : null}
                {approval.requestedAt ? (
                  <span className="text-xs text-text-secondary">
                    {formatLabel(L.approvalsInboxRequestedAt, { at: approval.requestedAt })}
                  </span>
                ) : null}
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor={`approval-reject-reason-${approval.runId}`}>
                  {L.approvalRejectReasonLabel}
                </Label>
                <Input
                  id={`approval-reject-reason-${approval.runId}`}
                  value={reasons[approval.runId] ?? ''}
                  placeholder={L.approvalRejectReasonPlaceholder}
                  onChange={(event) =>
                    setReasons((current) => ({
                      ...current,
                      [approval.runId]: event.target.value,
                    }))
                  }
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  disabled={busyRunId === approval.runId}
                  onClick={() => void decide(approval.runId, true)}
                >
                  {L.approvalApprove}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busyRunId === approval.runId}
                  onClick={() => void decide(approval.runId, false)}
                >
                  {L.approvalReject}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
