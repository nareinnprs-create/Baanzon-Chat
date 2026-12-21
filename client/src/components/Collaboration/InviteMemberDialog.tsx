import { useId, useState, type FormEvent } from 'react';
import { UserMinus } from 'lucide-react';
import { Button, Input, Label, OGDialog, OGDialogTemplate } from '@librechat/client';
import type { CollabMemberRole } from './types';
import { useCollabSessionContext } from './hooks/useCollabSession';
import { collabRoleLabel, getCollabMemberLabel } from './utils';
import { useCollabLocalize } from './localize';

export interface InviteMemberDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export default function InviteMemberDialog({ open, onOpenChange }: InviteMemberDialogProps) {
  const localize = useCollabLocalize();
  const session = useCollabSessionContext();
  const formId = useId();
  const [query, setQuery] = useState('');
  const [role, setRole] = useState<CollabMemberRole>('viewer');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const members = session.room?.members ?? [];
  const ownerId = session.room?.owner;

  const handleInvite = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = query.trim();
    if (!trimmed || busy) {
      return;
    }
    setBusy(true);
    setFailed(false);
    const ok = await session.inviteMember({ user: trimmed, role });
    setBusy(false);
    if (ok) {
      setQuery('');
      setRole('viewer');
      onOpenChange(false);
    } else {
      setFailed(true);
    }
  };

  const handleRemove = async (userId: string) => {
    if (busy) {
      return;
    }
    setBusy(true);
    const ok = await session.removeMember(userId);
    setBusy(false);
    if (!ok) {
      setFailed(true);
    }
  };

  return (
    <OGDialog open={open} onOpenChange={onOpenChange}>
      <OGDialogTemplate
        title={localize('com_ui_collab_invite_title')}
        description={localize('com_ui_collab_invite_description')}
        showCloseButton={false}
        className="w-11/12 max-w-lg"
        main={
          <div className="flex flex-col gap-4">
            <form
              id={formId}
              onSubmit={(event) => void handleInvite(event)}
              className="flex flex-col gap-3"
            >
              <div className="space-y-1.5">
                <Label htmlFor={`${formId}-user`} className="text-xs font-medium text-text-primary">
                  {localize('com_ui_collab_user_email_or_username')}
                </Label>
                <Input
                  id={`${formId}-user`}
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={localize('com_ui_collab_user_email_or_username')}
                  maxLength={200}
                  autoComplete="off"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`${formId}-role`} className="text-xs font-medium text-text-primary">
                  {localize('com_ui_collab_role')}
                </Label>
                <select
                  id={`${formId}-role`}
                  value={role}
                  onChange={(event) => setRole(event.target.value as CollabMemberRole)}
                  className="h-9 w-full rounded-lg border border-border-light bg-surface-primary px-2 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-text-primary"
                >
                  <option value="viewer">{localize('com_ui_collab_role_viewer')}</option>
                  <option value="commenter">{localize('com_ui_collab_role_commenter')}</option>
                  <option value="editor">{localize('com_ui_collab_role_editor')}</option>
                </select>
              </div>
            </form>

            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-text-secondary">
                {localize('com_ui_collab_members')}
              </h3>
              <ul className="flex max-h-56 flex-col gap-1.5 overflow-y-auto">
                {members.map((member) => {
                  const label = getCollabMemberLabel(session.room, member.userId, localize);
                  const canRemove = member.userId !== ownerId && member.role !== 'owner';
                  return (
                    <li
                      key={member.userId}
                      className="flex items-center justify-between gap-2 rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-sm"
                    >
                      <span className="min-w-0 flex-1 truncate text-text-primary">
                        {label}
                        <span className="ml-2 text-xs text-text-secondary">
                          {collabRoleLabel(member.role, localize)}
                        </span>
                      </span>
                      {canRemove && session.canManageMembers && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={busy}
                          onClick={() => void handleRemove(member.userId)}
                          aria-label={localize('com_ui_collab_remove_member_label', {
                            name: label,
                          })}
                        >
                          <UserMinus className="size-3.5" aria-hidden="true" />
                          {localize('com_ui_collab_remove_member')}
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>

            {failed && (
              <p role="alert" className="text-xs text-text-destructive">
                {localize('com_ui_collab_invite_error')}
              </p>
            )}
          </div>
        }
        buttons={
          <Button
            type="submit"
            form={formId}
            variant="default"
            size="sm"
            disabled={busy || query.trim().length === 0}
          >
            {localize('com_ui_collab_send_invite')}
          </Button>
        }
      />
    </OGDialog>
  );
}
