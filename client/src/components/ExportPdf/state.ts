import { atom } from 'jotai';
import type { ExportDocument, ExportPdfScope, ExportPdfStatus, ExportTemplate } from './types';

/**
 * Whether the export dialog is open. The host writes it (⌘/Ctrl+Shift+P, close)
 * and the dialog reads it, so it is feature-owned Jotai state.
 */
export const exportPdfDialogOpenAtom = atom(false);

/** Whole-conversation or a single message. */
export const exportPdfScopeAtom = atom<ExportPdfScope>('conversation');

/** The message chosen when {@link exportPdfScopeAtom} is `message`. */
export const exportPdfSelectedMessageIdAtom = atom<string | null>(null);

/** The messages chosen when {@link exportPdfScopeAtom} is `selection`. */
export const exportPdfSelectedMessageIdsAtom = atom<string[]>([]);

/** Which branded layout the printed document uses. */
export const exportPdfTemplateAtom = atom<ExportTemplate>('report');

/** Whether inline citations and the source list are printed. */
export const exportPdfIncludeCitationsAtom = atom(true);

/** Whether the branded header and footer are printed. */
export const exportPdfIncludeBrandingAtom = atom(true);

/** Lifecycle of the current (or last) print run. */
export const exportPdfStatusAtom = atom<ExportPdfStatus>('idle');

/** Localized failure text for the `error` status. */
export const exportPdfErrorAtom = atom<string | null>(null);

/**
 * The document currently mounted in the print portal. Held here rather than in
 * component state because the portal outlives the dialog: the run closes the
 * dialog's content behind the print layer and clears this when printing ends.
 */
export const exportPdfDocumentAtom = atom<ExportDocument | null>(null);
