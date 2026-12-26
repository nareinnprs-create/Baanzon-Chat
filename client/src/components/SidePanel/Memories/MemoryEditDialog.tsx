import React, { useState, useMemo } from 'react';
import { PermissionTypes, Permissions } from 'librechat-data-provider';
import {
  OGDialog,
  OGDialogTemplate,
  Button,
  FieldMessage,
  Label,
  Input,
  Spinner,
  Textarea,
  useToastContext,
} from '@librechat/client';
import type { TUserMemory } from 'librechat-data-provider';
import {
  MEMORY_SOURCES,
  parseMemoryMetadataDraft,
  getMemoryKeyError,
  getMemoryValueError,
  getMemoryApiErrorMessage,
} from '~/utils/memory';
import { useUpdateMemoryMutation, useMemoriesQuery } from '~/data-provider';
import { getMemoryAddress, getMemoryUpdateAddress } from './address';
import { useLocalize, useHasAccess, useClockFormat } from '~/hooks';
import MemoryUsageBadge from './MemoryUsageBadge';

interface MemoryEditDialogProps {
  memory: TUserMemory | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: React.ReactNode;
  triggerRef?: React.MutableRefObject<HTMLButtonElement | null>;
}

const formatDateTime = (dateString: string, hour12?: boolean): string => {
  return new Date(dateString).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12,
  });
};

export default function MemoryEditDialog({
  memory,
  open,
  onOpenChange,
  children,
  triggerRef,
}: MemoryEditDialogProps) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const { data: memData } = useMemoriesQuery();
  const hour12 = useClockFormat();

  const hasUpdateAccess = useHasAccess({
    permissionType: PermissionTypes.MEMORIES,
    permission: Permissions.UPDATE,
  });

  const { mutate: updateMemory, isLoading } = useUpdateMemoryMutation({
    onSuccess: () => {
      showToast({
        message: localize('com_ui_saved'),
        status: 'success',
      });
      onOpenChange(false);
      setTimeout(() => {
        triggerRef?.current?.focus();
      }, 0);
    },
    onError: (error: Error) => {
      showToast({
        message: getMemoryApiErrorMessage(error, localize('com_ui_error')),
        status: 'error',
      });
    },
  });

  const [key, setKey] = useState('');
  const [value, setValue] = useState('');
  const [originalKey, setOriginalKey] = useState('');
  const [touched, setTouched] = useState({ key: false, value: false });
  const [prevMemory, setPrevMemory] = useState<TUserMemory | null>(null);
  const [source, setSource] = useState('');
  const [confidence, setConfidence] = useState('');
  const [expiresInDays, setExpiresInDays] = useState('');
  const [clearExpiry, setClearExpiry] = useState(false);
  const [metadataText, setMetadataText] = useState('');
  const memoryAddress = memory ? getMemoryAddress(memory) : null;
  const requiresKey =
    memoryAddress == null || !('id' in memoryAddress) || memory?.key.trim() !== '';

  if (memory !== prevMemory) {
    setPrevMemory(memory);
    if (memory) {
      setKey(memory.key);
      setValue(memory.value);
      setOriginalKey(memory.key);
      setTouched({ key: false, value: false });
      setSource(memory.source ?? '');
      setConfidence(
        typeof memory.confidence === 'number' && Number.isFinite(memory.confidence)
          ? String(memory.confidence)
          : '',
      );
      setExpiresInDays('');
      setClearExpiry(false);
      setMetadataText(
        memory.metadata != null && Object.keys(memory.metadata).length > 0
          ? JSON.stringify(memory.metadata, null, 2)
          : '',
      );
    }
  }

  const keyError =
    requiresKey || key.trim() !== ''
      ? getMemoryKeyError({
          key,
          memories: memData?.memories,
          agentId: memory?.agentId,
          originalKey,
        })
      : null;
  const valueError = getMemoryValueError(value);
  const hasErrors = keyError != null || valueError != null;
  /** Stay quiet on a pristine empty field; validate live once there is something to judge. */
  const showKeyError = hasUpdateAccess && (touched.key || key !== '');
  const showValueError = hasUpdateAccess && (touched.value || value !== '');

  const handleSave = () => {
    if (!hasUpdateAccess || !memory || !memoryAddress) {
      return;
    }

    const trimmedKey = key.trim();
    if (keyError || valueError) {
      setTouched({ key: true, value: true });
      return;
    }

    const updateAddress = getMemoryUpdateAddress(memory, trimmedKey);
    if (!updateAddress) {
      return;
    }

    const metadataResult = parseMemoryMetadataDraft({
      source,
      confidence,
      expiresInDays,
      clearExpiry,
      metadataText,
    });
    if (!metadataResult.valid) {
      showToast({ message: metadataResult.error, status: 'error' });
      return;
    }

    updateMemory({
      ...updateAddress,
      value: value.trim(),
      agentId: memory.agentId,
      ...metadataResult.patch,
    });
  };

  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && e.ctrlKey && hasUpdateAccess) {
      handleSave();
    }
  };

  // Calculate memory-specific usage: available = tokenLimit - (totalTokens - thisMemoryTokens)
  const memoryUsage = useMemo(() => {
    if (!memory?.tokenCount || !memData?.tokenLimit) {
      return null;
    }
    const availableForMemory = memData.tokenLimit - (memData.totalTokens ?? 0) + memory.tokenCount;
    const percentage = Math.round((memory.tokenCount / availableForMemory) * 100);
    return { availableForMemory, percentage };
  }, [memory?.tokenCount, memData?.tokenLimit, memData?.totalTokens]);

  return (
    <OGDialog open={open} onOpenChange={onOpenChange} triggerRef={triggerRef}>
      {children}
      <OGDialogTemplate
        title={hasUpdateAccess ? localize('com_ui_edit_memory') : localize('com_ui_view_memory')}
        showCloseButton={false}
        className="w-11/12 md:max-w-lg"
        main={
          <div className="space-y-4">
            {/* Memory metadata */}
            {memory && (
              <div className="flex items-center justify-between rounded-lg border border-border-light bg-surface-secondary px-3 py-2">
                {/* Token count - Left */}
                {memory.tokenCount !== undefined ? (
                  <span className="text-xs text-text-secondary">
                    {memory.tokenCount.toLocaleString()}{' '}
                    {localize(memory.tokenCount === 1 ? 'com_ui_token' : 'com_ui_tokens')}
                  </span>
                ) : (
                  <div />
                )}

                {/* Date - Center */}
                <span className="text-xs text-text-secondary">
                  {formatDateTime(memory.updated_at, hour12)}
                </span>

                {/* Usage badge - Right (memory-specific) */}
                {memoryUsage ? (
                  <MemoryUsageBadge
                    percentage={memoryUsage.percentage}
                    tokenLimit={memData?.tokenLimit ?? 0}
                    tooltipCurrent={memory.tokenCount}
                    tooltipMax={memoryUsage.availableForMemory}
                  />
                ) : (
                  <div />
                )}
              </div>
            )}

            {/* Key input */}
            <div className="space-y-2">
              <Label htmlFor="memory-key" className="text-sm font-medium text-text-primary">
                {localize('com_ui_key')}
              </Label>
              <Input
                id="memory-key"
                value={key}
                onChange={(e) => hasUpdateAccess && setKey(e.target.value)}
                onBlur={() => setTouched((prev) => ({ ...prev, key: true }))}
                onKeyDown={handleKeyPress}
                placeholder={localize('com_ui_enter_key')}
                className="w-full"
                disabled={!hasUpdateAccess}
                aria-invalid={showKeyError && keyError != null}
                aria-describedby="memory-key-message"
              />
              <FieldMessage
                id="memory-key-message"
                message={showKeyError && keyError ? localize(keyError) : null}
                hint={localize('com_ui_memory_key_hint')}
                lines={2}
              />
            </div>

            {/* Value textarea */}
            <div className="space-y-2">
              <Label htmlFor="memory-value" className="text-sm font-medium text-text-primary">
                {localize('com_ui_value')}
              </Label>
              <Textarea
                id="memory-value"
                value={value}
                onChange={(e) => hasUpdateAccess && setValue(e.target.value)}
                onBlur={() => setTouched((prev) => ({ ...prev, value: true }))}
                onKeyDown={handleKeyPress}
                placeholder={localize('com_ui_enter_value')}
                className="min-h-[100px] w-full resize-none rounded-lg border border-border-light bg-transparent px-3 py-2 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-border-heavy disabled:cursor-not-allowed disabled:opacity-50"
                rows={4}
                disabled={!hasUpdateAccess}
                aria-invalid={showValueError && valueError != null}
                aria-describedby="memory-value-message"
              />
              <FieldMessage
                id="memory-value-message"
                message={showValueError && valueError ? localize(valueError) : null}
              />
            </div>

            {/* Optional metadata: source, confidence, expiry, structured metadata */}
            <div className="space-y-3 rounded-lg border border-border-light p-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="memory-source" className="text-sm font-medium text-text-primary">
                    {localize('com_citation_source')}
                  </Label>
                  <select
                    id="memory-source"
                    value={source}
                    onChange={(e) => setSource(e.target.value)}
                    disabled={!hasUpdateAccess}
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
                    htmlFor="memory-confidence"
                    className="text-sm font-medium text-text-primary"
                  >
                    {localize('com_ui_confidence')}
                  </Label>
                  <Input
                    id="memory-confidence"
                    type="number"
                    min={0}
                    max={1}
                    step={0.05}
                    value={confidence}
                    onChange={(e) => setConfidence(e.target.value)}
                    placeholder="0 – 1"
                    disabled={!hasUpdateAccess}
                    className="w-full"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="memory-expiry" className="text-sm font-medium text-text-primary">
                  {localize('com_files_expires')}
                </Label>
                <div className="flex items-center gap-2">
                  <Input
                    id="memory-expiry"
                    type="number"
                    min={1}
                    step={1}
                    value={expiresInDays}
                    onChange={(e) => {
                      setExpiresInDays(e.target.value);
                      if (e.target.value.trim() !== '') {
                        setClearExpiry(false);
                      }
                    }}
                    placeholder="Days from now"
                    disabled={!hasUpdateAccess || clearExpiry}
                    className="flex-1"
                  />
                  {memory?.expiresAt != null && hasUpdateAccess && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setClearExpiry(true);
                        setExpiresInDays('');
                      }}
                      aria-pressed={clearExpiry}
                    >
                      {localize('com_ui_clear')}
                    </Button>
                  )}
                </div>
                {memory?.expiresAt != null && (
                  <p className="text-xs text-text-secondary">
                    {formatDateTime(memory.expiresAt, hour12)}
                    {clearExpiry ? ' → —' : ''}
                  </p>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="memory-metadata" className="text-sm font-medium text-text-primary">
                  {localize('com_ui_metadata')}
                </Label>
                <Textarea
                  id="memory-metadata"
                  value={metadataText}
                  onChange={(e) => setMetadataText(e.target.value)}
                  placeholder='{"tags": ["work"]}'
                  className="min-h-[70px] w-full resize-none rounded-lg border border-border-light bg-transparent px-3 py-2 font-mono text-xs text-text-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-border-heavy disabled:cursor-not-allowed disabled:opacity-50"
                  rows={3}
                  disabled={!hasUpdateAccess}
                />
              </div>
            </div>
          </div>
        }
        buttons={
          hasUpdateAccess ? (
            <Button
              type="button"
              variant="submit"
              onClick={handleSave}
              aria-label={localize('com_ui_save')}
              disabled={isLoading || !memoryAddress || hasErrors}
            >
              {isLoading ? <Spinner className="size-4" /> : localize('com_ui_save')}
            </Button>
          ) : null
        }
      />
    </OGDialog>
  );
}
