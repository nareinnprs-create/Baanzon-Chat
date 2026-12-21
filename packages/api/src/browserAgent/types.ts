import type { Response } from 'express';
import type { BrowserAgentSettings } from './config';
import type { ServerRequest } from '~/types/http';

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

export interface BrowserPlanStep {
  id: string;
  index?: number;
  title: string;
  action: BrowserAction;
  status: BrowserStepStatus;
}

export interface BrowserRunStep extends BrowserPlanStep {
  index: number;
  result?: BrowserStepResult | null;
  error?: string | null;
  logs: BrowserStepLog[];
  startedAt?: Date | string | null;
  finishedAt?: Date | string | null;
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

export interface BrowserRunRecord {
  _id?: unknown;
  id?: string;
  userId: string;
  goal: string;
  startUrl?: string | null;
  status: BrowserRunStatus;
  steps: BrowserRunStep[];
  approvals: BrowserApproval[];
  results?: BrowserRunResults | null;
  error?: string | null;
  startedAt?: Date | string | null;
  finishedAt?: Date | string | null;
  createdAt?: Date | string;
  updatedAt?: Date | string;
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

export interface CreateBrowserRunInput {
  userId: string;
  goal: string;
  startUrl?: string | null;
  steps: BrowserRunStep[];
}

export interface BrowserRunListParams {
  status?: BrowserRunStatus;
  limit?: number;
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

/** Storage contract injected into the service; mirrors data-schemas browserRun methods. */
export interface BrowserRunStore {
  createBrowserRun(input: CreateBrowserRunInput): Promise<BrowserRunRecord>;
  getBrowserRun(userId: string, runId: string): Promise<BrowserRunRecord | null>;
  listBrowserRuns(userId: string, params?: BrowserRunListParams): Promise<BrowserRunRecord[]>;
  markBrowserRunRunning(userId: string, runId: string): Promise<BrowserRunRecord | null>;
  approveBrowserRun(
    userId: string,
    runId: string,
    approval: BrowserApproval,
  ): Promise<BrowserRunRecord | null>;
  rejectBrowserRun(
    userId: string,
    runId: string,
    approval: BrowserApproval,
  ): Promise<BrowserRunRecord | null>;
  cancelBrowserRun(
    userId: string,
    runId: string,
    reason?: string,
  ): Promise<BrowserRunRecord | null>;
  updateBrowserRunStep(input: UpdateBrowserRunStepInput): Promise<BrowserRunRecord | null>;
  completeBrowserRun(input: CompleteBrowserRunInput): Promise<BrowserRunRecord | null>;
}

export interface BrowserArtifactStore {
  saveScreenshot(input: {
    runId: string;
    stepId: string;
    data: Buffer;
    dir?: string;
  }): Promise<{ path: string }>;
  readScreenshot(path: string, options?: { dir?: string }): Promise<Buffer | null>;
}

export interface BrowserEngineExecutionResult {
  url?: string;
  title?: string;
  text?: string;
  links?: BrowserLink[];
  tables?: BrowserTable[];
  tabs?: BrowserTabInfo[];
  screenshot?: Buffer;
}

export interface BrowserEngineExecuteOptions {
  signal: AbortSignal;
  timeoutMs: number;
}

export interface BrowserEngineSession {
  execute(
    action: BrowserAction,
    options: BrowserEngineExecuteOptions,
  ): Promise<BrowserEngineExecutionResult>;
  close(): Promise<void>;
}

export interface BrowserEngineLaunchOptions {
  settings: BrowserAgentSettings;
  /** Network-level URL policy applied to navigations, redirects and subresources. */
  checkUrl: (url: string) => Promise<{ allowed: boolean; reason?: string }>;
}

export interface BrowserEngine {
  readonly name?: string;
  isAvailable(): Promise<boolean>;
  launch(options: BrowserEngineLaunchOptions): Promise<BrowserEngineSession>;
}

export interface BrowserRunPlanInput {
  goal: string;
  startUrl?: string;
  actions?: BrowserAction[];
}

export interface BrowserCreateRunParams extends BrowserRunPlanInput {
  userId: string;
  settings: BrowserAgentSettings;
}

export interface BrowserExecuteStepParams {
  userId: string;
  runId: string;
  stepId: string;
  settings: BrowserAgentSettings;
  signal?: AbortSignal;
}

export interface BrowserAgentStatus {
  enabled: boolean;
  allowedOrigins: string[];
  allowPrivateNetwork: boolean;
  maxSteps: number;
  stepTimeoutMs: number;
  runTimeoutMs: number;
  maxOutputChars: number;
  engineAvailable: boolean;
}

export interface BrowserAgentService {
  createRun(params: BrowserCreateRunParams): Promise<BrowserRunRecord>;
  getRun(userId: string, runId: string): Promise<BrowserRunRecord | null>;
  listRuns(userId: string, params?: BrowserRunListParams): Promise<BrowserRunRecord[]>;
  approveRun(userId: string, runId: string, input?: { note?: string }): Promise<BrowserRunRecord>;
  rejectRun(userId: string, runId: string, input?: { note?: string }): Promise<BrowserRunRecord>;
  cancelRun(userId: string, runId: string, reason?: string): Promise<BrowserRunRecord>;
  executeStep(params: BrowserExecuteStepParams): Promise<BrowserRunRecord>;
  getScreenshot(
    userId: string,
    runId: string,
    stepId: string,
    settings: BrowserAgentSettings,
  ): Promise<{ buffer: Buffer; contentType: string }>;
  getStatus(settings: BrowserAgentSettings): Promise<BrowserAgentStatus>;
}

export interface BrowserAgentHandlersDeps {
  service: BrowserAgentService;
  env?: Record<string, string | undefined>;
}

export interface BrowserAgentHandlers {
  createRun: (req: ServerRequest, res: Response) => Promise<Response>;
  listRuns: (req: ServerRequest, res: Response) => Promise<Response>;
  getRun: (req: ServerRequest, res: Response) => Promise<Response>;
  approveRun: (req: ServerRequest, res: Response) => Promise<Response>;
  rejectRun: (req: ServerRequest, res: Response) => Promise<Response>;
  cancelRun: (req: ServerRequest, res: Response) => Promise<Response>;
  executeStep: (req: ServerRequest, res: Response) => Promise<Response>;
  getScreenshot: (req: ServerRequest, res: Response) => Promise<Response | void>;
  getStatus: (req: ServerRequest, res: Response) => Promise<Response>;
}
