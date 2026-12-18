import { useCallback, useEffect, useState } from 'react';
import { Button } from '@librechat/client';
import { dataService } from 'librechat-data-provider';
import type { ProjectMember } from 'librechat-data-provider';
import { useLocalize } from '~/hooks';

/**
 * Project members: the owner shares a project with other accounts as viewer or
 * editor. The API enforces owner-only writes; the form is hidden for members.
 */
export default function ProjectMembers({
  projectId,
  isOwner,
}: {
  projectId: string;
  isOwner: boolean;
}) {
  const localize = useLocalize();
  const [members, setMembers] = useState<ProjectMember[]>([]);
  const [query, setQuery] = useState('');
  const [role, setRole] = useState<'viewer' | 'editor'>('viewer');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await dataService.listProjectMembers(projectId);
      setMembers(data.members ?? []);
    } catch {
      setFailed(true);
    }
  }, [projectId]);

  useEffect(() => {
    void load();
  }, [load]);

  const add = async () => {
    const trimmed = query.trim();
    if (!trimmed || busy) {
      return;
    }
    setBusy(true);
    try {
      const data = await dataService.addProjectMember(projectId, trimmed, role);
      setMembers(data.members ?? []);
      setQuery('');
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (userId: string) => {
    if (busy) {
      return;
    }
    setBusy(true);
    try {
      const data = await dataService.removeProjectMember(projectId, userId);
      setMembers(data.members ?? []);
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  const labelFor = (member: ProjectMember) => member.email || member.name || member.userId;

  return (
    <section
      className="mt-8"
      aria-labelledby="project-members-heading"
      data-testid="project-members"
    >
      <h2 id="project-members-heading" className="mb-3 text-sm font-medium text-text-primary">
        {localize('com_ui_project_members')}
      </h2>

      {members.length > 0 && (
        <ul className="mb-3 flex flex-col gap-2">
          {members.map((member) => (
            <li
              key={member.userId}
              className="flex items-center justify-between gap-2 rounded-lg border border-border-light px-3 py-2 text-sm"
            >
              <span className="min-w-0 truncate text-text-primary">
                {labelFor(member)}
                <span className="ml-2 text-xs text-text-secondary">{member.role}</span>
              </span>
              {isOwner && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={() => void remove(member.userId)}
                  aria-label={`${localize('com_ui_project_member_remove')}: ${labelFor(member)}`}
                >
                  {localize('com_ui_project_member_remove')}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      {isOwner && (
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={localize('com_ui_project_member_email')}
            aria-label={localize('com_ui_project_member_email')}
            data-testid="project-member-input"
            className="min-w-0 flex-1 rounded-md border border-border-light bg-surface-primary px-2 py-1 text-sm text-text-primary"
          />
          <select
            value={role}
            onChange={(event) => setRole(event.target.value === 'editor' ? 'editor' : 'viewer')}
            aria-label={localize('com_ui_project_member_role')}
            className="rounded-md border border-border-light bg-surface-primary px-2 py-1 text-sm text-text-primary"
          >
            <option value="viewer">{localize('com_ui_project_member_viewer')}</option>
            <option value="editor">{localize('com_ui_project_member_editor')}</option>
          </select>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy || query.trim() === ''}
            onClick={() => void add()}
            data-testid="project-member-add"
          >
            {localize('com_ui_project_member_add')}
          </Button>
        </div>
      )}

      {failed && (
        <p role="alert" className="mt-2 text-xs text-text-destructive">
          {localize('com_ui_project_member_error')}
        </p>
      )}
    </section>
  );
}
