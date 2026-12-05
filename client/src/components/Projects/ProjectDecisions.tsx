import { useState } from 'react';
import { Button } from '@librechat/client';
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
}: {
  projectId: string;
  decisions?: ProjectDecision[];
}) {
  const localize = useLocalize();
  const [items, setItems] = useState<ProjectDecision[]>(decisions ?? []);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const apply = (project: { decisions?: ProjectDecision[] }) => {
    setItems(project.decisions ?? []);
    setFailed(false);
  };

  const add = async () => {
    const trimmed = text.trim();
    if (!trimmed || busy) {
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/projects/${projectId}/decisions`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: trimmed }),
      });
      if (!res.ok) {
        throw new Error(String(res.status));
      }
      const data = (await res.json()) as { project: { decisions?: ProjectDecision[] } };
      apply(data.project);
      setText('');
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (decisionId?: string) => {
    if (!decisionId || busy) {
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/projects/${projectId}/decisions/${decisionId}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (!res.ok) {
        throw new Error(String(res.status));
      }
      const data = (await res.json()) as { project: { decisions?: ProjectDecision[] } };
      apply(data.project);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mt-8" aria-labelledby="project-decisions-heading">
      <h2
        id="project-decisions-heading"
        className="mb-3 flex items-baseline gap-2 text-sm font-medium text-text-primary"
      >
        {localize('com_ui_project_decisions')}
        <span className="tabular-nums text-text-secondary">{items.length}</span>
      </h2>

      {items.length === 0 ? (
        <p className="text-xs text-text-secondary">{localize('com_ui_project_decisions_empty')}</p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {items.map((decision, index) => (
            <li
              key={decision._id ?? `${index}-${decision.text}`}
              className="group flex items-start gap-2 rounded-lg border border-border-light bg-surface-secondary px-3 py-2"
            >
              <span className="mt-0.5 text-xs tabular-nums text-text-tertiary" aria-hidden="true">
                {index + 1}
              </span>
              <span className="min-w-0 flex-1 text-sm text-text-primary">{decision.text}</span>
              <button
                type="button"
                onClick={() => remove(decision._id)}
                disabled={busy}
                className="shrink-0 rounded p-0.5 text-xs text-text-tertiary opacity-0 transition-opacity hover:text-text-destructive focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-text-primary group-hover:opacity-100"
                aria-label={localize('com_ui_project_decision_remove')}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-2 flex items-center gap-2">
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
        <p className="mt-1 text-xs text-text-destructive">
          {localize('com_ui_project_decision_error')}
        </p>
      ) : null}
    </section>
  );
}
