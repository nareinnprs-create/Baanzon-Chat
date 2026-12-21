import { atom } from 'jotai';
import type {
  PersonalizationCustomStyle,
  PersonalizationStyleList,
  UserPersonalizationProfile,
} from 'librechat-data-provider';

export type PersonalizationStatusState = 'idle' | 'loading' | 'saving' | 'success' | 'error';

export interface PersonalizationStatus {
  state: PersonalizationStatusState;
  message?: string;
}

export interface StyleEditorState {
  mode: 'create' | 'edit';
  styleId?: string;
  name: string;
  description: string;
  instructions: string;
}

export const createDefaultProfileDraft = (): UserPersonalizationProfile => ({
  customInstructions: '',
  responseStyle: 'default',
  customStyleId: null,
  applyToNewChats: true,
  savedInfo: [],
  pronunciation: [],
});

export const createDefaultStyleList = (): PersonalizationStyleList => ({
  builtIn: [],
  custom: [],
});

export const profileDraftAtom = atom<UserPersonalizationProfile>(createDefaultProfileDraft());
export const profileLoadStatusAtom = atom<'idle' | 'loading' | 'ready' | 'error'>('idle');
export const profileLoadErrorAtom = atom<string | null>(null);
export const profileSaveStatusAtom = atom<PersonalizationStatus>({ state: 'idle' });
export const resetStatusAtom = atom<PersonalizationStatus>({ state: 'idle' });
export const personalizationStylesAtom = atom<PersonalizationStyleList>(createDefaultStyleList());
export const styleEditorAtom = atom<StyleEditorState | null>(null);
export const styleStatusAtom = atom<PersonalizationStatus>({ state: 'idle' });
export const previewPromptAtom = atom<string>('');
export const previewStatusAtom = atom<'idle' | 'loading' | 'success' | 'error'>('idle');
export const previewErrorAtom = atom<string | null>(null);

export const indicatorProfileAtom = atom<{
  responseStyle: UserPersonalizationProfile['responseStyle'];
  customStyleId: string | null;
  applyToNewChats: boolean;
  customStyles: PersonalizationCustomStyle[];
} | null>(null);
export const indicatorLoadedAtom = atom<boolean>(false);
