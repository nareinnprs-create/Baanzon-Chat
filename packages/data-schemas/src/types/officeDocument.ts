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
export interface IOfficeDocument {
  _id?: Types.ObjectId;
  user: Types.ObjectId;
  kind: OfficeDocumentKind;
  title: string;
  content: Record<string, unknown>;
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
}

export interface ListOfficeDocumentsOptions {
  kind?: OfficeDocumentKind;
  limit?: number;
}
