import { Schema } from 'mongoose';
import {
  MAX_CHAT_PROJECT_INSTRUCTIONS_LENGTH,
  MAX_CHAT_PROJECT_LINKED_ID_LENGTH,
  MAX_CHAT_PROJECT_LINKED_IDS,
  type IChatProjectDocument,
} from '~/types';

const chatProjectSchema: Schema<IChatProjectDocument> = new Schema<IChatProjectDocument>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
      index: true,
    },
    description: {
      type: String,
      default: '',
      trim: true,
      maxlength: 1000,
    },
    instructions: {
      type: String,
      default: '',
      trim: true,
      maxlength: MAX_CHAT_PROJECT_INSTRUCTIONS_LENGTH,
    },
    pinned: {
      type: Boolean,
      default: false,
    },
    knowledgeCollectionIds: {
      type: [{ type: String, maxlength: MAX_CHAT_PROJECT_LINKED_ID_LENGTH }],
      default: [],
      validate: {
        validator: (ids: unknown) =>
          Array.isArray(ids) && ids.length <= MAX_CHAT_PROJECT_LINKED_IDS,
        message: `knowledgeCollectionIds must contain at most ${MAX_CHAT_PROJECT_LINKED_IDS} ids`,
      },
    },
    fileIds: {
      type: [{ type: String, maxlength: MAX_CHAT_PROJECT_LINKED_ID_LENGTH }],
      default: [],
      validate: {
        validator: (ids: unknown) =>
          Array.isArray(ids) && ids.length <= MAX_CHAT_PROJECT_LINKED_IDS,
        message: `fileIds must contain at most ${MAX_CHAT_PROJECT_LINKED_IDS} ids`,
      },
    },
    user: {
      type: String,
      required: true,
      index: true,
    },
    /**
     * Owning workspace (blueprint §57 middle rung of the
     * org -> workspace -> project hierarchy), stored as the workspace ObjectId
     * hex string the way `workspace.organizationId` is passed around.
     *
     * Optional: projects created before workspaces existed carry no value, and
     * a personal project outside any workspace never gets one.
     */
    workspaceId: {
      type: String,
      default: undefined,
    },
    conversationCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    lastConversationAt: {
      type: Date,
      default: null,
      index: true,
    },
    lastConversationId: {
      type: String,
      default: null,
    },
    /**
     * Decisions the project has settled. Kept on the project rather than in a
     * separate collection: a project holds a handful, they are read with the
     * project, and one document avoids a join for every open.
     */
    decisions: {
      type: [
        new Schema(
          {
            text: { type: String, required: true, trim: true, maxlength: 500 },
            decidedAt: { type: Date, default: Date.now },
          },
          { _id: true },
        ),
      ],
      default: [],
    },
    /**
     * Other users the owner shared this project with. `user` stays the owner;
     * a member reads the project and its decisions, and an editor may also edit
     * the project and its decisions. Only the owner manages the list or deletes.
     */
    members: {
      type: [
        new Schema(
          {
            userId: { type: String, required: true },
            role: { type: String, enum: ['viewer', 'editor'], default: 'viewer' },
            addedAt: { type: Date, default: Date.now },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    /** Filed away rather than deleted: an archived project keeps its chats. */
    isArchived: {
      type: Boolean,
      default: false,
    },
    archivedAt: {
      type: Date,
      default: null,
    },
    tenantId: {
      type: String,
      index: true,
    },
  },
  { timestamps: true },
);

chatProjectSchema.index({ user: 1, name: 1, _id: 1 });
chatProjectSchema.index({ user: 1, createdAt: -1, _id: -1 });
chatProjectSchema.index({ user: 1, lastConversationAt: -1, _id: -1 });
/**
 * Workspace-scoped list: every project read is user-scoped (and tenant-scoped by
 * the isolation plugin), so this mirrors the default `{ user, lastConversationAt,
 * _id }` list index with `workspaceId` as its prefix instead of adding a
 * standalone `workspaceId` index no query can use — a query on `workspaceId`
 * alone is never issued, because authorization always narrows to a member.
 *
 * Partial so pre-workspace projects (the field is optional and no backfill runs)
 * never enter the index: they can never match a `workspaceId` equality anyway.
 */
chatProjectSchema.index(
  { workspaceId: 1, user: 1, lastConversationAt: -1, _id: -1 },
  {
    name: 'workspaceId_1_user_1_lastConversationAt_-1__id_-1',
    partialFilterExpression: { workspaceId: { $exists: true } },
  },
);

export default chatProjectSchema;
