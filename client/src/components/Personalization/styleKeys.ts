import type { PersonalizationBuiltinStyleId } from 'librechat-data-provider';

export const STYLE_LABEL_KEYS: Record<PersonalizationBuiltinStyleId, string> = {
  concise: 'com_ui_personalization_style_concise',
  detailed: 'com_ui_personalization_style_detailed',
  tutor: 'com_ui_personalization_style_tutor',
  friendly: 'com_ui_personalization_style_friendly',
  formal: 'com_ui_personalization_style_formal',
  creative: 'com_ui_personalization_style_creative',
};

export const STYLE_DESCRIPTION_KEYS: Record<PersonalizationBuiltinStyleId, string> = {
  concise: 'com_ui_personalization_style_concise_description',
  detailed: 'com_ui_personalization_style_detailed_description',
  tutor: 'com_ui_personalization_style_tutor_description',
  friendly: 'com_ui_personalization_style_friendly_description',
  formal: 'com_ui_personalization_style_formal_description',
  creative: 'com_ui_personalization_style_creative_description',
};

export const STYLE_PREVIEW_KEYS: Record<PersonalizationBuiltinStyleId, string> = {
  concise: 'com_ui_personalization_style_concise_preview',
  detailed: 'com_ui_personalization_style_detailed_preview',
  tutor: 'com_ui_personalization_style_tutor_preview',
  friendly: 'com_ui_personalization_style_friendly_preview',
  formal: 'com_ui_personalization_style_formal_preview',
  creative: 'com_ui_personalization_style_creative_preview',
};
