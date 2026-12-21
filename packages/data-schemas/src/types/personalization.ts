import type {
  PersonalizationCustomStyle,
  PersonalizationPronunciation,
  PersonalizationResponseStyleId,
  PersonalizationSavedInfo,
  StatefulCodeEnvironment,
} from 'librechat-data-provider';

/** Per-user personalization stored on the user document. */
export interface UserPersonalization {
  memories?: boolean;
  statefulCodeEnvironment?: StatefulCodeEnvironment;
  customInstructions?: string;
  responseStyle?: PersonalizationResponseStyleId;
  customStyleId?: string | null;
  applyToNewChats?: boolean;
  savedInfo?: PersonalizationSavedInfo[];
  pronunciation?: PersonalizationPronunciation[];
  customStyles?: PersonalizationCustomStyle[];
}

/** Fields the personalization endpoints may write; memories/statefulCodeEnvironment stay untouched. */
export interface UserPersonalizationUpdate {
  customInstructions?: string;
  responseStyle?: PersonalizationResponseStyleId;
  customStyleId?: string | null;
  applyToNewChats?: boolean;
  savedInfo?: PersonalizationSavedInfo[];
  pronunciation?: PersonalizationPronunciation[];
  customStyles?: PersonalizationCustomStyle[];
}
