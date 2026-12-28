import React from 'react';
import { Button, Input, Label, Textarea } from '@librechat/client';
import { MEMORY_SOURCES } from '~/utils/memory';
import { useLocalize } from '~/hooks';

interface MemoryMetadataFieldsProps {
  idPrefix: string;
  source: string;
  confidence: string;
  expiresInDays: string;
  metadataText: string;
  projectId?: string;
  disabled?: boolean;
  clearExpiry?: boolean;
  onSourceChange: (value: string) => void;
  onConfidenceChange: (value: string) => void;
  onExpiresInDaysChange: (value: string) => void;
  onMetadataTextChange: (value: string) => void;
  onProjectIdChange?: (value: string) => void;
  onClearExpiry?: () => void;
  expiryHint?: React.ReactNode;
}

/** Shared optional metadata fields for memory create and edit dialogs. */
export default function MemoryMetadataFields({
  idPrefix,
  source,
  confidence,
  expiresInDays,
  metadataText,
  projectId = '',
  disabled = false,
  clearExpiry = false,
  onSourceChange,
  onConfidenceChange,
  onExpiresInDaysChange,
  onMetadataTextChange,
  onProjectIdChange,
  onClearExpiry,
  expiryHint,
}: MemoryMetadataFieldsProps) {
  const localize = useLocalize();
  const projectLabelKey = localize('com_ui_project');
  const projectLabel = projectLabelKey === 'com_ui_project' ? 'Project' : projectLabelKey;

  return (
    <div className="space-y-3 rounded-lg border border-border-light p-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor={`${idPrefix}-source`} className="text-sm font-medium text-text-primary">
            {localize('com_citation_source')}
          </Label>
          <select
            id={`${idPrefix}-source`}
            value={source}
            onChange={(e) => onSourceChange(e.target.value)}
            disabled={disabled}
            className="w-full rounded-md border border-border-light bg-surface-primary px-2 py-1.5 text-sm text-text-primary disabled:cursor-not-allowed disabled:opacity-50"
          >
            <option value="">—</option>
            {MEMORY_SOURCES.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-2">
          <Label
            htmlFor={`${idPrefix}-confidence`}
            className="text-sm font-medium text-text-primary"
          >
            {localize('com_ui_confidence')}
          </Label>
          <Input
            id={`${idPrefix}-confidence`}
            type="number"
            min={0}
            max={1}
            step={0.05}
            value={confidence}
            onChange={(e) => onConfidenceChange(e.target.value)}
            placeholder="0 – 1"
            disabled={disabled}
            className="w-full"
          />
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor={`${idPrefix}-expiry`} className="text-sm font-medium text-text-primary">
          {localize('com_files_expires')}
        </Label>
        <div className="flex items-center gap-2">
          <Input
            id={`${idPrefix}-expiry`}
            type="number"
            min={1}
            step={1}
            value={expiresInDays}
            onChange={(e) => onExpiresInDaysChange(e.target.value)}
            placeholder="Days from now"
            disabled={disabled || clearExpiry}
            className="flex-1"
          />
          {onClearExpiry != null && !disabled && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onClearExpiry}
              aria-pressed={clearExpiry}
            >
              {localize('com_ui_clear')}
            </Button>
          )}
        </div>
        {expiryHint}
      </div>

      {onProjectIdChange != null && (
        <div className="space-y-2">
          <Label
            htmlFor={`${idPrefix}-project`}
            className="text-sm font-medium text-text-primary"
          >
            {projectLabel}
          </Label>
          <Input
            id={`${idPrefix}-project`}
            value={projectId}
            onChange={(e) => onProjectIdChange(e.target.value)}
            placeholder="Optional project name or id"
            disabled={disabled}
            className="w-full"
          />
        </div>
      )}

      <div className="space-y-2">
        <Label htmlFor={`${idPrefix}-metadata`} className="text-sm font-medium text-text-primary">
          {localize('com_ui_metadata')}
        </Label>
        <Textarea
          id={`${idPrefix}-metadata`}
          value={metadataText}
          onChange={(e) => onMetadataTextChange(e.target.value)}
          placeholder='{"tags": ["work"]}'
          className="min-h-[70px] w-full resize-none rounded-lg border border-border-light bg-transparent px-3 py-2 font-mono text-xs text-text-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-border-heavy disabled:cursor-not-allowed disabled:opacity-50"
          rows={3}
          disabled={disabled}
        />
      </div>
    </div>
  );
}
