import { atom } from 'jotai';
import type { StudyAction, StudyState } from './state';
import { createInitialState, studyReducer } from './state';

/**
 * Feature-owned Jotai state for Study Mode. The active set, selected tab,
 * quiz answers, flashcard position, tutor transcript and progress summary are
 * written and read only by this feature, so they live here rather than in
 * `~/store`. Mount the view under a fresh Jotai `<Provider>` for isolated
 * instances.
 */
export const studyStateAtom = atom<StudyState>(createInitialState());

export const studySetsAtom = atom((get) => get(studyStateAtom).sets);

export const studyActiveSetAtom = atom((get) => get(studyStateAtom).activeSet);

export const studyTabAtom = atom((get) => get(studyStateAtom).tab);

export const dispatchStudyAtom = atom(null, (get, set, action: StudyAction) => {
  set(studyStateAtom, studyReducer(get(studyStateAtom), action));
});
