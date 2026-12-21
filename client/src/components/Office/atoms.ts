import { atom } from 'jotai';
import type {
  OfficeDocument,
  OfficeDocumentKind,
  OfficeDocumentSummary,
  OfficeExportFormat,
} from './types';

export type OfficeStatus = 'idle' | 'loading' | 'ready' | 'error';
export type OfficeSaveState = 'saved' | 'dirty' | 'saving' | 'error';

/** Feature-owned Jotai state for the Office workspace. */
export const officeKindAtom = atom<OfficeDocumentKind>('doc');
export const officeDocumentsAtom = atom<OfficeDocumentSummary[]>([]);
export const officeActiveDocumentAtom = atom<OfficeDocument | null>(null);
export const officeStatusAtom = atom<OfficeStatus>('idle');
export const officeErrorAtom = atom<string | null>(null);
export const officeSaveStateAtom = atom<OfficeSaveState>('saved');
export const officeExportErrorAtom = atom<string | null>(null);
export const officeExportingAtom = atom<OfficeExportFormat | null>(null);
export const officeAssistOpenAtom = atom<boolean>(false);
export const officeAssistBusyAtom = atom<boolean>(false);
export const officeAssistErrorAtom = atom<string | null>(null);
export const officeAssistNoticeAtom = atom<string | null>(null);
export const officePrintingAtom = atom<boolean>(false);
