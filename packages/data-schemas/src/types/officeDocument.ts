import type { Document, Types } from 'mongoose';

/** The three editable office document families. */
export type OfficeDocumentKind = 'doc' | 'slides' | 'sheet';

/** The binary formats the office exporters can produce. */
export type OfficeExportFormat = 'docx' | 'pptx' | 'xlsx';

/**
 * A user-owned office document (docs, slides or sheets). The kind-specific
 * document model lives in `content`; storage treats it as opaque JSON and the
 * API layer validates it per kind before every write.
 */
export interface IOfficeDocumentComment {
  id: string;
  authorId: string;
  authorName: string;
  text: string;
  createdAt?: Date | string;
}

export interface IOfficeDocument {
  _id?: Types.ObjectId;
  user: Types.ObjectId;
  kind: OfficeDocumentKind;
  title: string;
  content: Record<string, unknown>;
  comments?: IOfficeDocumentComment[];
  lastExportedAt?: Date | null;
  lastExportFormat?: OfficeExportFormat | null;
  exportCount: number;
  tenantId?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface IOfficeDocumentDocument extends Omit<IOfficeDocument, '_id'>, Document {}

export interface CreateOfficeDocumentInput {
  user: string;
  kind: OfficeDocumentKind;
  title: string;
  content?: Record<string, unknown>;
}

export interface UpdateOfficeDocumentInput {
  title?: string;
  content?: Record<string, unknown>;
  /** When set, the update only applies if the stored updatedAt still matches. */
  baseUpdatedAt?: string | Date;
}

export interface AddOfficeCommentInput {
  authorId: string;
  authorName?: string;
  text: string;
}

export interface UpdateOfficeCommentInput {
  authorId: string;
  text: string;
}

export interface ListOfficeDocumentsOptions {
  kind?: OfficeDocumentKind;
  limit?: number;
}
