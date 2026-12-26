import type { ActionApprovalAssessment, ChatFirstToolId } from 'librechat-data-provider';

export interface ChatFirstClientAction {
  type: string;
  [key: string]: unknown;
}

export interface ChatFirstExecuteResult {
  ok: boolean;
  toolId: ChatFirstToolId;
  toolName?: string;
  title?: string;
  summary?: string;
  data?: Record<string, unknown>;
  url?: string | null;
  approval?: ActionApprovalAssessment | null;
  pendingApproval?: boolean;
  /** Signed token issued with a pending approval; echoed back on approve. */
  approvalToken?: string;
  approvalExpiresAt?: number | string;
  clientAction?: ChatFirstClientAction | null;
  error?: string;
  code?: string;
  truncated?: boolean;
}

export interface ChatFirstSlashStep {
  toolId: ChatFirstToolId;
  toolName?: string;
  result?: ChatFirstExecuteResult;
}

export interface ChatFirstSlashState {
  status: 'pending' | 'done' | 'awaiting_approval';
  toolId: ChatFirstToolId;
  toolName?: string;
  result?: ChatFirstExecuteResult;
  /** Present for multi-step `/cmd && /cmd2` workflows; single-step keeps the flat shape. */
  steps?: ChatFirstSlashStep[];
  /** Command re-posted with `approved: true` when the user approves a pending step. */
  approvalRequest?: {
    command: string;
    prompt: string;
    approvalToken?: string;
    approvalExpiresAt?: number | string;
  };
  /** Workflow segments that still run after the pending approval step. */
  remainingCommands?: string[];
}
