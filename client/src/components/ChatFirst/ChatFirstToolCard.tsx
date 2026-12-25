import { useMemo } from 'react';
import { Button } from '@librechat/client';
import { useNavigate } from 'react-router-dom';
import { ArrowUpRight, CheckCircle2, Loader2, ShieldAlert, TriangleAlert } from 'lucide-react';
import {
  assessActionApproval,
  getChatFirstToolIdForToolName,
  getChatFirstToolMeta,
  isChatFirstToolId,
} from 'librechat-data-provider';
import type {
  ActionApprovalAssessment,
  ChatFirstToolId,
  TAttachment,
} from 'librechat-data-provider';
import { getChatFirstIcon, localizeOrFallback } from './utils';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

interface ChatFirstToolCardProps {
  name?: string;
  toolId?: ChatFirstToolId;
  approval?: ActionApprovalAssessment | null;
  args?: string | Record<string, unknown>;
  output?: string | null;
  isSubmitting?: boolean;
  runStepStatus?: string;
  toolCallId?: string;
  attachments?: TAttachment[];
  approvalPending?: boolean;
  onApprove?: () => void;
  onReject?: () => void;
}

interface ParsedToolResult {
  ok?: boolean;
  toolId?: string;
  toolName?: string;
  title?: string;
  summary?: string;
  error?: string;
  code?: string;
  url?: string;
  runId?: string;
  status?: string;
  message?: string;
  approval?: ActionApprovalAssessment | null;
  pendingApproval?: boolean;
  truncated?: boolean;
  data?: Record<string, unknown>;
}

/** Workspace routes for the action-catalog toolIds (meta routes stay the fallback). */
const TOOL_ROUTES: Record<string, string> = {
  projects: '/projects',
  knowledge: '/knowledge',
  prompts: '/prompts',
  schedules: '/schedules',
  share: '/share',
  files: '/files',
  notifications: '/notifications',
  insights: '/insights',
  personalization: '/personalization',
  agents: '/agents',
  'web-search': '/search',
  'code-interpreter': '/code',
  'file-search': '/files-search',
  billing: '/billing',
  mcp: '/mcp',
  export: '/export',
  admin: '/admin',
  role: '/tools',
};

const TOOL_ID_PARAMS: Record<string, string> = {
  projects: 'projectId',
  knowledge: 'collectionId',
  prompts: 'promptId',
  schedules: 'scheduleId',
  share: 'shareId',
  files: 'fileId',
  agents: 'agentId',
};

const TOOL_TAB_ROUTES = new Set(['student', 'business', 'engineering', 'founder']);

const TOOL_SINGLE_PARAMS: Record<string, string> = {
  medical: 'caseId',
  'research-studio': 'paperId',
  templates: 'templateId',
  experts: 'expertId',
  payments: 'transactionId',
  messaging: 'conversationId',
  'document-ai': 'documentId',
};

function parseResult(output: string | null | undefined): ParsedToolResult | null {
  if (!output) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(output);
    return parsed != null && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as ParsedToolResult)
      : null;
  } catch {
    return null;
  }
}

function workspaceHref(
  route: string,
  toolId: string | null,
  result: ParsedToolResult | null,
  toolName: string,
): string {
  const params = new URLSearchParams();
  const data = result?.data ?? {};
  if (toolId === 'study' && typeof data.setId === 'string') {
    params.set('setId', data.setId);
  } else if (toolId === 'tasks' && typeof data.taskId === 'string') {
    params.set('taskId', data.taskId);
  } else if (toolId === 'office' && typeof data.documentId === 'string') {
    params.set('documentId', data.documentId);
    if (typeof data.kind === 'string') {
      params.set('kind', data.kind);
    }
  } else if (toolId === 'audio-overviews' && typeof data.overviewId === 'string') {
    params.set('overviewId', data.overviewId);
  } else if (toolId === 'image-editor' && typeof data.fileId === 'string') {
    params.set('fileId', data.fileId);
  } else if (toolId === 'browser-agent') {
    const runId = result?.runId ?? data.runId;
    if (typeof runId === 'string') {
      params.set('runId', runId);
    }
  } else if (toolId === 'collaboration' && typeof data.roomId === 'string') {
    params.set('roomId', data.roomId);
  } else if (toolId === 'connectors') {
    const provider = toolName.replace(/^connector_/, '').split('_')[0];
    if (provider) {
      params.set('provider', provider);
    }
  } else if (toolId === 'canvas' && typeof data.draftId === 'string') {
    params.set('draftId', data.draftId);
  } else if (toolId === 'workflow' && typeof data.workflowId === 'string') {
    params.set('workflowId', data.workflowId);
  } else if (toolId === 'deep-research' && typeof data.topic === 'string') {
    params.set('topic', data.topic);
  } else if (toolId === 'developer') {
    params.set('tab', toolName.includes('usage') ? 'usage' : 'keys');
  } else if (toolId != null && toolId in TOOL_ID_PARAMS) {
    const param = TOOL_ID_PARAMS[toolId];
    const value = data[param];
    if (typeof value === 'string') {
      params.set(param, value);
    }
  } else if (toolId != null && TOOL_TAB_ROUTES.has(toolId)) {
    if (typeof data.tab === 'string') {
      params.set('tab', data.tab);
    }
  } else if (toolId != null && toolId in TOOL_SINGLE_PARAMS) {
    const param = TOOL_SINGLE_PARAMS[toolId];
    const value = data[param];
    if (typeof value === 'string') {
      params.set(param, value);
    }
  }
  const baseRoute = (toolId != null ? TOOL_ROUTES[toolId] : undefined) ?? route;
  const safeRoute =
    typeof baseRoute === 'string' && baseRoute.startsWith('/') ? baseRoute : '/tools';
  const query = params.toString();
  return query ? `${safeRoute}?${query}` : safeRoute;
}

/**
 * Inline result card for a chat-first tool call. Replaces the raw JSON tool
 * dump with a scannable outcome and a direct route into the deep workspace.
 */
export default function ChatFirstToolCard({
  name = '',
  toolId: explicitToolId,
  approval: explicitApproval,
  args = {},
  output,
  isSubmitting = false,
  runStepStatus,
  toolCallId,
  attachments,
  approvalPending = false,
  onApprove,
  onReject,
}: ChatFirstToolCardProps) {
  const localize = useLocalize();
  const navigate = useNavigate();
  const result = useMemo(() => parseResult(output), [output]);
  const resultToolId =
    result?.toolId != null && isChatFirstToolId(result.toolId) ? result.toolId : undefined;
  const toolId = explicitToolId ?? resultToolId ?? getChatFirstToolIdForToolName(name);
  const meta = toolId != null ? getChatFirstToolMeta(toolId) : undefined;
  const Icon = getChatFirstIcon(meta?.icon ?? 'Wrench');
  const approval = useMemo(() => {
    if (explicitApproval !== undefined) {
      return explicitApproval;
    }
    if (result?.approval !== undefined) {
      return result.approval;
    }
    return name ? assessActionApproval({ toolName: name, args }) : null;
  }, [args, explicitApproval, name, result?.approval]);

  if (meta == null || toolId == null) {
    return null;
  }

  const pending = approvalPending === true || result?.pendingApproval === true;
  const failed =
    !pending &&
    (runStepStatus === 'failed' ||
      result?.ok === false ||
      (typeof output === 'string' && /^\s*\{[^}]*"error"/.test(output) && result == null));
  const running = !output && !failed && !pending && isSubmitting;
  let title = result?.title;
  if (!title) {
    title = failed
      ? localizeOrFallback(localize, 'com_ui_tools_hub_failed', 'Action failed')
      : localizeOrFallback(localize, meta.titleKey, meta.fallbackTitle);
  }
  let summary = result?.summary || result?.message || result?.error;
  if (!summary) {
    if (running) {
      summary = localizeOrFallback(localize, 'com_ui_tools_hub_running', 'Running...');
    } else if (result?.runId) {
      summary = `Run ${result.runId}`;
    } else {
      summary = localizeOrFallback(localize, 'com_ui_tools_hub_done', 'Completed');
    }
  }
  let statusIcon = <Icon className="size-4" aria-hidden="true" />;
  if (running) {
    statusIcon = <Loader2 className="size-4 animate-spin" aria-hidden="true" />;
  } else if (failed) {
    statusIcon = <TriangleAlert className="size-4" aria-hidden="true" />;
  } else if (pending) {
    statusIcon = <ShieldAlert className="size-4 text-status-warning" aria-hidden="true" />;
  }

  const dataEntries = result?.data
    ? Object.entries(result.data).filter(
        ([, value]) =>
          value != null &&
          (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'),
      )
    : [];
  const href = workspaceHref(meta.route, toolId, result, name || result?.toolName || '');
  const firstAttachment = attachments?.find((attachment) =>
    String((attachment as { type?: string }).type ?? '').startsWith('image/'),
  );

  return (
    <div
      data-testid={`chat-first-tool-card-${toolId}`}
      data-tool-call-id={toolCallId}
      className="my-2 w-full rounded-xl border border-border-light bg-surface-secondary p-3.5"
    >
      <div className="flex items-start gap-3">
        <span
          className={cn(
            'flex size-9 shrink-0 items-center justify-center rounded-lg border border-border-light bg-surface-primary',
            failed ? 'text-status-error' : 'text-text-secondary',
          )}
        >
          {statusIcon}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="truncate text-sm font-semibold text-text-primary">{title}</h3>
            {!running && !failed && !pending && (
              <CheckCircle2 className="size-3.5 text-status-success" aria-hidden="true" />
            )}
            {approval != null && !pending && (
              <span className="inline-flex items-center gap-1 rounded-full border border-border-light bg-surface-primary px-2 py-0.5 text-[11px] font-medium text-text-secondary">
                <ShieldAlert className="size-3" aria-hidden="true" />
                {localizeOrFallback(localize, approval.labelKey, approval.fallbackLabel)}
              </span>
            )}
          </div>
          <p className="mt-1 text-xs leading-5 text-text-secondary">{summary}</p>
          {dataEntries.length > 0 && (
            <dl className="mt-2 flex flex-wrap gap-1.5">
              {dataEntries.slice(0, 6).map(([key, value]) => (
                <div
                  key={key}
                  className="rounded-md border border-border-light bg-surface-primary px-2 py-1 text-[11px] text-text-secondary"
                >
                  <dt className="inline font-medium text-text-tertiary">{key}: </dt>
                  <dd className="inline">{String(value)}</dd>
                </div>
              ))}
            </dl>
          )}
          {firstAttachment != null && (
            <a
              href={(firstAttachment as { filepath?: string }).filepath ?? '#'}
              target="_blank"
              rel="noreferrer"
              className="mt-2 inline-block text-xs font-medium text-text-primary underline"
            >
              {localizeOrFallback(localize, 'com_ui_open_image', 'Open image')}
            </a>
          )}
        </div>
        <div className="flex shrink-0 flex-col gap-1.5">
          {pending && (
            <>
              <Button type="button" size="sm" data-testid="chat-first-approve" onClick={onApprove}>
                {localizeOrFallback(localize, 'com_ui_approve', 'Approve')}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                data-testid="chat-first-reject"
                onClick={onReject}
              >
                {localizeOrFallback(localize, 'com_ui_reject', 'Reject')}
              </Button>
            </>
          )}
          <Button
            type="button"
            size="sm"
            variant="outline"
            data-testid={`chat-first-open-workspace-${toolId}`}
            onClick={() => navigate(href)}
            className="gap-1.5"
          >
            {localizeOrFallback(localize, 'com_ui_open_in_workspace', 'Open in workspace')}
            <ArrowUpRight className="size-3.5" aria-hidden="true" />
          </Button>
          {running && (
            <span className="text-right text-[11px] text-text-tertiary">
              {localizeOrFallback(localize, 'com_ui_tools_hub_running', 'Running...')}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
