import type { ActionApprovalAssessment, ChatFirstToolId } from 'librechat-data-provider';

export interface ChatFirstExecuteResult {
  ok: boolean;
  toolId: ChatFirstToolId;
  toolName?: string;
  title?: string;
  summary?: string;
  data?: Record<string, unknown>;
  url?: string | null;
  approval?: ActionApprovalAssessment | null;
  error?: string;
  code?: string;
  truncated?: boolean;
}

export interface ChatFirstSlashState {
  status: 'pending' | 'done';
  toolId: ChatFirstToolId;
  toolName?: string;
  result?: ChatFirstExecuteResult;
}
