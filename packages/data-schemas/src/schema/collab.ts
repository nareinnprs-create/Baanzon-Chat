import { Schema } from 'mongoose';
import {
  COLLAB_MEMBER_ROLES,
  COLLAB_PRESENCE_STATUSES,
  MAX_COLLAB_ANCHOR_EXCERPT_LENGTH,
  MAX_COLLAB_COMMENT_BODY_LENGTH,
  MAX_COLLAB_DISPLAY_NAME_LENGTH,
  MAX_COLLAB_DRAFT_LENGTH,
  MAX_COLLAB_LINKED_ID_LENGTH,
  MAX_COLLAB_ROOM_DESCRIPTION_LENGTH,
  MAX_COLLAB_ROOM_NAME_LENGTH,
  type ICollabActivityDocument,
  type ICollabCommentDocument,
  type ICollabPresenceDocument,
  type ICollabRoomDocument,
} from '~/types/collab';

const collabAnchorSchema = new Schema(
  {
    kind: { type: String, enum: ['message', 'block'], required: true },
    messageId: { type: String, maxlength: MAX_COLLAB_LINKED_ID_LENGTH },
    blockId: { type: String, maxlength: MAX_COLLAB_LINKED_ID_LENGTH },
    excerpt: { type: String, maxlength: MAX_COLLAB_ANCHOR_EXCERPT_LENGTH },
  },
  { _id: false },
);

const collabDraftSchema = new Schema(
  {
    content: { type: String, default: '', maxlength: MAX_COLLAB_DRAFT_LENGTH },
    revision: { type: Number, default: 0, min: 0 },
    updatedBy: { type: String, default: null },
    updatedAt: { type: Date, default: null },
  },
  { _id: false },
);

const collabMemberSchema = new Schema(
  {
    userId: { type: String, required: true },
    role: { type: String, enum: COLLAB_MEMBER_ROLES, default: 'viewer', required: true },
    addedAt: { type: Date, default: Date.now },
    invitedBy: { type: String },
  },
  { _id: false },
);

export const collabRoomSchema: Schema<ICollabRoomDocument> = new Schema<ICollabRoomDocument>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: MAX_COLLAB_ROOM_NAME_LENGTH,
    },
    description: {
      type: String,
      default: '',
      trim: true,
      maxlength: MAX_COLLAB_ROOM_DESCRIPTION_LENGTH,
    },
    conversationId: {
      type: String,
      default: null,
      maxlength: MAX_COLLAB_LINKED_ID_LENGTH,
    },
    projectId: {
      type: String,
      default: null,
      maxlength: MAX_COLLAB_LINKED_ID_LENGTH,
    },
    workspaceId: {
      type: String,
      default: null,
      maxlength: MAX_COLLAB_LINKED_ID_LENGTH,
    },
    owner: {
      type: String,
      required: true,
      index: true,
    },
    members: {
      type: [collabMemberSchema],
      default: [],
    },
    draft: {
      type: collabDraftSchema,
      default: () => ({ content: '', revision: 0, updatedBy: null, updatedAt: null }),
    },
    eventSeq: {
      type: Number,
      default: 0,
      min: 0,
    },
    lastActivityAt: {
      type: Date,
      default: Date.now,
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

collabRoomSchema.index({ owner: 1, lastActivityAt: -1, _id: -1 });
collabRoomSchema.index({ 'members.userId': 1, lastActivityAt: -1, _id: -1 });
collabRoomSchema.index({ projectId: 1, lastActivityAt: -1 });
collabRoomSchema.index({ conversationId: 1, lastActivityAt: -1 });

export const collabCommentSchema: Schema<ICollabCommentDocument> =
  new Schema<ICollabCommentDocument>(
    {
      roomId: {
        type: String,
        required: true,
        index: true,
      },
      author: {
        type: String,
        required: true,
        index: true,
      },
      body: {
        type: String,
        required: true,
        trim: true,
        maxlength: MAX_COLLAB_COMMENT_BODY_LENGTH,
      },
      parentId: {
        type: String,
        default: null,
      },
      anchor: {
        type: collabAnchorSchema,
        default: null,
      },
      resolved: {
        type: Boolean,
        default: false,
      },
      resolvedBy: {
        type: String,
        default: null,
      },
      resolvedAt: {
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

collabCommentSchema.index({ roomId: 1, createdAt: 1, _id: 1 });
collabCommentSchema.index({ roomId: 1, parentId: 1 });

export const collabPresenceSchema: Schema<ICollabPresenceDocument> =
  new Schema<ICollabPresenceDocument>(
    {
      roomId: {
        type: String,
        required: true,
        index: true,
      },
      userId: {
        type: String,
        required: true,
      },
      displayName: {
        type: String,
        default: '',
        trim: true,
        maxlength: MAX_COLLAB_DISPLAY_NAME_LENGTH,
      },
      status: {
        type: String,
        enum: COLLAB_PRESENCE_STATUSES,
        default: 'active',
        required: true,
      },
      anchor: {
        type: new Schema(
          {
            messageId: { type: String, maxlength: MAX_COLLAB_LINKED_ID_LENGTH },
            blockId: { type: String, maxlength: MAX_COLLAB_LINKED_ID_LENGTH },
          },
          { _id: false },
        ),
        default: null,
      },
      lastSeenAt: {
        type: Date,
        required: true,
        default: Date.now,
      },
      tenantId: {
        type: String,
        index: true,
      },
    },
    { timestamps: true },
  );

collabPresenceSchema.index({ roomId: 1, userId: 1 }, { unique: true });
collabPresenceSchema.index({ roomId: 1, lastSeenAt: -1 });

export const collabActivitySchema: Schema<ICollabActivityDocument> =
  new Schema<ICollabActivityDocument>(
    {
      roomId: {
        type: String,
        required: true,
        index: true,
      },
      seq: {
        type: Number,
        required: true,
        min: 1,
      },
      type: {
        type: String,
        required: true,
        trim: true,
        maxlength: 64,
      },
      actor: {
        type: String,
        required: true,
      },
      payload: {
        type: Schema.Types.Mixed,
        default: () => ({}),
      },
      tenantId: {
        type: String,
        index: true,
      },
    },
    { timestamps: { createdAt: true, updatedAt: false } },
  );

collabActivitySchema.index({ roomId: 1, seq: 1 }, { unique: true });

export default collabRoomSchema;
