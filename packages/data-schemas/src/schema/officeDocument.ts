import { Schema } from 'mongoose';
import type { IOfficeDocumentDocument } from '~/types/officeDocument';

export const OFFICE_DOCUMENT_KINDS = ['doc', 'slides', 'sheet'] as const;
export const OFFICE_EXPORT_FORMATS = ['docx', 'pptx', 'xlsx', 'html', 'pdf'] as const;

const officeCommentSchema = new Schema(
  {
    id: { type: String, required: true },
    authorId: { type: String, required: true },
    authorName: { type: String, default: '' },
    text: { type: String, required: true, maxlength: 2000 },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false },
);

const officeDocumentSchema: Schema<IOfficeDocumentDocument> = new Schema<IOfficeDocumentDocument>(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    kind: {
      type: String,
      enum: OFFICE_DOCUMENT_KINDS,
      required: true,
      index: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    content: {
      type: Schema.Types.Mixed,
      default: () => ({}),
    },
    comments: {
      type: [officeCommentSchema],
      default: () => [],
    },
    lastExportedAt: {
      type: Date,
      default: null,
    },
    lastExportFormat: {
      type: String,
      enum: OFFICE_EXPORT_FORMATS,
      default: null,
    },
    exportCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    tenantId: {
      type: String,
      index: true,
    },
  },
  { timestamps: true, minimize: false },
);

/** Sidebar query: one kind per user, most recently edited first. */
officeDocumentSchema.index({ user: 1, kind: 1, updatedAt: -1, _id: -1 });
officeDocumentSchema.index({ user: 1, updatedAt: -1, _id: -1 });

export default officeDocumentSchema;
