import type { Response } from 'express';
import type { ServerRequest } from '~/types';

export type OfficeDocumentKind = 'doc' | 'slides' | 'sheet';
export type OfficeNativeExportFormat = 'docx' | 'pptx' | 'xlsx';
export type OfficeExportFormat = OfficeNativeExportFormat | 'html' | 'pdf';

/* ------------------------------------------------------------------ Docs */

export type DocBlockType = 'heading' | 'paragraph' | 'list' | 'code' | 'table' | 'image' | 'link';

export interface DocBlock {
  id: string;
  type: DocBlockType;
  /** heading / paragraph / code / link label. */
  text: string;
  /** heading level, 1-3. */
  level?: 1 | 2 | 3;
  /** list items. */
  items?: string[];
  /** list ordering. */
  ordered?: boolean;
  /** code language label (informational). */
  language?: string;
  /** table cells, row-major; the first row is rendered as a header row. */
  rows?: string[][];
  /** image or link target. */
  url?: string;
  /** image alt text. */
  alt?: string;
  /** image/table caption. */
  caption?: string;
}

export interface DocContent {
  blocks: DocBlock[];
}

/* ---------------------------------------------------------------- Slides */

export type SlideLayout = 'title' | 'bullets' | 'section' | 'image';

export interface SlideImage {
  url: string;
  alt?: string;
}

export interface Slide {
  id: string;
  layout: SlideLayout;
  title: string;
  bullets: string[];
  notes?: string;
  image?: SlideImage | null;
}

export interface SlidesContent {
  slides: Slide[];
}

/* ---------------------------------------------------------------- Sheets */

export interface SheetColumn {
  id: string;
  label: string;
}

export interface SheetRow {
  id: string;
  /** Raw cell text keyed by column id. Values beginning with `=` are formulas. */
  cells: Record<string, string>;
}

export interface SheetContent {
  columns: SheetColumn[];
  rows: SheetRow[];
}

/* ------------------------------------------------------------- Persistence */

export interface OfficeDocumentCommentRecord {
  id?: string;
  authorId?: string;
  authorName?: string;
  text?: string;
  createdAt?: Date | string;
}

export interface OfficeDocumentCommentDTO {
  id: string;
  authorId: string;
  authorName: string;
  text: string;
  createdAt: string | null;
}

export interface OfficeDocumentRecord {
  _id?: unknown;
  id?: string;
  user?: unknown;
  kind: OfficeDocumentKind;
  title: string;
  content?: Record<string, unknown>;
  comments?: OfficeDocumentCommentRecord[];
  lastExportedAt?: Date | string | null;
  lastExportFormat?: OfficeExportFormat | null;
  exportCount?: number;
  createdAt?: Date | string;
  updatedAt?: Date | string;
}

export interface OfficeDocumentDTO {
  id: string;
  kind: OfficeDocumentKind;
  title: string;
  content: Record<string, unknown>;
  comments: OfficeDocumentCommentDTO[];
  lastExportedAt: string | null;
  lastExportFormat: OfficeExportFormat | null;
  exportCount: number;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface OfficeDocumentSummary {
  id: string;
  kind: OfficeDocumentKind;
  title: string;
  itemCount: number;
  lastExportedAt: string | null;
  lastExportFormat: OfficeExportFormat | null;
  exportCount: number;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface OfficeDocumentDataSource {
  createOfficeDocument(input: {
    user: string;
    kind: OfficeDocumentKind;
    title: string;
    content: Record<string, unknown>;
  }): Promise<OfficeDocumentRecord>;
  getOfficeDocument(userId: string, documentId: string): Promise<OfficeDocumentRecord | null>;
  listOfficeDocuments(
    userId: string,
    options?: { kind?: OfficeDocumentKind; limit?: number },
  ): Promise<OfficeDocumentRecord[]>;
  updateOfficeDocument(
    userId: string,
    documentId: string,
    patch: { title?: string; content?: Record<string, unknown>; baseUpdatedAt?: string },
  ): Promise<OfficeDocumentRecord | null>;
  addOfficeComment(
    userId: string,
    documentId: string,
    input: { authorId: string; authorName?: string; text: string },
  ): Promise<OfficeDocumentRecord | null>;
  updateOfficeComment(
    userId: string,
    documentId: string,
    commentId: string,
    input: { authorId: string; text: string },
  ): Promise<OfficeDocumentRecord | null>;
  deleteOfficeComment(
    userId: string,
    documentId: string,
    commentId: string,
    authorId: string,
  ): Promise<OfficeDocumentRecord | null>;
  deleteOfficeDocument(userId: string, documentId: string): Promise<boolean>;
  duplicateOfficeDocument(
    userId: string,
    documentId: string,
    title?: string,
  ): Promise<OfficeDocumentRecord | null>;
  recordOfficeExport(
    userId: string,
    documentId: string,
    format: OfficeExportFormat,
  ): Promise<OfficeDocumentRecord | null>;
}

/* ------------------------------------------------------------------- AI */

export type OfficeAssistAction = 'generate' | 'rewrite';

export interface OfficeAssistInput {
  kind: OfficeDocumentKind;
  action: OfficeAssistAction;
  prompt: string;
  content?: Record<string, unknown>;
}

export interface OfficeAssistResult {
  kind: OfficeDocumentKind;
  action: OfficeAssistAction;
  content: Record<string, unknown>;
  source: 'model' | 'deterministic';
  fallback: boolean;
  explanation: string;
}

/** The completion seam shared with Deep Research; absent means deterministic output. */
export interface OfficeAssistLlm {
  complete(prompt: string, signal: AbortSignal): Promise<string>;
}

export type OfficeAssistRunner = (input: OfficeAssistInput) => Promise<OfficeAssistResult>;

/* ------------------------------------------------------------- Handlers */

export interface OfficeHandlersDeps extends OfficeDocumentDataSource {
  assist?: OfficeAssistRunner;
}

export interface OfficeHandlers {
  listDocuments: (req: ServerRequest, res: Response) => Promise<Response>;
  createDocument: (req: ServerRequest, res: Response) => Promise<Response>;
  getDocument: (req: ServerRequest, res: Response) => Promise<Response>;
  updateDocument: (req: ServerRequest, res: Response) => Promise<Response>;
  deleteDocument: (req: ServerRequest, res: Response) => Promise<Response>;
  duplicateDocument: (req: ServerRequest, res: Response) => Promise<Response>;
  exportDocument: (req: ServerRequest, res: Response) => Promise<Response>;
  importDocument: (req: ServerRequest, res: Response) => Promise<Response>;
  addComment: (req: ServerRequest, res: Response) => Promise<Response>;
  updateComment: (req: ServerRequest, res: Response) => Promise<Response>;
  deleteComment: (req: ServerRequest, res: Response) => Promise<Response>;
  assist: (req: ServerRequest, res: Response) => Promise<Response>;
}

export const OFFICE_MIME_TYPES: Record<OfficeNativeExportFormat, string> = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

export const OFFICE_EXPORT_FORMAT_BY_KIND: Record<OfficeDocumentKind, OfficeNativeExportFormat> = {
  doc: 'docx',
  slides: 'pptx',
  sheet: 'xlsx',
};
