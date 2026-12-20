import type { TModelSpec } from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';

export type SpecCapability = {
  key: string;
  labelKey: TranslationKeys;
};

/** Truthy capability flags a model spec already carries, in display order. */
export function getSpecCapabilities(spec: TModelSpec | undefined): SpecCapability[] {
  if (spec == null) {
    return [];
  }
  const capabilities: SpecCapability[] = [];
  if (spec.webSearch) {
    capabilities.push({ key: 'web', labelKey: 'com_ui_web_search' });
  }
  if (spec.fileSearch) {
    capabilities.push({ key: 'file', labelKey: 'com_assistants_file_search' });
  }
  if (spec.executeCode) {
    capabilities.push({ key: 'code', labelKey: 'com_assistants_code_interpreter' });
  }
  if (spec.memory) {
    capabilities.push({ key: 'memory', labelKey: 'com_ui_memory' });
  }
  if (spec.artifacts) {
    capabilities.push({ key: 'artifacts', labelKey: 'com_ui_artifacts' });
  }
  if (spec.skills) {
    capabilities.push({ key: 'skills', labelKey: 'com_ui_skills' });
  }
  if (Array.isArray(spec.mcpServers) && spec.mcpServers.length > 0) {
    capabilities.push({ key: 'mcp', labelKey: 'com_ui_context_tools_mcp' });
  }
  if (spec.subagents?.enabled) {
    capabilities.push({ key: 'subagents', labelKey: 'com_ui_agent_subagents' });
  }
  if (spec.runInBackground) {
    capabilities.push({ key: 'background', labelKey: 'com_ui_tool_background' });
  }
  return capabilities;
}

/** Compact context-window label from token-config data, when present. */
export function formatContextLimit(context: number | undefined | null): string | null {
  if (typeof context !== 'number' || !Number.isFinite(context) || context <= 0) {
    return null;
  }
  if (context >= 1_000_000) {
    const millions = context / 1_000_000;
    return `${Number.isInteger(millions) ? millions : millions.toFixed(1)}M`;
  }
  if (context >= 1000) {
    return `${Math.round(context / 1000)}K`;
  }
  return String(context);
}

export function isAgentSpec(spec: TModelSpec | undefined): boolean {
  if (spec == null) {
    return false;
  }
  return spec.preset?.endpoint === 'agents' || Boolean(spec.preset?.agent_id);
}
