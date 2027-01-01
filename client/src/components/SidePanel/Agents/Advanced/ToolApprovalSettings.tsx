import { useEffect, useState } from 'react';
import { useFormContext } from 'react-hook-form';
import { Input, Label } from '@librechat/client';
import type { Agent } from 'librechat-data-provider';
import type { AgentForm } from '~/common';
import { useLocalize } from '~/hooks';

type ToolApproval = NonNullable<Agent['toolApproval']>;

export function parseToolApprovalPatterns(value: string): string[] | undefined {
  const patterns = value
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  return patterns.length > 0 ? patterns : undefined;
}

export function normalizeToolApproval(
  current: ToolApproval | undefined,
  patch: Partial<ToolApproval>,
): ToolApproval | undefined {
  const next: ToolApproval = { ...current, ...patch };
  const cleaned: ToolApproval = {
    ...(next.mode ? { mode: next.mode } : {}),
    ...(next.allow?.length ? { allow: next.allow } : {}),
    ...(next.deny?.length ? { deny: next.deny } : {}),
    ...(next.ask?.length ? { ask: next.ask } : {}),
    ...(next.reason?.trim() ? { reason: next.reason.trim() } : {}),
  };
  return Object.keys(cleaned).length > 0 ? cleaned : undefined;
}

export default function ToolApprovalSettings() {
  const localize = useLocalize();
  const { getValues, setValue, watch } = useFormContext<AgentForm>();
  const agentId = watch('id');
  const [allowText, setAllowText] = useState('');
  const [denyText, setDenyText] = useState('');
  const [askText, setAskText] = useState('');
  const [reason, setReason] = useState('');
  const mode = watch('toolApproval')?.mode ?? '';

  useEffect(() => {
    const current = getValues('toolApproval');
    setAllowText((current?.allow ?? []).join(', '));
    setDenyText((current?.deny ?? []).join(', '));
    setAskText((current?.ask ?? []).join(', '));
    setReason(current?.reason ?? '');
  }, [agentId, getValues]);

  const update = (patch: Partial<ToolApproval>) => {
    const current = getValues('toolApproval');
    const next = normalizeToolApproval(current, patch);
    // An already-customized agent must send an empty object when cleared so the
    // persisted override is overwritten; untouched agents keep the field unset.
    setValue('toolApproval', next ?? (current !== undefined ? {} : undefined), {
      shouldDirty: true,
    });
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor="toolApproval.mode" className="w-auto text-[13px] font-medium">
          {localize('com_ui_agent_tool_approval')}
        </Label>
        <select
          id="toolApproval.mode"
          value={mode}
          onChange={(event) =>
            update({
              mode: (event.target.value || undefined) as ToolApproval['mode'],
            })
          }
          className="h-9 rounded-lg border border-border-light bg-surface-primary px-2 text-sm text-text-primary"
        >
          <option value="">{localize('com_ui_agent_tool_approval_inherit')}</option>
          <option value="default">{localize('com_ui_agent_tool_approval_default')}</option>
          <option value="dontAsk">{localize('com_ui_agent_tool_approval_dont_ask')}</option>
          <option value="bypass">{localize('com_ui_agent_tool_approval_bypass')}</option>
        </select>
      </div>
      <Input
        id="toolApproval.allow"
        aria-label={localize('com_ui_agent_tool_approval_allow')}
        placeholder={localize('com_ui_agent_tool_approval_allow_placeholder')}
        value={allowText}
        onChange={(event) => {
          setAllowText(event.target.value);
          update({ allow: parseToolApprovalPatterns(event.target.value) });
        }}
        className="h-9 w-full"
      />
      <Input
        id="toolApproval.deny"
        aria-label={localize('com_ui_agent_tool_approval_deny')}
        placeholder={localize('com_ui_agent_tool_approval_deny_placeholder')}
        value={denyText}
        onChange={(event) => {
          setDenyText(event.target.value);
          update({ deny: parseToolApprovalPatterns(event.target.value) });
        }}
        className="h-9 w-full"
      />
      <Input
        id="toolApproval.ask"
        aria-label={localize('com_ui_agent_tool_approval_ask')}
        placeholder={localize('com_ui_agent_tool_approval_ask_placeholder')}
        value={askText}
        onChange={(event) => {
          setAskText(event.target.value);
          update({ ask: parseToolApprovalPatterns(event.target.value) });
        }}
        className="h-9 w-full"
      />
      <Input
        id="toolApproval.reason"
        aria-label={localize('com_ui_agent_tool_approval_reason')}
        placeholder={localize('com_ui_agent_tool_approval_reason_placeholder')}
        value={reason}
        onChange={(event) => {
          setReason(event.target.value);
          update({ reason: event.target.value || undefined });
        }}
        className="h-9 w-full"
      />
    </div>
  );
}
