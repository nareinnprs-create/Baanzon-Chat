import { useCallback } from 'react';
import type { TOptions } from 'i18next';
import type { TranslationKeys } from '~/hooks';
import { useLocalize } from '~/hooks';
import messages from './i18n.json';

export const CODING_AGENT_MESSAGES: Record<string, string> = messages;

export const CODING_AGENT_LABELS = {
  title: 'com_ui_coding_agent_title',
  workspaceStatus: 'com_ui_coding_agent_workspace_status',
  loading: 'com_ui_coding_agent_loading',
  workspaceFallback: 'com_ui_coding_agent_workspace_fallback',
  notConfigured: 'com_ui_coding_agent_not_configured',
  approveToggle: 'com_ui_coding_agent_approve_toggle',
  approveLabel: 'com_ui_coding_agent_approve_label',
  disabled: 'com_ui_coding_agent_disabled',
  files: 'com_ui_coding_agent_files',
  refresh: 'com_ui_coding_agent_refresh',
  noFiles: 'com_ui_coding_agent_no_files',
  editor: 'com_ui_coding_agent_editor',
  editorEmpty: 'com_ui_coding_agent_editor_empty',
  editorLabel: 'com_ui_coding_agent_editor_label',
  save: 'com_ui_coding_agent_save',
  delete: 'com_ui_coding_agent_delete',
  commandOutput: 'com_ui_coding_agent_command_output',
  command: 'com_ui_coding_agent_command',
  commandPlaceholder: 'com_ui_coding_agent_command_placeholder',
  runCommand: 'com_ui_coding_agent_run_command',
  runTests: 'com_ui_coding_agent_run_tests',
  stdout: 'com_ui_coding_agent_stdout',
  stderr: 'com_ui_coding_agent_stderr',
  exitCode: 'com_ui_coding_agent_exit_code',
  timedOut: 'com_ui_coding_agent_timed_out',
  truncated: 'com_ui_coding_agent_truncated',
  diff: 'com_ui_coding_agent_diff',
  refreshDiff: 'com_ui_coding_agent_refresh_diff',
  staged: 'com_ui_coding_agent_staged',
  stagedDiff: 'com_ui_coding_agent_staged_diff',
  pullRequest: 'com_ui_coding_agent_pull_request',
  prTitle: 'com_ui_coding_agent_pr_title',
  prTitlePlaceholder: 'com_ui_coding_agent_pr_title_placeholder',
  headBranch: 'com_ui_coding_agent_head_branch',
  headBranchPlaceholder: 'com_ui_coding_agent_head_branch_placeholder',
  baseBranch: 'com_ui_coding_agent_base_branch',
  baseBranchPlaceholder: 'com_ui_coding_agent_base_branch_placeholder',
  prBody: 'com_ui_coding_agent_pr_body',
  prBodyPlaceholder: 'com_ui_coding_agent_pr_body_placeholder',
  createPr: 'com_ui_coding_agent_create_pr',
  prFailed: 'com_ui_coding_agent_pr_failed',
  prUrl: 'com_ui_coding_agent_pr_url',
  prCreated: 'com_ui_coding_agent_pr_created',
  prCreatedNumber: 'com_ui_coding_agent_pr_created_number',
  prCreateFailed: 'com_ui_coding_agent_pr_create_failed',
  requestFailed: 'com_ui_coding_agent_request_failed',
  toolFailed: 'com_ui_coding_agent_tool_failed',
  listFilesFailed: 'com_ui_coding_agent_list_files_failed',
} as const;

export type CodingAgentLabelKey = (typeof CODING_AGENT_LABELS)[keyof typeof CODING_AGENT_LABELS];

function interpolate(template: string, options?: TOptions): string {
  if (!options) {
    return template;
  }
  const values = options as Record<string, unknown>;
  return template.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (match, token: string) => {
    const value = values[token];
    return value == null ? match : String(value);
  });
}

/**
 * Localizes Coding Agent copy through the app translator and falls back to the
 * feature's bundled `i18n.json` when the key has not been promoted into the
 * global locale bundle yet. Once promoted, translations win automatically.
 */
export function useCodingAgentLocalize(): (key: CodingAgentLabelKey, options?: TOptions) => string {
  const localize = useLocalize();
  return useCallback(
    (key: CodingAgentLabelKey, options?: TOptions) => {
      const translated = localize(key as TranslationKeys, options);
      if (translated === key) {
        return interpolate(CODING_AGENT_MESSAGES[key] ?? key, options);
      }
      return translated;
    },
    [localize],
  );
}
