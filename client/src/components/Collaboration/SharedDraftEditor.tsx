import { useEffect, useId, useRef, useState } from 'react';
import { FileText, Save } from 'lucide-react';
import { Alert, Button, Label, Textarea } from '@librechat/client';
import { useCollabSessionContext } from './hooks/useCollabSession';
import { useCollabLocalize } from './localize';
import { cn } from '~/utils';

export interface SharedDraftEditorProps {
  className?: string;
}

export default function SharedDraftEditor({ className }: SharedDraftEditorProps) {
  const localize = useCollabLocalize();
  const session = useCollabSessionContext();
  const draft = session.room?.draft;
  const canEditDraft = session.canEditDraft;
  const draftConflict = session.draftConflict;
  const fieldId = useId();

  const [value, setValue] = useState(draft?.content ?? '');
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const dirtyRef = useRef(false);
  const lastRevisionRef = useRef<number>(-1);
  const baseRevisionRef = useRef<number>(draft?.revision ?? 0);

  const draftContent = draft?.content ?? '';
  const draftRevision = draft?.revision ?? 0;

  useEffect(() => {
    if (!draft) {
      return;
    }
    if (draftConflict) {
      lastRevisionRef.current = draftRevision;
      baseRevisionRef.current = draftRevision;
      setValue(draftContent);
      setDirty(false);
      dirtyRef.current = false;
      return;
    }
    if (draftRevision !== lastRevisionRef.current) {
      lastRevisionRef.current = draftRevision;
      if (!dirtyRef.current) {
        baseRevisionRef.current = draftRevision;
        setValue(draftContent);
        setDirty(false);
      }
    }
  }, [draft, draftContent, draftConflict, draftRevision]);

  const handleSave = async () => {
    if (!canEditDraft || saving || !dirty) {
      return;
    }
    setSaving(true);
    const result = await session.saveDraft(value, baseRevisionRef.current);
    setSaving(false);
    if (result === 'saved') {
      setDirty(false);
      dirtyRef.current = false;
      baseRevisionRef.current = lastRevisionRef.current;
      void session.setPresence('active');
    } else if (result === 'conflict') {
      setDirty(false);
      dirtyRef.current = false;
    }
  };

  const handleChange = (nextValue: string) => {
    if (!dirtyRef.current) {
      baseRevisionRef.current = draftRevision;
    }
    setValue(nextValue);
    setDirty(true);
    dirtyRef.current = true;
    if (canEditDraft) {
      void session.setPresence('editing');
    }
  };

  return (
    <section
      aria-labelledby={`${fieldId}-heading`}
      className={cn(
        'flex flex-col gap-3 rounded-2xl border border-border-light bg-surface-secondary p-4 sm:p-5',
        className,
      )}
      data-testid="collab-draft-editor"
    >
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2
            id={`${fieldId}-heading`}
            className="flex items-center gap-2 text-sm font-semibold tracking-tight text-text-primary"
          >
            <FileText className="size-4 text-text-secondary" aria-hidden="true" />
            {localize('com_ui_collab_draft')}
          </h2>
          <p className="mt-0.5 text-xs leading-relaxed text-text-secondary">
            {localize('com_ui_collab_draft_description')}
          </p>
        </div>
        <span className="rounded-full border border-border-light bg-surface-tertiary px-2 py-0.5 text-[11px] font-medium tabular-nums text-text-secondary">
          {localize('com_ui_collab_draft_revision', { revision: draftRevision })}
        </span>
      </header>

      {draftConflict && (
        <Alert variant="warning" data-testid="collab-draft-conflict">
          {localize('com_ui_collab_draft_conflict')}
        </Alert>
      )}

      {!canEditDraft && (
        <p className="text-xs text-text-secondary">{localize('com_ui_collab_draft_read_only')}</p>
      )}

      <Label htmlFor={`${fieldId}-textarea`} className="text-xs font-medium text-text-primary">
        {localize('com_ui_collab_draft_label')}
      </Label>
      <Textarea
        id={`${fieldId}-textarea`}
        value={value}
        onChange={(event) => handleChange(event.target.value)}
        onBlur={() => void session.setPresence('active')}
        onKeyDown={(event) => {
          if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
            event.preventDefault();
            void handleSave();
          }
        }}
        placeholder={localize('com_ui_collab_draft_placeholder')}
        readOnly={!canEditDraft}
        rows={12}
        maxLength={100000}
        className="min-h-48 w-full font-mono text-sm"
      />

      <footer className="flex flex-wrap items-center justify-between gap-2">
        <span role="status" aria-live="polite" className="text-xs text-text-secondary">
          {!dirty && draft && !saving ? localize('com_ui_collab_draft_saved') : ''}
        </span>
        <Button
          type="button"
          variant="default"
          size="sm"
          onClick={() => void handleSave()}
          disabled={!canEditDraft || !dirty || saving}
        >
          <Save className="size-3.5" aria-hidden="true" />
          {saving ? localize('com_ui_collab_saving_draft') : localize('com_ui_collab_save_draft')}
        </Button>
      </footer>
    </section>
  );
}
