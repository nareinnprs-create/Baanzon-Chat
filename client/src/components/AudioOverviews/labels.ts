import { useCallback } from 'react';
import type { TOptions } from 'i18next';
import type { TranslationKeys } from '~/hooks/useLocalize';
import useLocalize from '~/hooks/useLocalize';
import strings from './i18n.json';

/**
 * i18n key registry for Audio Overviews. The English strings live in
 * `./i18n.json`; the parent wiring promotes the same keys into
 * `client/src/locales/**`. Rendering through `useAudioOverviewLocalize` keeps
 * the flow usable before that promotion lands.
 */
export const AUDIO_OVERVIEW_LABELS = {
  title: 'com_ui_audio_overviews_title',
  description: 'com_ui_audio_overviews_description',
  newOverview: 'com_ui_audio_overviews_new',
  libraryHeading: 'com_ui_audio_overviews_library_heading',
  libraryEmptyTitle: 'com_ui_audio_overviews_library_empty_title',
  libraryEmptyDescription: 'com_ui_audio_overviews_library_empty_description',
  createFirst: 'com_ui_audio_overviews_create_first',
  sourceType: 'com_ui_audio_overviews_source_type',
  sourceChat: 'com_ui_audio_overviews_source_chat',
  sourceProject: 'com_ui_audio_overviews_source_project',
  sourceKnowledge: 'com_ui_audio_overviews_source_knowledge',
  sourcePaste: 'com_ui_audio_overviews_source_paste',
  sourceIdChat: 'com_ui_audio_overviews_source_id_chat',
  sourceIdProject: 'com_ui_audio_overviews_source_id_project',
  sourceIdKnowledge: 'com_ui_audio_overviews_source_id_knowledge',
  sourceIdPlaceholderChat: 'com_ui_audio_overviews_source_id_placeholder_chat',
  sourceIdPlaceholderProject: 'com_ui_audio_overviews_source_id_placeholder_project',
  sourceIdPlaceholderKnowledge: 'com_ui_audio_overviews_source_id_placeholder_knowledge',
  sourceIdHint: 'com_ui_audio_overviews_source_id_hint',
  pasteLabel: 'com_ui_audio_overviews_paste_label',
  pastePlaceholder: 'com_ui_audio_overviews_paste_placeholder',
  titleLabel: 'com_ui_audio_overviews_title_label',
  titlePlaceholder: 'com_ui_audio_overviews_title_placeholder',
  styleLabel: 'com_ui_audio_overviews_style_label',
  styleConversational: 'com_ui_audio_overviews_style_conversational',
  styleEducational: 'com_ui_audio_overviews_style_educational',
  styleNews: 'com_ui_audio_overviews_style_news',
  styleDebate: 'com_ui_audio_overviews_style_debate',
  lengthLabel: 'com_ui_audio_overviews_length_label',
  lengthShort: 'com_ui_audio_overviews_length_short',
  lengthMedium: 'com_ui_audio_overviews_length_medium',
  lengthLong: 'com_ui_audio_overviews_length_long',
  languageLabel: 'com_ui_audio_overviews_language_label',
  create: 'com_ui_audio_overviews_create',
  creating: 'com_ui_audio_overviews_creating',
  cancel: 'com_ui_audio_overviews_cancel',
  createFailed: 'com_ui_audio_overviews_create_failed',
  requiredSourceId: 'com_ui_audio_overviews_required_source_id',
  requiredPaste: 'com_ui_audio_overviews_required_paste',
  playerSelectPrompt: 'com_ui_audio_overviews_player_select_prompt',
  playerSelectDescription: 'com_ui_audio_overviews_player_select_description',
  play: 'com_ui_audio_overviews_play',
  pause: 'com_ui_audio_overviews_pause',
  seekLabel: 'com_ui_audio_overviews_seek_label',
  speedLabel: 'com_ui_audio_overviews_speed_label',
  download: 'com_ui_audio_overviews_download',
  share: 'com_ui_audio_overviews_share',
  shareCopied: 'com_ui_audio_overviews_share_copied',
  shareFailed: 'com_ui_audio_overviews_share_failed',
  delete: 'com_ui_audio_overviews_delete',
  deleteTitle: 'com_ui_audio_overviews_delete_title',
  deleteDescription: 'com_ui_audio_overviews_delete_description',
  confirmDelete: 'com_ui_audio_overviews_confirm_delete',
  regenerate: 'com_ui_audio_overviews_regenerate',
  regenerating: 'com_ui_audio_overviews_regenerating',
  regenerateFailed: 'com_ui_audio_overviews_regenerate_failed',
  deleteFailed: 'com_ui_audio_overviews_delete_failed',
  downloadFailed: 'com_ui_audio_overviews_download_failed',
  transcriptHeading: 'com_ui_audio_overviews_transcript_heading',
  speakerHost: 'com_ui_audio_overviews_speaker_host',
  speakerGuest: 'com_ui_audio_overviews_speaker_guest',
  sourcesHeading: 'com_ui_audio_overviews_sources_heading',
  audioLoadFailed: 'com_ui_audio_overviews_audio_load_failed',
  audioPlaybackError: 'com_ui_audio_overviews_audio_playback_error',
  embedButton: 'com_ui_audio_overviews_embed_button',
  embedCreated: 'com_ui_audio_overviews_embed_created',
} as const;

export type AudioOverviewLabelKey = keyof typeof AUDIO_OVERVIEW_LABELS;

const STRINGS = strings as Record<string, string>;

export const AUDIO_OVERVIEW_FALLBACKS: Record<AudioOverviewLabelKey, string> = Object.fromEntries(
  Object.entries(AUDIO_OVERVIEW_LABELS).map(([name, key]) => [name, STRINGS[key] ?? key]),
) as Record<AudioOverviewLabelKey, string>;

type Localize = (key: TranslationKeys, options?: TOptions) => string;

export function localizeAudioOverviews(
  localize: Localize,
  key: AudioOverviewLabelKey,
  options?: TOptions,
): string {
  const translationKey = AUDIO_OVERVIEW_LABELS[key] as unknown as TranslationKeys;
  return localize(translationKey, {
    defaultValue: AUDIO_OVERVIEW_FALLBACKS[key],
    ...options,
  });
}

export function useAudioOverviewLocalize(): (
  key: AudioOverviewLabelKey,
  options?: TOptions,
) => string {
  const localize = useLocalize();
  return useCallback(
    (key: AudioOverviewLabelKey, options?: TOptions) =>
      localizeAudioOverviews(localize, key, options),
    [localize],
  );
}
