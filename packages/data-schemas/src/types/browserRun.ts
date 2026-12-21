import type { Document } from 'mongoose';

export const BROWSER_RUN_STATUSES = [
  'pending_approval',
  'approved',
  'running',
  'completed',
  'failed',
  'cancelled',
  'rejected',
] as const;

export type BrowserRunStatus = (typeof BROWSER_RUN_STATUSES)[number];

export const BROWSER_STEP_STATUSES = [
  'pending',
  'running',
  'completed',
  'failed',
  'cancelled',
] as const;

export type BrowserStepStatus = (typeof BROWSER_STEP_STATUSES)[number];

export const BROWSER_ACTION_TYPES = [
  'navigate',
  'click',
  'type',
  'select',
  'scroll',
  'wait',
  'extractText',
  'extractLinks',
  'extractTables',
  'screenshot',
  'goBack',
  'goForward',
  'openTab',
  'switchTab',
  'closeTab',
  'listTabs',
  'fillForm',
] as const;

export type BrowserActionType = (typeof BROWSER_ACTION_TYPES)[number];

export interface BrowserFormField {
  selector: string;
  value: string;
}

export interface BrowserAction {
  type: BrowserActionType;
  url?: string;
  selector?: string;
  text?: string;
  value?: string;
  option?: string;
  direction?: 'up' | 'down';
  amount?: number;
  ms?: number;
  tabId?: string;
  fields?: BrowserFormField[];
  submitSelector?: string;
  fullPage?: boolean;
}

export interface BrowserLink {
  text: string;
  href: string;
}

export interface BrowserTable {
  headers: string[];
  rows: string[][];
}

export interface BrowserTabInfo {
  id: string;
  url: string;
  title: string;
  active: boolean;
}

export interface BrowserStepResult {
  url?: string;
  title?: string;
  text?: string;
  links?: BrowserLink[];
  tables?: BrowserTable[];
  tabs?: BrowserTabInfo[];
  screenshotPath?: string;
  screenshotUrl?: string;
}

export interface BrowserStepLog {
  at: string;
  level: 'info' | 'warn' | 'error';
  message: string;
}

export interface BrowserRunStep {
  id: string;
  index: number;
  title: string;
  action: BrowserAction;
  status: BrowserStepStatus;
  result?: BrowserStepResult | null;
  error?: string | null;
  logs: BrowserStepLog[];
  startedAt?: Date | null;
  finishedAt?: Date | null;
  durationMs?: number | null;
}

export interface BrowserApproval {
  id: string;
  decision: 'approved' | 'rejected';
  userId: string;
  at: string;
  note?: string | null;
}

export interface BrowserRunResults {
  text?: string;
  links?: BrowserLink[];
  tables?: BrowserTable[];
  screenshots?: string[];
  finalUrl?: string;
  title?: string;
}

export interface IBrowserRun {
  _id?: unknown;
  userId: string;
  goal: string;
  startUrl?: string | null;
  status: BrowserRunStatus;
  steps: BrowserRunStep[];
  approvals: BrowserApproval[];
  results?: BrowserRunResults | null;
  error?: string | null;
  startedAt?: Date | null;
  finishedAt?: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface IBrowserRunDocument extends Omit<IBrowserRun, '_id'>, Document {}

export interface CreateBrowserRunInput {
  userId: string;
  goal: string;
  startUrl?: string | null;
  steps: BrowserRunStep[];
}

export interface ListBrowserRunsParams {
  status?: BrowserRunStatus;
  limit?: number;
}

export interface BrowserStepPatch {
  status?: BrowserStepStatus;
  result?: BrowserStepResult | null;
  error?: string | null;
  logs?: BrowserStepLog[];
  startedAt?: Date | null;
  finishedAt?: Date | null;
  durationMs?: number | null;
}

export interface UpdateBrowserRunStepInput {
  userId: string;
  runId: string;
  stepId: string;
  patch: BrowserStepPatch;
}

export interface CompleteBrowserRunInput {
  userId: string;
  runId: string;
  status: 'completed' | 'failed' | 'cancelled';
  results?: BrowserRunResults | null;
  error?: string | null;
  finishedAt?: Date;
}
