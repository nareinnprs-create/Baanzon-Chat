/* eslint-disable no-nested-ternary -- compact save/reset status branches */
import { useEffect, useId } from 'react';
import { useAtom } from 'jotai';
import { Eye, RotateCcw, Save } from 'lucide-react';
import { Alert, Button, Label, Spinner, Switch, Textarea } from '@librechat/client';
import {
  PERSONALIZATION_LIMITS,
  type PersonalizationPronunciation,
  type PersonalizationSavedInfo,
  type UserPersonalizationProfile,
  type UserPersonalizationProfileUpdate,
} from 'librechat-data-provider';
import {
  indicatorLoadedAtom,
  indicatorProfileAtom,
  personalizationStylesAtom,
  previewErrorAtom,
  previewPromptAtom,
  previewStatusAtom,
  profileDraftAtom,
  profileLoadErrorAtom,
  profileLoadStatusAtom,
  profileSaveStatusAtom,
  resetStatusAtom,
  styleEditorAtom,
  styleStatusAtom,
} from './atoms';
import {
  getPersonalizationErrorMessage,
  getPersonalizationProfile,
  previewPersonalizationPrompt,
  resetPersonalizationProfile,
  updatePersonalizationProfile,
} from './api';
import { useLocalize, type TranslationKeys } from '~/hooks';
import PronunciationEditor from './PronunciationEditor';
import SavedInfoEditor from './SavedInfoEditor';
import StylePicker from './StylePicker';

function cloneProfile(profile: UserPersonalizationProfile): UserPersonalizationProfile {
  return {
    ...profile,
    savedInfo: profile.savedInfo.map((entry) => ({ ...entry })),
    pronunciation: profile.pronunciation.map((entry) => ({ ...entry })),
  };
}

type DraftValidation =
  | { ok: true; payload: UserPersonalizationProfileUpdate }
  | { ok: false; errorKey: string };

export default function PersonalizationSettings() {
  const localize = useLocalize();
  const instructionsId = useId();
  const instructionsDescriptionId = useId();
  const applySwitchId = useId();
  const applyDescriptionId = useId();

  const [draft, setDraft] = useAtom(profileDraftAtom);
  const [loadStatus, setLoadStatus] = useAtom(profileLoadStatusAtom);
  const [loadError, setLoadError] = useAtom(profileLoadErrorAtom);
  const [saveStatus, setSaveStatus] = useAtom(profileSaveStatusAtom);
  const [resetStatus, setResetStatus] = useAtom(resetStatusAtom);
  const [styles, setStyles] = useAtom(personalizationStylesAtom);
  const [, setStyleEditor] = useAtom(styleEditorAtom);
  const [, setStyleStatus] = useAtom(styleStatusAtom);
  const [previewPrompt, setPreviewPrompt] = useAtom(previewPromptAtom);
  const [previewStatus, setPreviewStatus] = useAtom(previewStatusAtom);
  const [previewError, setPreviewError] = useAtom(previewErrorAtom);
  const [, setIndicatorProfile] = useAtom(indicatorProfileAtom);
  const [, setIndicatorLoaded] = useAtom(indicatorLoadedAtom);

  const syncIndicator = (
    profile: UserPersonalizationProfile,
    customStyles: typeof styles.custom,
  ) => {
    setIndicatorProfile({
      responseStyle: profile.responseStyle,
      customStyleId: profile.customStyleId,
      applyToNewChats: profile.applyToNewChats,
      customStyles,
    });
    setIndicatorLoaded(true);
  };

  const loadProfile = async () => {
    setLoadStatus('loading');
    setLoadError(null);
    try {
      const data = await getPersonalizationProfile();
      setStyles(data.styles);
      setDraft(cloneProfile(data.profile));
      syncIndicator(data.profile, data.styles.custom);
      setLoadStatus('ready');
    } catch (error) {
      setLoadError(
        getPersonalizationErrorMessage(error) ?? localize('com_ui_personalization_load_error'),
      );
      setLoadStatus('error');
    }
  };

  useEffect(() => {
    if (loadStatus !== 'idle') {
      return;
    }
    void loadProfile();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadStatus]);

  const validateDraft = (): DraftValidation => {
    const customInstructions = draft.customInstructions.trim();
    if (customInstructions.length > PERSONALIZATION_LIMITS.customInstructions) {
      return { ok: false, errorKey: 'com_ui_personalization_error_instructions_too_long' };
    }
    if (
      draft.responseStyle === 'custom' &&
      (!draft.customStyleId || !styles.custom.some((style) => style.id === draft.customStyleId))
    ) {
      return { ok: false, errorKey: 'com_ui_personalization_error_custom_style_required' };
    }

    const savedInfo: PersonalizationSavedInfo[] = [];
    const seenInfoKeys = new Set<string>();
    for (const entry of draft.savedInfo) {
      const key = entry.key.trim();
      const value = entry.value.trim();
      if (!key && !value) {
        continue;
      }
      if (!key || !value) {
        return { ok: false, errorKey: 'com_ui_personalization_error_saved_info_incomplete' };
      }
      const normalizedKey = key.toLowerCase();
      if (seenInfoKeys.has(normalizedKey)) {
        return { ok: false, errorKey: 'com_ui_personalization_error_saved_info_duplicate' };
      }
      seenInfoKeys.add(normalizedKey);
      savedInfo.push({ key, value });
    }

    const pronunciation: PersonalizationPronunciation[] = [];
    const seenTerms = new Set<string>();
    for (const entry of draft.pronunciation) {
      const term = entry.term.trim();
      const pronunciationText = entry.pronunciation.trim();
      if (!term && !pronunciationText) {
        continue;
      }
      if (!term || !pronunciationText) {
        return { ok: false, errorKey: 'com_ui_personalization_error_pronunciation_incomplete' };
      }
      const normalizedTerm = term.toLowerCase();
      if (seenTerms.has(normalizedTerm)) {
        return { ok: false, errorKey: 'com_ui_personalization_error_pronunciation_duplicate' };
      }
      seenTerms.add(normalizedTerm);
      pronunciation.push({ term, pronunciation: pronunciationText });
    }

    return {
      ok: true,
      payload: {
        customInstructions,
        responseStyle: draft.responseStyle,
        customStyleId: draft.responseStyle === 'custom' ? draft.customStyleId : null,
        applyToNewChats: draft.applyToNewChats,
        savedInfo,
        pronunciation,
      },
    };
  };

  const clearTransientStatuses = () => {
    if (saveStatus.state === 'success' || saveStatus.state === 'error') {
      setSaveStatus({ state: 'idle' });
    }
    if (resetStatus.state === 'success' || resetStatus.state === 'error') {
      setResetStatus({ state: 'idle' });
    }
  };

  const updateDraft = (patch: Partial<UserPersonalizationProfile>) => {
    clearTransientStatuses();
    setDraft((current) => ({ ...current, ...patch }));
  };

  const handleSave = async () => {
    const validation = validateDraft();
    if (!validation.ok) {
      setSaveStatus({ state: 'error', message: localize(validation.errorKey as TranslationKeys) });
      return;
    }
    setSaveStatus({ state: 'saving' });
    setResetStatus({ state: 'idle' });
    try {
      const result = await updatePersonalizationProfile(validation.payload);
      setDraft(cloneProfile(result.profile));
      setStyles(result.styles);
      syncIndicator(result.profile, result.styles.custom);
      setSaveStatus({ state: 'success', message: localize('com_ui_personalization_saved') });
    } catch (error) {
      setSaveStatus({
        state: 'error',
        message:
          getPersonalizationErrorMessage(error) ?? localize('com_ui_personalization_save_error'),
      });
    }
  };

  const handleReset = async () => {
    setResetStatus({ state: 'saving' });
    setSaveStatus({ state: 'idle' });
    try {
      const result = await resetPersonalizationProfile();
      setDraft(cloneProfile(result.profile));
      setStyles(result.styles);
      syncIndicator(result.profile, result.styles.custom);
      setStyleEditor(null);
      setStyleStatus({ state: 'idle' });
      setPreviewPrompt('');
      setPreviewStatus('idle');
      setPreviewError(null);
      setResetStatus({ state: 'success', message: localize('com_ui_personalization_reset_done') });
    } catch (error) {
      setResetStatus({
        state: 'error',
        message:
          getPersonalizationErrorMessage(error) ?? localize('com_ui_personalization_reset_error'),
      });
    }
  };

  const handlePreview = async () => {
    const validation = validateDraft();
    if (!validation.ok) {
      setPreviewStatus('error');
      setPreviewError(localize(validation.errorKey as TranslationKeys));
      setPreviewPrompt('');
      return;
    }
    setPreviewStatus('loading');
    setPreviewError(null);
    try {
      const result = await previewPersonalizationPrompt({
        ...validation.payload,
        customStyles: styles.custom.map((style) => ({
          id: style.id,
          name: style.name,
          ...(style.description ? { description: style.description } : {}),
          instructions: style.instructions,
        })),
      });
      setPreviewPrompt(result.prompt);
      setPreviewStatus('success');
    } catch (error) {
      setPreviewPrompt('');
      setPreviewError(
        getPersonalizationErrorMessage(error) ?? localize('com_ui_personalization_preview_error'),
      );
      setPreviewStatus('error');
    }
  };

  const isSaving = saveStatus.state === 'saving' || resetStatus.state === 'saving';
  const isPreviewing = previewStatus === 'loading';

  return (
    <section
      aria-labelledby="personalization-settings-heading"
      className="flex flex-col gap-5"
      data-testid="personalization-settings"
    >
      <div>
        <h2
          id="personalization-settings-heading"
          className="text-base font-semibold text-text-primary"
        >
          {localize('com_ui_personalization_title')}
        </h2>
        <p className="mt-0.5 text-xs text-text-secondary">
          {localize('com_ui_personalization_description')}
        </p>
      </div>

      {loadStatus === 'idle' || loadStatus === 'loading' ? (
        <div className="flex items-center gap-2 text-sm text-text-secondary" role="status">
          <Spinner className="size-4" />
          {localize('com_ui_personalization_loading')}
        </div>
      ) : null}

      {loadStatus === 'error' ? (
        <div className="flex flex-col gap-3">
          <Alert variant="error">
            {loadError ?? localize('com_ui_personalization_load_error')}
          </Alert>
          <Button type="button" variant="outline" size="sm" onClick={() => void loadProfile()}>
            {localize('com_ui_personalization_retry')}
          </Button>
        </div>
      ) : null}

      {loadStatus === 'ready' ? (
        <>
          <div className="flex items-start justify-between gap-4 rounded-xl border border-border-light bg-surface-primary p-3">
            <div>
              <Label
                id={`${applySwitchId}-label`}
                htmlFor={applySwitchId}
                className="text-sm font-medium text-text-primary"
              >
                {localize('com_ui_personalization_apply_to_new_chats')}
              </Label>
              <p id={applyDescriptionId} className="mt-1 text-xs text-text-secondary">
                {localize('com_ui_personalization_apply_to_new_chats_description')}
              </p>
            </div>
            <Switch
              id={applySwitchId}
              checked={draft.applyToNewChats}
              onCheckedChange={(checked) => updateDraft({ applyToNewChats: checked })}
              aria-labelledby={`${applySwitchId}-label`}
              aria-describedby={applyDescriptionId}
              disabled={isSaving}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor={instructionsId} className="text-sm font-medium text-text-primary">
              {localize('com_ui_personalization_custom_instructions')}
            </Label>
            <p id={instructionsDescriptionId} className="text-xs text-text-secondary">
              {localize('com_ui_personalization_custom_instructions_description')}
            </p>
            <Textarea
              id={instructionsId}
              value={draft.customInstructions}
              onChange={(event) => updateDraft({ customInstructions: event.target.value })}
              maxLength={PERSONALIZATION_LIMITS.customInstructions}
              rows={6}
              placeholder={localize('com_ui_personalization_custom_instructions_placeholder')}
              aria-describedby={`${instructionsDescriptionId} ${instructionsId}-count`}
              className="min-h-[8rem] bg-surface-primary"
              disabled={isSaving}
            />
            <span
              id={`${instructionsId}-count`}
              className="text-xs tabular-nums text-text-tertiary"
            >
              {localize('com_ui_personalization_char_count', {
                current: draft.customInstructions.length,
                max: PERSONALIZATION_LIMITS.customInstructions,
              })}
            </span>
          </div>

          <StylePicker />

          <SavedInfoEditor />

          <PronunciationEditor />

          <div className="flex flex-col gap-2 rounded-xl border border-border-light bg-surface-primary p-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-medium text-text-primary">
                  {localize('com_ui_personalization_preview')}
                </h3>
                <p className="text-xs text-text-secondary">
                  {localize('com_ui_personalization_preview_description')}
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handlePreview()}
                disabled={isPreviewing || isSaving}
              >
                {isPreviewing ? (
                  <Spinner className="size-4" />
                ) : (
                  <Eye className="size-4" aria-hidden="true" />
                )}
                {isPreviewing
                  ? localize('com_ui_personalization_preview_loading')
                  : localize('com_ui_personalization_preview_button')}
              </Button>
            </div>
            {previewStatus === 'error' && previewError ? (
              <Alert variant="error">{previewError}</Alert>
            ) : null}
            {previewStatus === 'success' ? (
              previewPrompt ? (
                <pre
                  className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-surface-secondary p-3 text-xs text-text-primary"
                  aria-live="polite"
                  data-testid="personalization-preview"
                >
                  {previewPrompt}
                </pre>
              ) : (
                <p className="text-xs text-text-secondary" role="status">
                  {localize('com_ui_personalization_preview_empty')}
                </p>
              )
            ) : null}
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="submit"
                size="sm"
                onClick={() => void handleSave()}
                disabled={isSaving}
                data-testid="personalization-save"
              >
                {saveStatus.state === 'saving' ? (
                  <Spinner className="size-4" />
                ) : (
                  <Save className="size-4" aria-hidden="true" />
                )}
                {saveStatus.state === 'saving'
                  ? localize('com_ui_personalization_saving')
                  : localize('com_ui_personalization_save')}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleReset()}
                disabled={isSaving}
                data-testid="personalization-reset"
              >
                {resetStatus.state === 'saving' ? (
                  <Spinner className="size-4" />
                ) : (
                  <RotateCcw className="size-4" aria-hidden="true" />
                )}
                {localize('com_ui_personalization_reset')}
              </Button>
            </div>
            {saveStatus.state === 'success' && saveStatus.message ? (
              <Alert variant="success" role="status">
                {saveStatus.message}
              </Alert>
            ) : null}
            {saveStatus.state === 'error' && saveStatus.message ? (
              <Alert variant="error">{saveStatus.message}</Alert>
            ) : null}
            {resetStatus.state === 'success' && resetStatus.message ? (
              <Alert variant="success" role="status">
                {resetStatus.message}
              </Alert>
            ) : null}
            {resetStatus.state === 'error' && resetStatus.message ? (
              <Alert variant="error">{resetStatus.message}</Alert>
            ) : null}
          </div>
        </>
      ) : null}
    </section>
  );
}
