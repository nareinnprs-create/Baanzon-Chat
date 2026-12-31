/**
 * Voice tool bridge: narrow, safety-first adapter over the existing chat-first
 * tool definitions/executor. Only allowlisted feature tools are exposed to the
 * realtime LLM; read-only tools may run automatically, every other tool needs
 * an explicit per-call confirmation (never auto-approved).
 */
import { assessActionApproval } from 'librechat-data-provider';

export interface VoiceToolDefinition {
  name: string;
  description?: string;
  parameters?: Record<string, unknown>;
}

export interface VoiceToolExecuteInput {
  userId: string;
  conversationId: string;
  name: string;
  args: Record<string, unknown>;
  signal?: AbortSignal;
}

export interface VoiceToolBridge {
  definitions: VoiceToolDefinition[];
  execute(input: VoiceToolExecuteInput): Promise<string>;
}

export interface VoiceToolApproval {
  category: string;
  reason: string;
  allowedDecisions?: string[];
}

/**
 * Feature tools exposed to the realtime voice session. Generic action,
 * connector and browser tools stay on the chat overlay path for now.
 */
export const VOICE_TOOL_NAMES: readonly string[] = [
  'study_create_set',
  'study_list_sets',
  'task_create',
  'task_list',
  'task_complete',
  'office_create_document',
  'office_list_documents',
  'audio_overview_create',
  'audio_overview_list',
  'image_edit',
  'collab_list_rooms',
  'collab_create_room',
  'collab_add_comment',
  'data_lab_analyze',
  'deep_research_create',
  'canvas_create_draft',
  'voice_open_guide',
  'workflow_list',
  'workflow_create',
  'developer_list_api_keys',
  'developer_get_usage',
];

const READ_ONLY_TOOL_NAMES = new Set([
  'study_list_sets',
  'task_list',
  'office_list_documents',
  'audio_overview_list',
  'collab_list_rooms',
  'data_lab_analyze',
  'voice_open_guide',
  'workflow_list',
  'developer_list_api_keys',
  'developer_get_usage',
]);

/** Conservative: only explicitly classified read-only tools run automatically. */
export function isReadOnlyVoiceTool(toolName: string): boolean {
  return READ_ONLY_TOOL_NAMES.has(toolName);
}

/** Null for read-only tools; otherwise the approval policy for the call. */
export function voiceToolApproval(toolName: string, args: unknown): VoiceToolApproval | null {
  if (isReadOnlyVoiceTool(toolName)) {
    return null;
  }
  const assessed = assessActionApproval({ toolName, args });
  if (assessed) {
    return {
      category: assessed.category,
      reason: assessed.reason,
      allowedDecisions: assessed.allowedDecisions,
    };
  }
  return {
    category: 'side_effect',
    reason: 'This action changes your data and needs your confirmation.',
    allowedDecisions: ['approve', 'reject'],
  };
}

export function createVoiceToolBridge(deps: {
  definitions: VoiceToolDefinition[];
  execute(input: VoiceToolExecuteInput): Promise<string>;
}): VoiceToolBridge {
  const allowed = new Set(VOICE_TOOL_NAMES);
  const definitions = deps.definitions
    .filter((definition) => allowed.has(definition.name))
    .map((definition) => ({
      name: definition.name,
      ...(definition.description ? { description: definition.description } : {}),
      ...(definition.parameters ? { parameters: definition.parameters } : {}),
    }));
  return {
    definitions,
    execute: deps.execute,
  };
}
