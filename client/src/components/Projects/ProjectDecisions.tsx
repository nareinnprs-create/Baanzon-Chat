import { useEffect, useState } from 'react';
import { Button } from '@librechat/client';
import { useQueryClient } from '@tanstack/react-query';
import { QueryKeys, dataService } from 'librechat-data-provider';
import { useLocalize } from '~/hooks';

export type ProjectDecision = { _id?: string; text: string; decidedAt?: string };

/**
 * What the project has settled, kept next to the chats because a decision is the
 * thing a reader comes back for. Add and remove are optimistic-free: the API
 * returns the updated project and that response replaces local state, so two
 * tabs cannot drift apart on a merge of stale arrays.
 */
export default function ProjectDecisions({
  projectId,
  decisions,
  canEdit = true,
}: {
  projectId: string;
  decisions?: ProjectDecision[];
  canEdit?: boolean;
}) {
  const localize = useLocalize();
  const queryClient = useQueryClient();
  const [items, setItems] = useState<ProjectDecision[]>(decisions ?? []);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setItems(decisions ?? []);
  }, [decisions]);

  const apply = (project: { decisions?: ProjectDecision[] }) => {
    setItems(project.decisions ?? []);
    setFailed(false);
    void queryClient.invalidateQueries([QueryKeys.project, projectId]);
  };

  const add = async () => {
    const trimmed = text.trim();
    if (!trimmed || busy || !canEdit) {
      return;
    }
    setBusy(true);
    try {
      /** axios, not fetch: the API authenticates by Bearer header, not the cookie. */
      const data = await dataService.addProjectDecision(projectId, trimmed);
      apply(data.project);
      setText('');
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (decisionId?: string) => {
    if (!decisionId || busy || !canEdit) {
      return;
    }
    setBusy(true);
    try {
      const data = await dataService.removeProjectDecision(projectId, decisionId);
      apply(data.project);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-labelledby="project-decisions-heading"
      className="rounded-2xl border border-border-light bg-surface-secondary p-4 sm:p-5"
    >
      <h2
        id="project-decisions-heading"
        className="mb-1 flex items-baseline gap-2 text-sm font-semibold tracking-tight text-text-primary"
      >
        {localize('com_ui_project_decisions')}
        <span className="text-xs font-normal tabular-nums text-text-secondary">{items.length}</span>
      </h2>
      <p className="mb-3 text-xs leading-relaxed text-text-secondary">
        {localize('com_ui_project_decisions_description')}
      </p>

      {items.length === 0 ? (
        <p className="text-sm text-text-secondary">{localize('com_ui_project_decisions_empty')}</p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {items.map((decision, index) => (
            <li
              key={decision._id ?? `${index}-${decision.text}`}
              className="group flex items-start gap-2 rounded-lg border border-border-light bg-surface-primary px-3 py-2"
            >
              <span className="mt-0.5 text-xs tabular-nums text-text-tertiary" aria-hidden="true">
                {index + 1}
              </span>
              <span className="min-w-0 flex-1 text-sm text-text-primary">{decision.text}</span>
              {canEdit ? (
                <button
                  type="button"
                  onClick={() => remove(decision._id)}
                  disabled={busy}
                  className="shrink-0 rounded p-0.5 text-xs text-text-tertiary opacity-0 transition-opacity hover:text-text-destructive focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-text-primary group-hover:opacity-100"
                  aria-label={localize('com_ui_project_decision_remove')}
                >
                  ×
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {canEdit ? (
        <>
          <div className="mt-3 flex items-center gap-2">
            <input
              value={text}
              onChange={(event) => setText(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  void add();
                }
              }}
              maxLength={500}
              placeholder={localize('com_ui_project_decision_placeholder')}
              className="h-9 min-w-0 flex-1 rounded-lg border border-border-light bg-surface-primary px-3 text-sm text-text-primary"
              aria-label={localize('com_ui_project_decision_placeholder')}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void add()}
              disabled={busy || text.trim().length === 0}
            >
              {localize('com_ui_add')}
            </Button>
          </div>
          {failed ? (
            <p role="alert" className="mt-1 text-xs text-text-destructive">
              {localize('com_ui_project_decision_error')}
            </p>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
