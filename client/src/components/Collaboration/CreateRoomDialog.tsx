import { useEffect, useId, useState, type FormEvent } from 'react';
import { Button, Input, Label, OGDialog, OGDialogTemplate, Textarea } from '@librechat/client';
import type { CollabRoom } from './types';
import { useCollabLocalize } from './localize';
import { createCollabRoom } from './api';

export interface CreateRoomDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultProjectId?: string;
  defaultConversationId?: string;
  onCreated?: (room: CollabRoom) => void;
}

export default function CreateRoomDialog({
  open,
  onOpenChange,
  defaultProjectId = '',
  defaultConversationId = '',
  onCreated,
}: CreateRoomDialogProps) {
  const localize = useCollabLocalize();
  const formId = useId();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [projectId, setProjectId] = useState(defaultProjectId);
  const [conversationId, setConversationId] = useState(defaultConversationId);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!open) {
      return;
    }
    setProjectId(defaultProjectId);
    setConversationId(defaultConversationId);
    setFailed(false);
  }, [defaultConversationId, defaultProjectId, open]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName || busy) {
      return;
    }
    setBusy(true);
    setFailed(false);
    try {
      const response = await createCollabRoom({
        name: trimmedName,
        description: description.trim(),
        projectId: projectId.trim() || null,
        conversationId: conversationId.trim() || null,
      });
      setName('');
      setDescription('');
      onOpenChange(false);
      onCreated?.(response.room);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <OGDialog open={open} onOpenChange={onOpenChange}>
      <OGDialogTemplate
        title={localize('com_ui_collab_create_room_title')}
        showCloseButton={false}
        className="w-11/12 max-w-md"
        main={
          <form
            id={formId}
            onSubmit={(event) => void handleSubmit(event)}
            className="flex flex-col gap-3"
          >
            <div className="space-y-1.5">
              <Label htmlFor={`${formId}-name`} className="text-xs font-medium text-text-primary">
                {localize('com_ui_collab_room_name')}
              </Label>
              <Input
                id={`${formId}-name`}
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder={localize('com_ui_collab_room_name_placeholder')}
                maxLength={120}
              />
            </div>
            <div className="space-y-1.5">
              <Label
                htmlFor={`${formId}-description`}
                className="text-xs font-medium text-text-primary"
              >
                {localize('com_ui_collab_room_description')}{' '}
                <span className="font-normal text-text-secondary">
                  ({localize('com_ui_collab_optional')})
                </span>
              </Label>
              <Textarea
                id={`${formId}-description`}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                placeholder={localize('com_ui_collab_room_description_placeholder')}
                rows={2}
                maxLength={1000}
              />
            </div>
            <div className="space-y-1.5">
              <Label
                htmlFor={`${formId}-project`}
                className="text-xs font-medium text-text-primary"
              >
                {localize('com_ui_collab_linked_project')}{' '}
                <span className="font-normal text-text-secondary">
                  ({localize('com_ui_collab_optional')})
                </span>
              </Label>
              <Input
                id={`${formId}-project`}
                value={projectId}
                onChange={(event) => setProjectId(event.target.value)}
                maxLength={128}
                autoComplete="off"
              />
            </div>
            <div className="space-y-1.5">
              <Label
                htmlFor={`${formId}-conversation`}
                className="text-xs font-medium text-text-primary"
              >
                {localize('com_ui_collab_linked_conversation')}{' '}
                <span className="font-normal text-text-secondary">
                  ({localize('com_ui_collab_optional')})
                </span>
              </Label>
              <Input
                id={`${formId}-conversation`}
                value={conversationId}
                onChange={(event) => setConversationId(event.target.value)}
                maxLength={128}
                autoComplete="off"
              />
            </div>
            {failed && (
              <p role="alert" className="text-xs text-text-destructive">
                {localize('com_ui_collab_error_create_room')}
              </p>
            )}
          </form>
        }
        buttons={
          <Button
            type="submit"
            form={formId}
            variant="default"
            size="sm"
            disabled={busy || name.trim().length === 0}
          >
            {localize('com_ui_collab_create_room')}
          </Button>
        }
      />
    </OGDialog>
  );
}
