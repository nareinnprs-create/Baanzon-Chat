import {
  BROWSER_AGENT_TOOL_NAMES,
  CHAT_FIRST_ACTION_TOOL_NAMES,
  CHAT_FIRST_TOOL_NAMES,
  CONNECTOR_TOOL_NAMES,
  assessActionApproval,
} from 'librechat-data-provider';
import type { HookCallback } from '@librechat/agents';

/**
 * Matches every chat-first tool name (feature, action, connector and browser).
 * Built as an anchored exact alternation from the provider lists so the SDK's
 * `new RegExp` matcher stays cheap and bounded.
 */
export const CHAT_FIRST_APPROVAL_HOOK_MATCHER = `^(?:${[
  ...Object.values(CHAT_FIRST_TOOL_NAMES),
  ...Object.values(CHAT_FIRST_ACTION_TOOL_NAMES),
  ...BROWSER_AGENT_TOOL_NAMES,
  ...CONNECTOR_TOOL_NAMES,
  'task_delete',
  'office_delete_document',
].join('|')})$`;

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
