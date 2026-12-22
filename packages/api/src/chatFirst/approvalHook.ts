import { assessActionApproval } from 'librechat-data-provider';
import type { HookCallback } from '@librechat/agents';

/**
 * Matches every chat-first tool name. Kept as a simple anchored prefix
 * alternation so the SDK's `new RegExp` matcher stays cheap and bounded.
 */
export const CHAT_FIRST_APPROVAL_HOOK_MATCHER =
  '^(?:browser_|connector_|study_|task_|office_|audio_overview_|image_edit|collab_|data_lab_|deep_research_|canvas_|voice_|workflow_|developer_)';

/**
 * Unified approval model for chat-first actions. Browser actions, sends,
 * shares, publishes, payments and destructive operations pause for human
 * approval; read-only lookups fall through to the configured policy.
 */
export function createChatFirstApprovalHook(): HookCallback<'PreToolUse'> {
  return async (input) => {
    const assessment = assessActionApproval({
      toolName: input.toolName,
      args: input.toolInput,
    });
    if (assessment == null) {
      return {};
    }
    return {
      decision: 'ask',
      reason: assessment.reason,
      allowedDecisions: assessment.allowedDecisions,
    };
  };
}
