import { randomUUID } from 'crypto';
import type { Model } from 'mongoose';
import type {
  IOfficeDocument,
  IOfficeDocumentDocument,
  AddOfficeCommentInput,
  UpdateOfficeCommentInput,
  CreateOfficeDocumentInput,
  UpdateOfficeDocumentInput,
  ListOfficeDocumentsOptions,
  OfficeDocumentKind,
  OfficeExportFormat,
} from '~/types/officeDocument';
import { isValidObjectIdString } from '~/utils/objectId';

export const OFFICE_DOCUMENT_LIST_DEFAULT_LIMIT = 100;
export const OFFICE_DOCUMENT_LIST_MAX_LIMIT = 200;
export const OFFICE_DOCUMENT_TITLE_MAX_LENGTH = 200;
export const OFFICE_COMMENT_TEXT_MAX_LENGTH = 2000;

const DOCUMENT_KINDS: readonly OfficeDocumentKind[] = ['doc', 'slides', 'sheet'];
const EXPORT_FORMATS: readonly OfficeExportFormat[] = ['docx', 'pptx', 'xlsx', 'html', 'pdf'];
const KIND_BY_EXPORT_FORMAT: Partial<Record<OfficeExportFormat, OfficeDocumentKind>> = {
  docx: 'doc',
  pptx: 'slides',
  xlsx: 'sheet',
};

function normalizeLimit(limit: number | undefined): number {
  if (limit == null || !Number.isFinite(limit) || limit <= 0) {
    return OFFICE_DOCUMENT_LIST_DEFAULT_LIMIT;
  }
  return Math.min(Math.floor(limit), OFFICE_DOCUMENT_LIST_MAX_LIMIT);
}

function normalizeTitle(title: unknown, fallback = 'Untitled'): string {
  if (typeof title !== 'string') {
    return fallback;
  }
  const trimmed = title.trim();
  return trimmed.length > 0 ? trimmed.slice(0, OFFICE_DOCUMENT_TITLE_MAX_LENGTH) : fallback;
}

function cloneContent(content: unknown): Record<string, unknown> {
  if (content == null || typeof content !== 'object' || Array.isArray(content)) {
    return {};
  }
  return JSON.parse(JSON.stringify(content)) as Record<string, unknown>;
}

export interface OfficeDocumentMethods {
  createOfficeDocument(input: CreateOfficeDocumentInput): Promise<IOfficeDocument>;
  getOfficeDocument(userId: string, documentId: string): Promise<IOfficeDocument | null>;
  listOfficeDocuments(
    userId: string,
    options?: ListOfficeDocumentsOptions,
  ): Promise<IOfficeDocument[]>;
  updateOfficeDocument(
    userId: string,
    documentId: string,
    patch: UpdateOfficeDocumentInput,
  ): Promise<IOfficeDocument | null>;
  addOfficeComment(
    userId: string,
    documentId: string,
    input: AddOfficeCommentInput,
  ): Promise<IOfficeDocument | null>;
  updateOfficeComment(
    userId: string,
    documentId: string,
    commentId: string,
    input: UpdateOfficeCommentInput,
  ): Promise<IOfficeDocument | null>;
  deleteOfficeComment(
    userId: string,
    documentId: string,
    commentId: string,
    authorId: string,
  ): Promise<IOfficeDocument | null>;
  deleteOfficeDocument(userId: string, documentId: string): Promise<boolean>;
  duplicateOfficeDocument(
    userId: string,
    documentId: string,
    title?: string,
  ): Promise<IOfficeDocument | null>;
  recordOfficeExport(
    userId: string,
    documentId: string,
    format: OfficeExportFormat,
  ): Promise<IOfficeDocument | null>;
}

export function createOfficeDocumentMethods(
  mongoose: typeof import('mongoose'),
): OfficeDocumentMethods {
  const OfficeDocument = (): Model<IOfficeDocumentDocument> =>
    mongoose.models.OfficeDocument as Model<IOfficeDocumentDocument>;

  async function createOfficeDocument(input: CreateOfficeDocumentInput): Promise<IOfficeDocument> {
    if (!isValidObjectIdString(input.user)) {
      throw new Error('A valid user is required');
    }
    if (!DOCUMENT_KINDS.includes(input.kind)) {
      throw new Error('Invalid office document kind');
    }
    const title = normalizeTitle(input.title);
    const created = await OfficeDocument().create({
      user: input.user,
      kind: input.kind,
      title,
      content: cloneContent(input.content),
      exportCount: 0,
    });
    return created.toObject() as IOfficeDocument;
  }

  async function getOfficeDocument(
    userId: string,
    documentId: string,
  ): Promise<IOfficeDocument | null> {
    if (!isValidObjectIdString(userId) || !isValidObjectIdString(documentId)) {
      return null;
    }
    return await OfficeDocument()
      .findOne({ _id: documentId, user: userId })
      .lean<IOfficeDocument>();
  }

  async function listOfficeDocuments(
    userId: string,
    options?: ListOfficeDocumentsOptions,
  ): Promise<IOfficeDocument[]> {
    if (!isValidObjectIdString(userId)) {
      return [];
    }
    const filter: Record<string, unknown> = { user: userId };
    if (options?.kind != null && DOCUMENT_KINDS.includes(options.kind)) {
      filter.kind = options.kind;
    }
    return await OfficeDocument()
      .find(filter)
      .sort({ updatedAt: -1, _id: -1 })
      .limit(normalizeLimit(options?.limit))
      .lean<IOfficeDocument[]>();
  }

  async function updateOfficeDocument(
    userId: string,
    documentId: string,
    patch: UpdateOfficeDocumentInput,
  ): Promise<IOfficeDocument | null> {
    if (!isValidObjectIdString(userId) || !isValidObjectIdString(documentId)) {
      return null;
    }
    const update: Partial<Pick<IOfficeDocument, 'title' | 'content'>> = {};
    if (patch.title !== undefined) {
      update.title = normalizeTitle(patch.title, 'Untitled');
    }
    if (patch.content !== undefined) {
      update.content = cloneContent(patch.content);
    }
    const filter: Record<string, unknown> = { _id: documentId, user: userId };
    if (patch.baseUpdatedAt !== undefined) {
      const expectedUpdatedAt =
        patch.baseUpdatedAt instanceof Date
          ? patch.baseUpdatedAt
          : new Date(String(patch.baseUpdatedAt));
      if (Number.isNaN(expectedUpdatedAt.getTime())) {
        return null;
      }
      filter.updatedAt = expectedUpdatedAt;
    }
    if (Object.keys(update).length === 0) {
      return patch.baseUpdatedAt === undefined
        ? await getOfficeDocument(userId, documentId)
        : await OfficeDocument().findOne(filter).lean<IOfficeDocument>();
    }
    return await OfficeDocument()
      .findOneAndUpdate(filter, { $set: update }, { new: true, runValidators: true })
      .lean<IOfficeDocument>();
  }

  async function addOfficeComment(
    userId: string,
    documentId: string,
    input: AddOfficeCommentInput,
  ): Promise<IOfficeDocument | null> {
    if (!isValidObjectIdString(userId) || !isValidObjectIdString(documentId)) {
      return null;
    }
    const text =
      typeof input.text === 'string'
        ? input.text.trim().slice(0, OFFICE_COMMENT_TEXT_MAX_LENGTH)
        : '';
    const authorId = typeof input.authorId === 'string' ? input.authorId.trim() : '';
    if (!text || !authorId) {
      return null;
    }
    const authorName =
      typeof input.authorName === 'string' ? input.authorName.trim().slice(0, 120) : '';
    const comment = {
      id: randomUUID(),
      authorId,
      authorName,
      text,
      createdAt: new Date(),
    };
    return await OfficeDocument()
      .findOneAndUpdate(
        { _id: documentId, user: userId },
        { $push: { comments: comment } },
        { new: true, runValidators: true },
      )
      .lean<IOfficeDocument>();
  }

  async function updateOfficeComment(
    userId: string,
    documentId: string,
    commentId: string,
    input: UpdateOfficeCommentInput,
  ): Promise<IOfficeDocument | null> {
    if (
      !isValidObjectIdString(userId) ||
      !isValidObjectIdString(documentId) ||
      typeof commentId !== 'string' ||
      commentId.trim() === ''
    ) {
      return null;
    }
    const text =
      typeof input.text === 'string'
        ? input.text.trim().slice(0, OFFICE_COMMENT_TEXT_MAX_LENGTH)
        : '';
    const authorId = typeof input.authorId === 'string' ? input.authorId.trim() : '';
    if (!text || !authorId) {
      return null;
    }
    return await OfficeDocument()
      .findOneAndUpdate(
        {
          _id: documentId,
          user: userId,
          comments: { $elemMatch: { id: commentId, authorId } },
        },
        { $set: { 'comments.$.text': text } },
        { new: true, runValidators: true },
      )
      .lean<IOfficeDocument>();
  }

  async function deleteOfficeComment(
    userId: string,
    documentId: string,
    commentId: string,
    authorId: string,
  ): Promise<IOfficeDocument | null> {
    if (
      !isValidObjectIdString(userId) ||
      !isValidObjectIdString(documentId) ||
      typeof commentId !== 'string' ||
      commentId.trim() === ''
    ) {
      return null;
    }
    const owner = typeof authorId === 'string' ? authorId.trim() : '';
    if (!owner) {
      return null;
    }
    return await OfficeDocument()
      .findOneAndUpdate(
        {
          _id: documentId,
          user: userId,
          comments: { $elemMatch: { id: commentId, authorId: owner } },
        },
        { $pull: { comments: { id: commentId, authorId: owner } } },
        { new: true },
      )
      .lean<IOfficeDocument>();
  }

  async function deleteOfficeDocument(userId: string, documentId: string): Promise<boolean> {
    if (!isValidObjectIdString(userId) || !isValidObjectIdString(documentId)) {
      return false;
    }
    const result = await OfficeDocument().deleteOne({ _id: documentId, user: userId });
    return result.deletedCount === 1;
  }

  async function duplicateOfficeDocument(
    userId: string,
    documentId: string,
    title?: string,
  ): Promise<IOfficeDocument | null> {
    const existing = await getOfficeDocument(userId, documentId);
    if (!existing) {
      return null;
    }
    const suffix = ' (Copy)';
    const baseTitle =
      typeof title === 'string' && title.trim().length > 0
        ? normalizeTitle(title)
        : `${existing.title.slice(0, OFFICE_DOCUMENT_TITLE_MAX_LENGTH - suffix.length)}${suffix}`;
    const created = await OfficeDocument().create({
      user: existing.user,
      kind: existing.kind,
      title: baseTitle,
      content: cloneContent(existing.content),
      exportCount: 0,
    });
    return created.toObject() as IOfficeDocument;
  }

  async function recordOfficeExport(
    userId: string,
    documentId: string,
    format: OfficeExportFormat,
  ): Promise<IOfficeDocument | null> {
    if (
      !isValidObjectIdString(userId) ||
      !isValidObjectIdString(documentId) ||
      !EXPORT_FORMATS.includes(format)
    ) {
      return null;
    }
    const expectedKind = KIND_BY_EXPORT_FORMAT[format];
    return await OfficeDocument()
      .findOneAndUpdate(
        {
          _id: documentId,
          user: userId,
          ...(expectedKind != null && { kind: expectedKind }),
        },
        {
          $set: { lastExportedAt: new Date(), lastExportFormat: format },
          $inc: { exportCount: 1 },
        },
        { new: true },
      )
      .lean<IOfficeDocument>();
  }

  return {
    createOfficeDocument,
    getOfficeDocument,
    listOfficeDocuments,
    updateOfficeDocument,
    addOfficeComment,
    updateOfficeComment,
    deleteOfficeComment,
    deleteOfficeDocument,
    duplicateOfficeDocument,
    recordOfficeExport,
  };
}

export type OfficeDocumentMethodsType = ReturnType<typeof createOfficeDocumentMethods>;
