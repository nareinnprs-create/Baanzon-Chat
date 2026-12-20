import { useEffect, useId, useState, type FormEvent } from 'react';
import { Button, Spinner, Textarea } from '@librechat/client';
import { MAX_CHAT_PROJECT_INSTRUCTIONS_LENGTH, toUpdateProjectRequest } from './projectContext';
import { useUpdateProjectMutation } from '~/data-provider';
import { useLocalize } from '~/hooks';

type ProjectInstructionsProps = {
  projectId: string;
  instructions?: string;
  canEdit: boolean;
};

/**
 * Standing project instructions: shown on the Chats tab and edited here.
 * The API returns the updated project, which settles the React Query cache.
 */
export default function ProjectInstructions({
  projectId,
  instructions,
  canEdit,
}: ProjectInstructionsProps) {
  const localize = useLocalize();
  const formId = useId();
  const updateProject = useUpdateProjectMutation();
  const stored = instructions ?? '';
  const [text, setText] = useState(stored);
  const [saved, setSaved] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setText(stored);
  }, [stored]);

  const trimmed = text.trim();
  const isUnchanged = trimmed === stored.trim();

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canEdit || isUnchanged || updateProject.isLoading) {
      return;
    }
    setSaved(false);
    setFailed(false);
    updateProject.mutate(toUpdateProjectRequest(projectId, { instructions: trimmed }), {
      onSuccess: () => setSaved(true),
      onError: () => setFailed(true),
    });
  };

  return (
    <section
      aria-labelledby={`${formId}-heading`}
      className="rounded-2xl border border-border-light bg-surface-secondary p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2
            id={`${formId}-heading`}
            className="text-sm font-semibold tracking-tight text-text-primary"
          >
            {localize('com_ui_project_instructions')}
          </h2>
          <p className="mt-0.5 text-xs leading-relaxed text-text-secondary">
            {localize('com_ui_project_instructions_description')}
          </p>
        </div>
      </div>

      {!canEdit ? (
        <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-text-primary">
          {stored.trim() || localize('com_ui_project_instructions_empty')}
        </p>
      ) : (
        <form onSubmit={handleSubmit} className="mt-3 flex flex-col gap-2">
          <label htmlFor={`${formId}-textarea`} className="sr-only">
            {localize('com_ui_project_instructions')}
          </label>
          <Textarea
            id={`${formId}-textarea`}
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              setSaved(false);
              setFailed(false);
            }}
            rows={6}
            maxLength={MAX_CHAT_PROJECT_INSTRUCTIONS_LENGTH}
            placeholder={localize('com_ui_project_instructions_placeholder')}
            className="min-h-[8rem] bg-surface-primary"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs tabular-nums text-text-tertiary">
              {localize('com_ui_project_instructions_count', {
                current: text.length,
                max: MAX_CHAT_PROJECT_INSTRUCTIONS_LENGTH,
              })}
            </span>
            <div className="flex items-center gap-2">
              {saved ? (
                <span role="status" className="text-xs text-text-secondary">
                  {localize('com_ui_project_instructions_saved')}
                </span>
              ) : null}
              {!isUnchanged ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={updateProject.isLoading}
                  onClick={() => {
                    setText(stored);
                    setFailed(false);
                  }}
                >
                  {localize('com_ui_cancel')}
                </Button>
              ) : null}
              <Button
                type="submit"
                variant="submit"
                size="sm"
                disabled={isUnchanged || updateProject.isLoading}
              >
                {updateProject.isLoading ? <Spinner className="size-4" /> : localize('com_ui_save')}
              </Button>
            </div>
          </div>
          {failed ? (
            <p role="alert" className="text-xs text-text-destructive">
              {localize('com_ui_project_instructions_error')}
            </p>
          ) : null}
        </form>
      )}
    </section>
  );
}
