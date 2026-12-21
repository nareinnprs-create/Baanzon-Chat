import { useAtom } from 'jotai';
import { Plus, Trash2 } from 'lucide-react';
import { Button, Input, Label } from '@librechat/client';
import { PERSONALIZATION_LIMITS } from 'librechat-data-provider';
import { profileDraftAtom } from './atoms';
import { useLocalize } from '~/hooks';

export default function PronunciationEditor() {
  const localize = useLocalize();
  const [draft, setDraft] = useAtom(profileDraftAtom);
  const entries = draft.pronunciation;

  const updateEntry = (index: number, patch: { term?: string; pronunciation?: string }) => {
    setDraft((current) => ({
      ...current,
      pronunciation: current.pronunciation.map((entry, entryIndex) =>
        entryIndex === index ? { ...entry, ...patch } : entry,
      ),
    }));
  };

  const addEntry = () => {
    setDraft((current) => ({
      ...current,
      pronunciation: [...current.pronunciation, { term: '', pronunciation: '' }],
    }));
  };

  const removeEntry = (index: number) => {
    setDraft((current) => ({
      ...current,
      pronunciation: current.pronunciation.filter((_, entryIndex) => entryIndex !== index),
    }));
  };

  const atLimit = entries.length >= PERSONALIZATION_LIMITS.maxPronunciation;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-medium text-text-primary">
            {localize('com_ui_personalization_pronunciation')}
          </h3>
          <p className="text-xs text-text-secondary">
            {localize('com_ui_personalization_pronunciation_description')}
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={addEntry}
          disabled={atLimit}
          aria-label={localize('com_ui_personalization_add_pronunciation')}
        >
          <Plus className="size-4" aria-hidden="true" />
          {localize('com_ui_personalization_add_pronunciation')}
        </Button>
      </div>
      {entries.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border-light p-3 text-xs text-text-secondary">
          {localize('com_ui_personalization_pronunciation_empty')}
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {entries.map((entry, index) => {
            const termId = `personalization-pronunciation-term-${index}`;
            const pronunciationId = `personalization-pronunciation-text-${index}`;
            return (
              <li
                key={index}
                className="grid gap-2 rounded-lg border border-border-light bg-surface-primary p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto] sm:items-end"
              >
                <div className="flex flex-col gap-1">
                  <Label htmlFor={termId} className="text-xs text-text-secondary">
                    {localize('com_ui_personalization_pronunciation_term')}
                  </Label>
                  <Input
                    id={termId}
                    value={entry.term}
                    onChange={(event) => updateEntry(index, { term: event.target.value })}
                    maxLength={PERSONALIZATION_LIMITS.pronunciationTerm}
                    placeholder={localize('com_ui_personalization_pronunciation_term')}
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <Label htmlFor={pronunciationId} className="text-xs text-text-secondary">
                    {localize('com_ui_personalization_pronunciation_text')}
                  </Label>
                  <Input
                    id={pronunciationId}
                    value={entry.pronunciation}
                    onChange={(event) => updateEntry(index, { pronunciation: event.target.value })}
                    maxLength={PERSONALIZATION_LIMITS.pronunciationText}
                    placeholder={localize('com_ui_personalization_pronunciation_text')}
                  />
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => removeEntry(index)}
                  aria-label={`${localize('com_ui_personalization_remove_pronunciation')} ${index + 1}`}
                >
                  <Trash2 className="size-4" aria-hidden="true" />
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
