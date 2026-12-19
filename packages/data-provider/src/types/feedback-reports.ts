/** In-app user feedback reports (distinct from per-message feedback tags). */
export type TFeedbackReportType = 'bug' | 'feature' | 'improvement' | 'general' | 'content_report';

export type TContentReportTargetType =
  | 'message'
  | 'agent'
  | 'recap'
  | 'image'
  | 'research'
  | 'other';

export type TFeedbackReportStatus = 'open' | 'in_progress' | 'resolved' | 'closed';

export type TFeedbackModerationAction = 'remove_content' | 'dismiss' | 'resolve';

export interface TModerateFeedbackReport {
  action: TFeedbackModerationAction;
  note?: string;
}

/** Wire shape of `GET /api/feedback` rows; ids are strings, dates ISO-8601. */
export interface TFeedbackReport {
  id: string;
  userId?: string;
  email?: string;
  type: TFeedbackReportType;
  subject: string;
  message: string;
  rating?: number;
  submittedAt?: string;
  status: TFeedbackReportStatus;
  processedBy?: string;
  targetType?: TContentReportTargetType;
  targetId?: string;
  conversationId?: string;
  reason?: string;
  contentSnapshot?: string;
  moderationAction?: TFeedbackModerationAction;
  moderatedBy?: string;
  moderatedAt?: string;
  moderationNote?: string;
  tenantId?: string;
  createdAt?: string;
  updatedAt?: string;
}

/** `POST /api/feedback` body; the server attributes the report to the caller. */
export interface TCreateFeedbackReport {
  type: TFeedbackReportType;
  subject: string;
  message: string;
  rating?: number;
  targetType?: TContentReportTargetType;
  targetId?: string;
  conversationId?: string;
  reason?: string;
  contentSnapshot?: string;
}

/** `PATCH /api/feedback/admin/:id` body; only triage fields are mutable. */
export interface TUpdateFeedbackReport {
  status?: TFeedbackReportStatus;
}

export interface TFeedbackReportListParams {
  type?: TFeedbackReportType;
  status?: TFeedbackReportStatus;
}

export type TFeedbackReportsResponse = { feedback: TFeedbackReport[] };
