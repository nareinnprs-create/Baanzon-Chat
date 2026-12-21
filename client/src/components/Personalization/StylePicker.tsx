import { useAtom } from 'jotai';
import { Check, Pencil, Plus, Trash2 } from 'lucide-react';
import { Alert, Button, Input, Label, Spinner, Textarea } from '@librechat/client';
import { PERSONALIZATION_LIMITS, isPersonalizationBuiltinStyleId } from 'librechat-data-provider';
import type { PersonalizationCustomStyle, PersonalizationStyleList } from 'librechat-data-provider';
import type { StyleEditorState } from './atoms';
import {
  indicatorLoadedAtom,
  indicatorProfileAtom,
  personalizationStylesAtom,
  profileDraftAtom,
  styleEditorAtom,
  styleStatusAtom,
} from './atoms';
import {
  createPersonalizationStyle,
  deletePersonalizationStyle,
  getPersonalizationErrorMessage,
  updatePersonalizationStyle,
} from './api';
import { STYLE_DESCRIPTION_KEYS, STYLE_LABEL_KEYS, STYLE_PREVIEW_KEYS } from './styleKeys';
import { useLocalize, type TranslationKeys } from '~/hooks';

function StyleOptionCard({
  value,
  name,
  description,
  preview,
  selected,
  onSelect,
}: {
  value: string;
  name: string;
  description: string;
  preview: string;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <label
      className={`flex cursor-pointer gap-3 rounded-xl border p-3 transition-colors focus-within:ring-2 focus-within:ring-text-primary focus-within:ring-offset-2 focus-within:ring-offset-surface-primary ${
        selected
          ? 'border-border-xheavy bg-surface-active-alt'
          : 'border-border-light bg-surface-primary hover:bg-surface-hover'
      }`}
    >
      <input
        type="radio"
        name="personalization-response-style"
        value={value}
        checked={selected}
        onChange={onSelect}
        className="mt-0.5 size-4 shrink-0"
      />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2 text-sm font-medium text-text-primary">
          {name}
          {selected ? <Check className="size-4 shrink-0" aria-hidden="true" /> : null}
        </span>
        <span className="mt-0.5 block text-xs text-text-secondary">{description}</span>
        <span className="mt-1.5 block rounded-md bg-surface-secondary px-2 py-1 text-xs italic text-text-tertiary">
          {preview}
        </span>
      </span>
    </label>
  );
}

function CustomStyleEditorForm() {
  const localize = useLocalize();
  const [editor, setEditor] = useAtom(styleEditorAtom);
  const [status, setStatus] = useAtom(styleStatusAtom);
  const [, setStyles] = useAtom(personalizationStylesAtom);
  const [, setIndicatorProfile] = useAtom(indicatorProfileAtom);
  const [, setIndicatorLoaded] = useAtom(indicatorLoadedAtom);

  const applyStyles = (nextStyles: PersonalizationStyleList) => {
    setStyles(nextStyles);
    setIndicatorProfile((current) =>
      current ? { ...current, customStyles: nextStyles.custom } : current,
    );
    setIndicatorLoaded(true);
  };

  if (!editor) {
    return null;
  }

  const updateEditor = (patch: Partial<StyleEditorState>) => {
    setEditor((current) => (current ? { ...current, ...patch } : current));
  };

  const handleSave = async () => {
    const name = editor.name.trim();
    const description = editor.description.trim();
    const instructions = editor.instructions.trim();
    if (!name) {
      setStatus({
        state: 'error',
        message: localize('com_ui_personalization_style_name_required'),
      });
      return;
    }
    if (!instructions) {
      setStatus({
        state: 'error',
        message: localize('com_ui_personalization_style_instructions_required'),
      });
      return;
    }
    setStatus({ state: 'saving' });
    try {
      const payload = { name, description, instructions };
      if (editor.mode === 'create') {
        const result = await createPersonalizationStyle(payload);
        applyStyles(result.styles);
        setStatus({
          state: 'success',
          message: localize('com_ui_personalization_style_created'),
        });
      } else if (editor.styleId) {
        const result = await updatePersonalizationStyle(editor.styleId, payload);
        applyStyles(result.styles);
        setStatus({
          state: 'success',
          message: localize('com_ui_personalization_style_updated'),
        });
      }
      setEditor(null);
    } catch (error) {
      setStatus({
        state: 'error',
        message:
          getPersonalizationErrorMessage(error) ?? localize('com_ui_personalization_style_error'),
      });
    }
  };

  const handleCancel = () => {
    setEditor(null);
    setStatus({ state: 'idle' });
  };

  const isSaving = status.state === 'saving';

  return (
    <form
      className="flex flex-col gap-3 rounded-xl border border-border-light bg-surface-primary p-4"
      onSubmit={(event) => {
        event.preventDefault();
        void handleSave();
      }}
      aria-label={
        editor.mode === 'create'
          ? localize('com_ui_personalization_new_style')
          : localize('com_ui_personalization_edit_style')
      }
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="personalization-style-name">
          {localize('com_ui_personalization_style_name')}
        </Label>
        <Input
          id="personalization-style-name"
          value={editor.name}
          onChange={(event) => updateEditor({ name: event.target.value })}
          maxLength={PERSONALIZATION_LIMITS.styleName}
          placeholder={localize('com_ui_personalization_style_name_placeholder')}
          disabled={isSaving}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="personalization-style-description">
          {localize('com_ui_personalization_style_description_label')}
        </Label>
        <Input
          id="personalization-style-description"
          value={editor.description}
          onChange={(event) => updateEditor({ description: event.target.value })}
          maxLength={PERSONALIZATION_LIMITS.styleDescription}
          placeholder={localize('com_ui_personalization_style_description_placeholder')}
          disabled={isSaving}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="personalization-style-instructions">
          {localize('com_ui_personalization_style_instructions')}
        </Label>
        <p className="text-xs text-text-secondary">
          {localize('com_ui_personalization_style_instructions_description')}
        </p>
        <Textarea
          id="personalization-style-instructions"
          value={editor.instructions}
          onChange={(event) => updateEditor({ instructions: event.target.value })}
          maxLength={PERSONALIZATION_LIMITS.styleInstructions}
          rows={4}
          placeholder={localize('com_ui_personalization_style_instructions_placeholder')}
          disabled={isSaving}
          className="bg-surface-primary"
        />
        <span className="text-xs tabular-nums text-text-tertiary">
          {localize('com_ui_personalization_char_count', {
            current: editor.instructions.length,
            max: PERSONALIZATION_LIMITS.styleInstructions,
          })}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" variant="submit" size="sm" disabled={isSaving}>
          {isSaving ? (
            <Spinner className="size-4" />
          ) : (
            localize('com_ui_personalization_save_style')
          )}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={handleCancel} disabled={isSaving}>
          {localize('com_ui_personalization_cancel')}
        </Button>
      </div>
      {status.state === 'error' && status.message ? (
        <Alert variant="error">{status.message}</Alert>
      ) : null}
    </form>
  );
}

export default function StylePicker() {
  const localize = useLocalize();
  const [draft, setDraft] = useAtom(profileDraftAtom);
  const [styles, setStyles] = useAtom(personalizationStylesAtom);
  const [editor, setEditor] = useAtom(styleEditorAtom);
  const [status, setStatus] = useAtom(styleStatusAtom);
  const [, setIndicatorProfile] = useAtom(indicatorProfileAtom);
  const [, setIndicatorLoaded] = useAtom(indicatorLoadedAtom);

  const selectStyle = (value: string) => {
    if (value === 'default' || isPersonalizationBuiltinStyleId(value)) {
      setDraft((current) => ({
        ...current,
        responseStyle: value as typeof current.responseStyle,
        customStyleId: null,
      }));
      return;
    }
    setDraft((current) => ({
      ...current,
      responseStyle: 'custom',
      customStyleId: value,
    }));
  };

  const startCreate = () => {
    setStatus({ state: 'idle' });
    setEditor({ mode: 'create', name: '', description: '', instructions: '' });
  };

  const startEdit = (style: PersonalizationCustomStyle) => {
    setStatus({ state: 'idle' });
    setEditor({
      mode: 'edit',
      styleId: style.id,
      name: style.name,
      description: style.description ?? '',
      instructions: style.instructions,
    });
  };

  const handleDelete = async (style: PersonalizationCustomStyle) => {
    setStatus({ state: 'saving' });
    try {
      const result = await deletePersonalizationStyle(style.id);
      setStyles(result.styles);
      setIndicatorProfile({
        responseStyle: result.profile.responseStyle,
        customStyleId: result.profile.customStyleId,
        applyToNewChats: result.profile.applyToNewChats,
        customStyles: result.styles.custom,
      });
      setIndicatorLoaded(true);
      if (draft.responseStyle === 'custom' && draft.customStyleId === style.id) {
        setDraft((current) => ({
          ...current,
          responseStyle: result.profile.responseStyle,
          customStyleId: result.profile.customStyleId,
        }));
      }
      setStatus({
        state: 'success',
        message: localize('com_ui_personalization_style_deleted'),
      });
    } catch (error) {
      setStatus({
        state: 'error',
        message:
          getPersonalizationErrorMessage(error) ?? localize('com_ui_personalization_style_error'),
      });
    }
  };

  const isSaving = status.state === 'saving';

  return (
    <div className="flex flex-col gap-4">
      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-medium text-text-primary">
          {localize('com_ui_personalization_response_style')}
        </legend>
        <p className="text-xs text-text-secondary">
          {localize('com_ui_personalization_response_style_description')}
        </p>
        <div className="mt-1 grid gap-2 sm:grid-cols-2">
          <StyleOptionCard
            value="default"
            name={localize('com_ui_personalization_style_default')}
            description={localize('com_ui_personalization_style_default_description')}
            preview={localize('com_ui_personalization_style_default_preview')}
            selected={draft.responseStyle === 'default'}
            onSelect={() => selectStyle('default')}
          />
          {styles.builtIn.map((style) => (
            <StyleOptionCard
              key={style.id}
              value={style.id}
              name={localize(STYLE_LABEL_KEYS[style.id] as TranslationKeys)}
              description={localize(STYLE_DESCRIPTION_KEYS[style.id] as TranslationKeys)}
              preview={localize(STYLE_PREVIEW_KEYS[style.id] as TranslationKeys)}
              selected={draft.responseStyle === style.id}
              onSelect={() => selectStyle(style.id)}
            />
          ))}
          {styles.custom.map((style) => (
            <StyleOptionCard
              key={style.id}
              value={style.id}
              name={style.name}
              description={
                style.description ?? localize('com_ui_personalization_custom_style_description')
              }
              preview={style.instructions}
              selected={draft.responseStyle === 'custom' && draft.customStyleId === style.id}
              onSelect={() => selectStyle(style.id)}
            />
          ))}
        </div>
      </fieldset>

      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="text-sm font-medium text-text-primary">
              {localize('com_ui_personalization_custom_styles')}
            </h3>
            <p className="text-xs text-text-secondary">
              {localize('com_ui_personalization_custom_styles_description')}
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={startCreate}
            disabled={isSaving || editor != null}
            aria-label={localize('com_ui_personalization_new_style')}
          >
            <Plus className="size-4" aria-hidden="true" />
            {localize('com_ui_personalization_new_style')}
          </Button>
        </div>
        {styles.custom.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border-light p-3 text-xs text-text-secondary">
            {localize('com_ui_personalization_custom_styles_empty')}
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {styles.custom.map((style) => (
              <li
                key={style.id}
                className="flex items-start justify-between gap-3 rounded-lg border border-border-light bg-surface-primary p-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-text-primary">{style.name}</p>
                  {style.description ? (
                    <p className="mt-0.5 text-xs text-text-secondary">{style.description}</p>
                  ) : null}
                  <p className="mt-1 break-words text-xs text-text-tertiary">
                    {style.instructions}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => startEdit(style)}
                    disabled={isSaving}
                    aria-label={`${localize('com_ui_personalization_edit_style')}: ${style.name}`}
                  >
                    <Pencil className="size-4" aria-hidden="true" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => void handleDelete(style)}
                    disabled={isSaving}
                    aria-label={`${localize('com_ui_personalization_delete_style')}: ${style.name}`}
                  >
                    <Trash2 className="size-4" aria-hidden="true" />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {editor ? <CustomStyleEditorForm /> : null}
        {status.state === 'success' && status.message ? (
          <Alert variant="success" role="status">
            {status.message}
          </Alert>
        ) : null}
        {status.state === 'error' && status.message && !editor ? (
          <Alert variant="error">{status.message}</Alert>
        ) : null}
      </div>
    </div>
  );
}
