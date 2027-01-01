import type {
  TDeepResearchPlan,
  TDeepResearchReport,
  TDeepResearchScope,
} from 'librechat-data-provider';
import type { Document, Types } from 'mongoose';

export interface DeepResearchRunStepCursor {
  activeStepId?: string | null;
  completedStepIds?: string[];
  updatedAt?: string;
}

export interface IDeepResearchRun {
  _id?: unknown;
  user: Types.ObjectId;
  topic: string;
  templateId?: string;
  scope?: TDeepResearchScope;
  status: string;
  plan?: TDeepResearchPlan;
  report?: TDeepResearchReport;
  stepCursor?: DeepResearchRunStepCursor;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface IDeepResearchRunDocument extends Omit<IDeepResearchRun, '_id'>, Document {}

export interface CreateDeepResearchRunInput {
  user: string;
  topic: string;
  templateId?: string;
  scope?: TDeepResearchScope;
  status?: string;
  plan?: TDeepResearchPlan;
  report?: TDeepResearchReport;
  stepCursor?: DeepResearchRunStepCursor;
}

export interface UpdateDeepResearchRunInput {
  topic?: string;
  templateId?: string;
  scope?: TDeepResearchScope;
  status?: string;
  plan?: TDeepResearchPlan;
  report?: TDeepResearchReport;
  stepCursor?: DeepResearchRunStepCursor;
}
