/* eslint-disable no-nested-ternary -- compact history mapping branches */
export interface ImageEditImageRecord {
  fileId?: string;
  url: string;
  mime: string;
  bytes?: number;
  width?: number;
  height?: number;
  seed?: number | null;
  revisedPrompt?: string;
}

export interface ImageEditRecordInput {
  user: string;
  operation: string;
  prompt: string;
  revisedPrompt?: string;
  seed?: number | null;
  model?: string;
  provider?: string;
  sourceFileId?: string;
  conversationId?: string;
  images: ImageEditImageRecord[];
}

export interface ImageEditRecord extends ImageEditRecordInput {
  id: string;
  createdAt?: string;
}

/**
 * Edit history records. The schema is registered lazily so existing deployments
 * do not need a model-registry entry; every query is scoped by owner id.
 */
export function createImageEditMethods(mongoose: typeof import('mongoose')): {
  createImageEdit: (record: ImageEditRecordInput) => Promise<ImageEditRecord>;
  listImageEdits: (userId: string, limit?: number) => Promise<ImageEditRecord[]>;
} {
  function getModel() {
    if (mongoose.models.ImageEdit) {
      return mongoose.models.ImageEdit;
    }
    const schema = new mongoose.Schema(
      {
        user: { type: String, required: true, index: true },
        operation: { type: String, required: true },
        prompt: { type: String, default: '' },
        revisedPrompt: { type: String },
        seed: { type: Number, default: null },
        model: { type: String },
        provider: { type: String },
        sourceFileId: { type: String },
        conversationId: { type: String },
        images: [
          {
            _id: false,
            fileId: { type: String },
            url: { type: String, required: true },
            mime: { type: String, required: true },
            bytes: { type: Number },
            width: { type: Number },
            height: { type: Number },
            seed: { type: Number, default: null },
            revisedPrompt: { type: String },
          },
        ],
      },
      { timestamps: true, collection: 'image_edits' },
    );
    return mongoose.models.ImageEdit || mongoose.model('ImageEdit', schema);
  }

  async function createImageEdit(record: ImageEditRecordInput): Promise<ImageEditRecord> {
    const ImageEdit = getModel();
    const doc = await ImageEdit.create(record);
    const plain = doc.toObject() as Record<string, unknown>;
    return {
      ...record,
      id: String(plain._id ?? ''),
      createdAt:
        plain.createdAt instanceof Date
          ? plain.createdAt.toISOString()
          : typeof plain.createdAt === 'string'
            ? plain.createdAt
            : undefined,
    };
  }

  async function listImageEdits(userId: string, limit = 24): Promise<ImageEditRecord[]> {
    const ImageEdit = getModel();
    const bounded = Math.min(50, Math.max(1, Math.floor(Number.isFinite(limit) ? limit : 24)));
    const rows = await ImageEdit.find({ user: userId })
      .sort({ createdAt: -1 })
      .limit(bounded)
      .lean<Array<Record<string, unknown>>>();
    return rows.map((row) => ({
      user: String(row.user ?? userId),
      operation: String(row.operation ?? ''),
      prompt: String(row.prompt ?? ''),
      revisedPrompt: typeof row.revisedPrompt === 'string' ? row.revisedPrompt : undefined,
      seed: typeof row.seed === 'number' ? row.seed : null,
      model: typeof row.model === 'string' ? row.model : undefined,
      provider: typeof row.provider === 'string' ? row.provider : undefined,
      sourceFileId: typeof row.sourceFileId === 'string' ? row.sourceFileId : undefined,
      conversationId: typeof row.conversationId === 'string' ? row.conversationId : undefined,
      images: Array.isArray(row.images) ? (row.images as ImageEditImageRecord[]) : [],
      id: String(row._id ?? ''),
      createdAt:
        row.createdAt instanceof Date
          ? row.createdAt.toISOString()
          : typeof row.createdAt === 'string'
            ? row.createdAt
            : undefined,
    }));
  }

  return { createImageEdit, listImageEdits };
}

export type ImageEditMethods = ReturnType<typeof createImageEditMethods>;
