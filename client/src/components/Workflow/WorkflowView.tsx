import { useEffect, useRef, useState } from 'react';
import { Button } from '@librechat/client';
import { Play, Save, Square, Pause, Trash2, Workflow } from 'lucide-react';
import { Provider as JotaiProvider, createStore, useAtomValue } from 'jotai';
import type { WorkflowDraft, WorkflowRunState as WorkflowRunLifecycle } from './types';
import type { WorkflowRunPanelHandle } from './WorkflowRunPanel';
import type { WorkflowManagementApi } from './managementApi';
import type { WorkflowExecutor } from './api';
import {
  seedWorkflowAtom,
  workflowActiveRunAtom,
  workflowDraftAtom,
  workflowReadyAtom,
} from './atoms';
import WorkflowApprovalsInbox from './WorkflowApprovalsInbox';
import WorkflowTriggersPanel from './WorkflowTriggersPanel';
import { WorkspaceShell } from '~/components/Workspace';
import WorkflowRunsHistory from './WorkflowRunsHistory';
import WorkflowRunPanel from './WorkflowRunPanel';
import { WORKFLOW_LABELS as L } from './labels';
import WorkflowEditor from './WorkflowEditor';
import { toWorkflowDraft } from './state';

/**
 * The composition root for the Workflow Builder: a {@link WorkspaceShell}
 * header with the workflow name, slug, status and primary actions, plus a
 * {@link WorkflowEditor} and a {@link WorkflowRunPanel} sharing one Jotai
 * store. The host supplies the injected executor (so the feature owns no
 * transport) and, optionally, the document to open with; the header's run
 * action starts the run through the panel's imperative handle.
 */

export interface WorkflowViewProps {
  executor: WorkflowExecutor;
  /** Document to seed the editor with; the view builds an isolated store. */
  initialWorkflow?: WorkflowDraft;
  /** Called with the validated document when the user saves. */
  onSave?: (workflow: WorkflowDraft) => void;
  /** Called after the persisted workflow is deleted through the management API. */
  onDeleted?: (workflowId: string) => void;
  /** Optional management API; when supplied, renders inbox, history and triggers panels. */
  managementApi?: WorkflowManagementApi;
  /** Persisted workflow id used to scope the triggers panel and PATCH/DELETE saves. */
  workflowId?: string;
  className?: string;
}

interface WorkflowViewContentProps {
  executor: WorkflowExecutor;
  onSave?: (workflow: WorkflowDraft) => void;
  onDeleted?: (workflowId: string) => void;
  managementApi?: WorkflowManagementApi;
  workflowId?: string;
  className?: string;
}

const RUN_STATE_LABELS: Record<WorkflowRunLifecycle, string> = {
  queued: L.runStatusQueued,
  running: L.runStatusRunning,
  paused: L.runStatusPaused,
  completed: L.runStatusCompleted,
  failed: L.runStatusFailed,
  cancelled: L.runStatusCancelled,
};

function draftStatusLabel(nameValid: boolean, stepCount: number, ready: boolean): string {
  if (ready) {
    return L.statusReady;
  }
  if (!nameValid) {
    return L.statusNeedsName;
  }
  if (stepCount === 0) {
    return L.statusNoSteps;
  }
  return L.statusNeedsFixes;
}

function WorkflowViewContent({
  executor,
  onSave,
  onDeleted,
  managementApi,
  workflowId,
  className,
}: WorkflowViewContentProps) {
  const panelRef = useRef<WorkflowRunPanelHandle>(null);
  const draft = useAtomValue(workflowDraftAtom);
  const ready = useAtomValue(workflowReadyAtom);
  const activeRun = useAtomValue(workflowActiveRunAtom);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    setSaved(false);
    setSaveError(null);
  }, [draft]);

  const isRunning = activeRun?.state === 'running' || activeRun?.state === 'queued';
  const isPaused = activeRun?.state === 'paused';
  const canCancel = isRunning || isPaused;
  const nameValid = draft.name.trim().length > 0;
  const status =
    activeRun != null && (isRunning || isPaused)
      ? RUN_STATE_LABELS[activeRun.state]
      : draftStatusLabel(nameValid, draft.definition.steps.length, ready);
  const title = draft.name.trim() || L.untitledWorkflow;

  const resolveWorkflowId = async (): Promise<string | null> => {
    if (workflowId != null && workflowId.trim() !== '') {
      return workflowId.trim();
    }
    if (managementApi?.findWorkflowIdBySlug != null) {
      return managementApi.findWorkflowIdBySlug(draft.id);
    }
    return null;
  };

  const handleSave = () => {
    if (!ready) {
      return;
    }
    const persisted = toWorkflowDraft(draft);
    if (managementApi != null) {
      void resolveWorkflowId()
        .then((resolvedId) => {
          if (resolvedId == null) {
            setSaved(true);
            onSave?.(persisted);
            return;
          }
          return managementApi
            .updateWorkflow(resolvedId, {
              name: persisted.name,
              description: persisted.description,
              definition: persisted.definition as unknown as Record<string, unknown>,
            })
            .then(() => {
              setSaveError(null);
              setSaved(true);
              onSave?.(persisted);
            });
        })
        .catch(() => {
          setSaved(false);
          setSaveError(L.saveError);
        });
      return;
    }
    setSaved(true);
    onSave?.(persisted);
  };

  const handleDelete = () => {
    if (managementApi == null) {
      return;
    }
    void resolveWorkflowId()
      .then((resolvedId) => {
        if (resolvedId == null) {
          return;
        }
        return managementApi.deleteWorkflow(resolvedId).then(() => onDeleted?.(resolvedId));
      })
      .catch(() => setSaveError(L.deleteError));
  };

  return (
    <WorkspaceShell
      title={title}
      description={`${L.slugLabel}: ${draft.id} · ${status}`}
      icon={<Workflow className="size-4" aria-hidden="true" />}
      className={className}
      contentClassName="p-4 sm:p-6"
      actions={
        <>
          {saved ? (
            <span role="status" className="text-sm text-text-secondary">
              {L.savedMessage}
            </span>
          ) : null}
          {saveError != null ? (
            <span role="alert" className="text-sm text-text-destructive">
              {saveError}
            </span>
          ) : null}
          {managementApi != null ? (
            <Button type="button" size="sm" variant="outline" onClick={handleDelete}>
              <Trash2 className="size-4" aria-hidden="true" />
              {L.deleteWorkflow}
            </Button>
          ) : null}
          <Button type="button" size="sm" variant="outline" disabled={!ready} onClick={handleSave}>
            <Save className="size-4" aria-hidden="true" />
            {L.saveWorkflow}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!ready || isRunning || isPaused}
            onClick={() => {
              panelRef.current?.start();
            }}
          >
            <Play className="size-4" aria-hidden="true" />
            {L.runStart}
          </Button>
          {isRunning ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => panelRef.current?.pause()}
            >
              <Pause className="size-4" aria-hidden="true" />
              {L.runPause}
            </Button>
          ) : null}
          {isPaused ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => panelRef.current?.resume()}
            >
              <Play className="size-4" aria-hidden="true" />
              {L.runResume}
            </Button>
          ) : null}
          {canCancel ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => panelRef.current?.cancel()}
            >
              <Square className="size-4" aria-hidden="true" />
              {L.runCancel}
            </Button>
          ) : null}
        </>
      }
    >
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
        <WorkflowEditor showActions={false} />
        <WorkflowRunPanel
          ref={panelRef}
          executor={executor}
          showStart={false}
          showControls={false}
        />
      </div>
      {managementApi != null ? (
        <div className="mt-4 grid gap-4 xl:grid-cols-2">
          <WorkflowApprovalsInbox api={managementApi} />
          <WorkflowRunsHistory api={managementApi} />
          {workflowId != null && workflowId.trim() !== '' ? (
            <WorkflowTriggersPanel api={managementApi} workflowId={workflowId} />
          ) : null}
        </div>
      ) : null}
    </WorkspaceShell>
  );
}

export default function WorkflowView({
  executor,
  initialWorkflow,
  onSave,
  onDeleted,
  managementApi,
  workflowId,
  className,
}: WorkflowViewProps) {
  const [store] = useState(() => {
    const created = createStore();
    if (initialWorkflow != null) {
      created.set(seedWorkflowAtom, initialWorkflow);
    }
    return created;
  });

  return (
    <JotaiProvider store={store}>
      <WorkflowViewContent
        executor={executor}
        onSave={onSave}
        onDeleted={onDeleted}
        managementApi={managementApi}
        workflowId={workflowId}
        className={className}
      />
    </JotaiProvider>
  );
}
