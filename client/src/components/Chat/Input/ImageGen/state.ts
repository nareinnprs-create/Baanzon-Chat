import { atom } from 'jotai';

/** Feature-owned state for the image dialog: the tools menu and the composer
 *  intent chip both open it, and the chip can prefill the prompt. */
export const imageGenOpenAtom = atom(false);
export const imageGenPromptAtom = atom('');

/** A gallery image the user chose to reuse as a reference. Held as the served
 *  URL; the dialog fetches the bytes when it next opens. */
export const imageGenReferenceAtom = atom<string | null>(null);
