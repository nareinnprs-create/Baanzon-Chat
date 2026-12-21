import { useAtom } from 'jotai';
import { Plus, Trash2 } from 'lucide-react';
import { Button, Input, Label } from '@librechat/client';
import { PERSONALIZATION_LIMITS } from 'librechat-data-provider';
import { profileDraftAtom } from './atoms';
import { useLocalize } from '~/hooks';

export default function SavedInfoEditor() {
  const localize = useLocalize();
  const [draft, setDraft] = useAtom(profileDraftAtom);
  const entries = draft.savedInfo;

  const updateEntry = (index: number, patch: { key?: string; value?: string }) => {
    setDraft((current) => ({
      ...current,
      savedInfo: current.savedInfo.map((entry, entryIndex) =>
        entryIndex === index ? { ...entry, ...patch } : entry,
      ),
    }));
  };

  const addEntry = () => {
    setDraft((current) => ({
      ...current,
      savedInfo: [...current.savedInfo, { key: '', value: '' }],
    }));
  };

  const removeEntry = (index: number) => {
    setDraft((current) => ({
      ...current,
      savedInfo: current.savedInfo.filter((_, entryIndex) => entryIndex !== index),
    }));
  };

  const atLimit = entries.length >= PERSONALIZATION_LIMITS.maxSavedInfo;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-medium text-text-primary">
            {localize('com_ui_personalization_saved_info')}
          </h3>
          <p className="text-xs text-text-secondary">
            {localize('com_ui_personalization_saved_info_description')}
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={addEntry}
          disabled={atLimit}
          aria-label={localize('com_ui_personalization_add_info')}
        >
          <Plus className="size-4" aria-hidden="true" />
          {localize('com_ui_personalization_add_info')}
        </Button>
      </div>
      {entries.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border-light p-3 text-xs text-text-secondary">
          {localize('com_ui_personalization_saved_info_empty')}
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {entries.map((entry, index) => {
            const keyId = `personalization-saved-info-key-${index}`;
            const valueId = `personalization-saved-info-value-${index}`;
            return (
              <li
                key={index}
                className="grid gap-2 rounded-lg border border-border-light bg-surface-primary p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto] sm:items-end"
              >
                <div className="flex flex-col gap-1">
                  <Label htmlFor={keyId} className="text-xs text-text-secondary">
                    {localize('com_ui_personalization_saved_info_key')}
                  </Label>
                  <Input
                    id={keyId}
                    value={entry.key}
                    onChange={(event) => updateEntry(index, { key: event.target.value })}
                    maxLength={PERSONALIZATION_LIMITS.savedInfoKey}
                    placeholder={localize('com_ui_personalization_saved_info_key')}
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <Label htmlFor={valueId} className="text-xs text-text-secondary">
                    {localize('com_ui_personalization_saved_info_value')}
                  </Label>
                  <Input
                    id={valueId}
                    value={entry.value}
                    onChange={(event) => updateEntry(index, { value: event.target.value })}
                    maxLength={PERSONALIZATION_LIMITS.savedInfoValue}
                    placeholder={localize('com_ui_personalization_saved_info_value')}
                  />
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => removeEntry(index)}
                  aria-label={`${localize('com_ui_personalization_remove_info')} ${index + 1}`}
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
