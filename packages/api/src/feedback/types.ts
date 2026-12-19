import type {
  CreateFeedbackInput,
  FeedbackModerationAction,
  FeedbackStatus,
  FeedbackTargetType,
  FeedbackType,
  ListFeedbackOptions,
  UpdateFeedbackInput,
} from '@librechat/data-schemas';
import type { Response } from 'express';
import type { ServerRequest } from '~/types';

/**
 * Storage-shaped feedback row. Kept Mongoose-free so `packages/api` never
 * carries `Types.ObjectId` / `Document` in an exported signature; the injected
 * data-schemas methods return values structurally compatible with this.
 */
export interface FeedbackRecord {
  _id?: unknown;
  userId?: unknown;
  email?: string;
  type: FeedbackType;
  subject: string;
  message: string;
  rating?: number;
  submittedAt?: Date | string;
  status?: FeedbackStatus;
  processedBy?: unknown;
  targetType?: FeedbackTargetType;
  targetId?: string;
  conversationId?: string;
  reason?: string;
  contentSnapshot?: string;
  moderationAction?: FeedbackModerationAction;
  moderatedBy?: unknown;
  moderatedAt?: Date | string;
  moderationNote?: string;
  tenantId?: string;
  createdAt?: Date | string;
  updatedAt?: Date | string;
}

/** Wire shape returned by the feedback API; ids are strings and dates are ISO-8601. */
export interface FeedbackDTO {
  id: string;
  userId?: string;
  email?: string;
  type: FeedbackType;
  subject: string;
  message: string;
  rating?: number;
  submittedAt?: string;
  status: FeedbackStatus;
  processedBy?: string;
  targetType?: FeedbackTargetType;
  targetId?: string;
  conversationId?: string;
  reason?: string;
  contentSnapshot?: string;
  moderationAction?: FeedbackModerationAction;
  moderatedBy?: string;
  moderatedAt?: string;
  moderationNote?: string;
  tenantId?: string;
  createdAt?: string;
  updatedAt?: string;
}

/** `POST /api/feedback` body. `userId` is never accepted from the body. */
export interface FeedbackCreateRequest {
  email?: string;
  type: FeedbackType;
  subject: string;
  message: string;
  rating?: number;
  submittedAt?: Date;
  targetType?: FeedbackTargetType;
  targetId?: string;
  conversationId?: string;
  reason?: string;
  contentSnapshot?: string;
}

/** `PATCH /api/feedback/:id` body. Only triage fields are mutable. */
export interface FeedbackUpdateRequest {
  status?: FeedbackStatus;
  processedBy?: string;
}

/** `GET /api/feedback` query filters. The owner is always the authenticated user. */
export interface FeedbackListQuery {
  type?: FeedbackType;
  status?: FeedbackStatus;
}

/** `POST /api/feedback/admin/:id/moderate` body. */
export interface FeedbackModerateRequest {
  action: FeedbackModerationAction;
  note?: string;
}

/** Plain message-deletion filter for the reported message; the tenant plugin scopes it. */
export interface FeedbackMessageDeleteFilter {
  messageId: string;
  conversationId: string;
  user?: string;
}

export interface FeedbackMessageDeleteResult {
  acknowledged?: boolean;
  deletedCount?: number;
}

/** The subset of `packages/data-schemas` feedback methods the handlers depend on. */
export interface FeedbackDataSource {
  createFeedback(input: CreateFeedbackInput): Promise<FeedbackRecord>;
  getFeedback(feedbackId: string): Promise<FeedbackRecord | null>;
  listFeedback(options?: ListFeedbackOptions): Promise<FeedbackRecord[]>;
  updateFeedback(feedbackId: string, patch: UpdateFeedbackInput): Promise<FeedbackRecord | null>;
  deleteFeedback(feedbackId: string): Promise<boolean>;
  deleteMessages(filter: FeedbackMessageDeleteFilter): Promise<FeedbackMessageDeleteResult>;
}

export interface FeedbackHandlers {
  list: (req: ServerRequest, res: Response) => Promise<Response>;
  get: (req: ServerRequest, res: Response) => Promise<Response>;
  create: (req: ServerRequest, res: Response) => Promise<Response>;
  update: (req: ServerRequest, res: Response) => Promise<Response>;
  delete: (req: ServerRequest, res: Response) => Promise<Response>;
  /** Admin triage queue: every report, not just the caller's own. */
  adminList: (req: ServerRequest, res: Response) => Promise<Response>;
  /** Admin triage: moves any report's status and records the acting admin. */
  adminUpdate: (req: ServerRequest, res: Response) => Promise<Response>;
  /** Admin moderation: removes reported message content or dismisses/resolves a report. */
  adminModerate: (req: ServerRequest, res: Response) => Promise<Response>;
}
