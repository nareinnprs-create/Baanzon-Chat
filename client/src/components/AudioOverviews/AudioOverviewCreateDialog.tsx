import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Alert,
  Button,
  Input,
  Label,
  OGDialog,
  OGDialogTemplate,
  Radio,
  Spinner,
  Textarea,
} from '@librechat/client';
import type {
  AudioOverview,
  AudioOverviewLength,
  AudioOverviewSourceType,
  AudioOverviewStyle,
  CreateAudioOverviewInput,
} from './types';
import type { AudioOverviewsClient } from './api';
import {
  AUDIO_OVERVIEW_LENGTHS,
  AUDIO_OVERVIEW_SOURCE_TYPES,
  AUDIO_OVERVIEW_STYLES,
} from './types';
import { VOICE_LANGUAGES } from '~/components/Voice/languages';
import { useAudioOverviewLocalize } from './labels';

export interface AudioOverviewCreateDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  client: AudioOverviewsClient;
  defaultSourceType?: AudioOverviewSourceType;
  defaultSourceId?: string;
  defaultSourceTitle?: string;
  onCreated?: (overview: AudioOverview) => void;
}

const selectClass =
  'h-9 w-full rounded-lg border border-border-light bg-surface-primary px-3 text-sm text-text-primary disabled:cursor-not-allowed disabled:opacity-50';

const SOURCE_LABEL_KEYS = {
  chat: 'sourceChat',
  project: 'sourceProject',
  knowledge: 'sourceKnowledge',
  paste: 'sourcePaste',
} as const;

const SOURCE_ID_LABEL_KEYS = {
  chat: 'sourceIdChat',
  project: 'sourceIdProject',
  knowledge: 'sourceIdKnowledge',
} as const;

const SOURCE_ID_PLACEHOLDER_KEYS = {
  chat: 'sourceIdPlaceholderChat',
  project: 'sourceIdPlaceholderProject',
  knowledge: 'sourceIdPlaceholderKnowledge',
} as const;

const STYLE_LABEL_KEYS = {
  conversational: 'styleConversational',
  educational: 'styleEducational',
  news: 'styleNews',
  debate: 'styleDebate',
} as const;

const LENGTH_LABEL_KEYS = {
  short: 'lengthShort',
  medium: 'lengthMedium',
  long: 'lengthLong',
} as const;

/**
 * Create dialog for an audio overview: pick the source (current chat, project,
 * knowledge collection or pasted text), style, length and language, then
 * generate. Submitting calls the injected client so the same dialog works in
 * the library, tests and the embedded chat/project entry point.
 */
export default function AudioOverviewCreateDialog({
  open,
  onOpenChange,
  client,
  defaultSourceType,
  defaultSourceId,
  defaultSourceTitle,
  onCreated,
}: AudioOverviewCreateDialogProps) {
  const t = useAudioOverviewLocalize();
  const formId = useId();
  const sourceLabelId = `${formId}-source-label`;
  const [sourceType, setSourceType] = useState<AudioOverviewSourceType>(
    defaultSourceType ?? 'paste',
  );
  const [sourceId, setSourceId] = useState(defaultSourceId ?? '');
  const [text, setText] = useState('');
  const [title, setTitle] = useState('');
  const [style, setStyle] = useState<AudioOverviewStyle>('conversational');
  const [length, setLength] = useState<AudioOverviewLength>('medium');
  const [language, setLanguage] = useState('en');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submittingRef = useRef(false);

  useEffect(() => {
    if (!open) {
      return;
    }
    setSourceType(defaultSourceType ?? 'paste');
    setSourceId(defaultSourceId ?? '');
    setText('');
    setTitle('');
    setStyle('conversational');
    setLength('medium');
    setLanguage('en');
    setError(null);
    setSubmitting(false);
    submittingRef.current = false;
  }, [open, defaultSourceType, defaultSourceId]);

  const sourceOptions = useMemo(
    () =>
      AUDIO_OVERVIEW_SOURCE_TYPES.map((value) => ({
        value,
        label: t(SOURCE_LABEL_KEYS[value]),
      })),
    [t],
  );

  const sourceIdLabelKey = sourceType === 'paste' ? null : SOURCE_ID_LABEL_KEYS[sourceType];
  const sourceIdPlaceholderKey =
    sourceType === 'paste' ? null : SOURCE_ID_PLACEHOLDER_KEYS[sourceType];
  const requiresSourceId = sourceIdLabelKey != null;
  const trimmedText = text.trim();
  const trimmedSourceId = sourceId.trim();
  const isValid = requiresSourceId ? trimmedSourceId.length > 0 : trimmedText.length > 0;
  let validationMessage: string | null = null;
  if (!isValid) {
    validationMessage = requiresSourceId ? t('requiredSourceId') : t('requiredPaste');
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isValid || submittingRef.current) {
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    setError(null);
    const input: CreateAudioOverviewInput = {
      sourceType,
      style,
      length,
      language,
      ...(requiresSourceId ? { sourceId: trimmedSourceId } : { text: trimmedText }),
      ...(title.trim() ? { title: title.trim() } : {}),
    };
    try {
      const overview = await client.create(input);
      submittingRef.current = false;
      setSubmitting(false);
      onOpenChange(false);
      onCreated?.(overview);
    } catch (caught) {
      submittingRef.current = false;
      setSubmitting(false);
      setError(caught instanceof Error && caught.message ? caught.message : t('createFailed'));
    }
  };

  return (
    <OGDialog open={open} onOpenChange={(next) => !submitting && onOpenChange(next)}>
      <OGDialogTemplate
        title={t('newOverview')}
        description={
          defaultSourceTitle ? `${t('sourceType')}: ${defaultSourceTitle}` : t('description')
        }
        showCloseButton={false}
        showCancelButton={!submitting}
        className="w-11/12 max-w-lg"
        main={
          <form
            id={formId}
            onSubmit={handleSubmit}
            className="flex max-h-[65vh] flex-col gap-4 overflow-y-auto pr-1"
          >
            <div className="space-y-2">
              <Label id={sourceLabelId} className="text-sm font-medium text-text-primary">
                {t('sourceType')}
              </Label>
              <Radio
                aria-labelledby={sourceLabelId}
                value={sourceType}
                onChange={(value) => setSourceType(value as AudioOverviewSourceType)}
                options={sourceOptions}
                fullWidth={true}
                wrap={true}
                disabled={submitting}
              />
            </div>

            {sourceIdLabelKey != null && sourceIdPlaceholderKey != null ? (
              <div className="space-y-2">
                <Label
                  htmlFor={`${formId}-source-id`}
                  className="text-sm font-medium text-text-primary"
                >
                  {t(sourceIdLabelKey)}
                </Label>
                <Input
                  id={`${formId}-source-id`}
                  value={sourceId}
                  onChange={(event) => setSourceId(event.target.value)}
                  placeholder={t(sourceIdPlaceholderKey)}
                  disabled={submitting}
                  className="w-full"
                />
                <p className="text-xs text-text-secondary">{t('sourceIdHint')}</p>
              </div>
            ) : (
              <div className="space-y-2">
                <Label
                  htmlFor={`${formId}-paste`}
                  className="text-sm font-medium text-text-primary"
                >
                  {t('pasteLabel')}
                </Label>
                <Textarea
                  id={`${formId}-paste`}
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                  placeholder={t('pastePlaceholder')}
                  rows={5}
                  maxLength={50000}
                  disabled={submitting}
                  className="min-h-[7rem] bg-transparent"
                />
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor={`${formId}-title`} className="text-sm font-medium text-text-primary">
                {t('titleLabel')}
              </Label>
              <Input
                id={`${formId}-title`}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder={t('titlePlaceholder')}
                maxLength={200}
                disabled={submitting}
                className="w-full"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="flex flex-col gap-1.5">
                <Label
                  htmlFor={`${formId}-style`}
                  className="text-xs font-medium text-text-secondary"
                >
                  {t('styleLabel')}
                </Label>
                <select
                  id={`${formId}-style`}
                  value={style}
                  onChange={(event) => setStyle(event.target.value as AudioOverviewStyle)}
                  disabled={submitting}
                  className={selectClass}
                >
                  {AUDIO_OVERVIEW_STYLES.map((value) => (
                    <option key={value} value={value}>
                      {t(STYLE_LABEL_KEYS[value])}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label
                  htmlFor={`${formId}-length`}
                  className="text-xs font-medium text-text-secondary"
                >
                  {t('lengthLabel')}
                </Label>
                <select
                  id={`${formId}-length`}
                  value={length}
                  onChange={(event) => setLength(event.target.value as AudioOverviewLength)}
                  disabled={submitting}
                  className={selectClass}
                >
                  {AUDIO_OVERVIEW_LENGTHS.map((value) => (
                    <option key={value} value={value}>
                      {t(LENGTH_LABEL_KEYS[value])}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label
                  htmlFor={`${formId}-language`}
                  className="text-xs font-medium text-text-secondary"
                >
                  {t('languageLabel')}
                </Label>
                <select
                  id={`${formId}-language`}
                  value={language}
                  onChange={(event) => setLanguage(event.target.value)}
                  disabled={submitting}
                  className={selectClass}
                >
                  {VOICE_LANGUAGES.map((entry) => (
                    <option key={entry.code} value={entry.code}>
                      {entry.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {error != null ? <Alert variant="error">{error}</Alert> : null}
            {validationMessage != null && !submitting ? (
              <p className="text-xs text-text-secondary" role="status">
                {validationMessage}
              </p>
            ) : null}
          </form>
        }
        buttons={
          <Button
            type="submit"
            form={formId}
            variant="submit"
            disabled={!isValid || submitting}
            aria-label={t('create')}
            className="active:scale-[0.96]"
          >
            {submitting ? (
              <>
                <Spinner className="size-4" aria-hidden="true" />
                {t('creating')}
              </>
            ) : (
              t('create')
            )}
          </Button>
        }
      />
    </OGDialog>
  );
}
