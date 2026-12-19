import type { Document, Types } from 'mongoose';

/** The kind of report a piece of feedback represents. */
export type FeedbackType = 'bug' | 'feature' | 'improvement' | 'general' | 'content_report';

/** The kind of AI-generated content a content report targets. */
export type FeedbackTargetType = 'message' | 'agent' | 'recap' | 'image' | 'research' | 'other';

/** Triage state for a feedback item. */
export type FeedbackStatus = 'open' | 'in_progress' | 'resolved' | 'closed';

/** Moderation action an admin can take on a feedback report. */
export type FeedbackModerationAction = 'remove_content' | 'dismiss' | 'resolve';

/**
 * User-submitted feedback (blueprint §45 `feedback`).
 *
 * May be anonymous (an email with no account) or tied to a user, and carries a
 * triage status a maintainer advances as the report is processed.
 */
export interface IFeedback {
  _id?: Types.ObjectId;
  userId?: Types.ObjectId;
  email?: string;
  type: FeedbackType;
  subject: string;
  message: string;
  rating?: number;
  submittedAt: Date;
  status?: FeedbackStatus;
  processedBy?: Types.ObjectId;
  targetType?: FeedbackTargetType;
  targetId?: string;
  conversationId?: string;
  reason?: string;
  contentSnapshot?: string;
  moderationAction?: FeedbackModerationAction;
  moderatedBy?: Types.ObjectId;
  moderatedAt?: Date;
  moderationNote?: string;
  tenantId?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface IFeedbackDocument extends Omit<IFeedback, '_id'>, Document {}

export interface CreateFeedbackInput {
  userId?: string;
  email?: string;
  type: FeedbackType;
  subject: string;
  message: string;
  rating?: number;
  submittedAt?: Date;
  status?: FeedbackStatus;
  targetType?: FeedbackTargetType;
  targetId?: string;
  conversationId?: string;
  reason?: string;
  contentSnapshot?: string;
  tenantId?: string;
}

export interface UpdateFeedbackInput {
  status?: FeedbackStatus;
  processedBy?: string;
  moderationAction?: FeedbackModerationAction;
  moderatedBy?: string;
  moderatedAt?: Date;
  moderationNote?: string;
}

export interface ListFeedbackOptions {
  type?: FeedbackType;
  status?: FeedbackStatus;
  userId?: string;
  tenantId?: string;
}
