import { atom } from 'jotai';

/** Feature-owned state for the image dialog: the tools menu and the composer
 *  intent chip both open it, and the chip can prefill the prompt. */
export const imageGenOpenAtom = atom(false);
export const imageGenPromptAtom = atom('');
