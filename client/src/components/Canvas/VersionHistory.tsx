import { useState } from 'react';
import { Button, EmptyState, Spinner } from '@librechat/client';
import { GitCompare, History, RotateCcw, Save, Trash2 } from 'lucide-react';
import type { CanvasCompareResult, CanvasDocument, CanvasVersion } from './types';
import { describeVersionChanges, describeVersionDiff } from './state';
import { formatTimestamp } from '~/utils/canvas';
import { CANVAS_LABELS as L } from './labels';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

export type VersionHistoryProps = {
  versions: CanvasVersion[];
  /** The document versions are compared against for the diff summary. */
  currentDocument: CanvasDocument | null;
  className?: string;
  /** Snapshot the current document; omitted when saving is not offered. */
  onCreate?: () => void;
  onRestore: (versionId: string) => void;
  onDelete?: (versionId: string) => void;
  /** Optional backend comparison for revisions persisted as artifacts. */
  compareVersion?: (version: CanvasVersion) => Promise<CanvasCompareResult | null>;
};

/**
 * The version list: each snapshot shows its label, when it was saved, and a
 * block-level diff against the current document, with compare, restore and
 * optional delete actions. Purely presentational; the workspace owns the
 * collection.
 */
export default function VersionHistory({
  versions,
  currentDocument,
  className,
  onCreate,
  onRestore,
  onDelete,
  compareVersion,
}: VersionHistoryProps) {
  const localize = useLocalize();
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [compareState, setCompareState] = useState<{
    versionId: string;
    loading: boolean;
    result: CanvasCompareResult | null;
    error: boolean;
  } | null>(null);
  const ordered = [...versions].reverse();

  const toggleCompare = (version: CanvasVersion) => {
    const isComparing = expandedId === version.id;
    if (isComparing) {
      setExpandedId(null);
      setCompareState(null);
      return;
    }
    setExpandedId(version.id);
    setCompareState(null);
    if (!compareVersion || version.remoteVersion == null) {
      return;
    }
    setCompareState({ versionId: version.id, loading: true, result: null, error: false });
    void compareVersion(version)
      .then((result) => {
        if (result == null) {
          setCompareState(null);
          return;
        }
        setCompareState({ versionId: version.id, loading: false, result, error: false });
      })
      .catch(() => {
        setCompareState({ versionId: version.id, loading: false, result: null, error: true });
      });
  };
  const versionChangeLabel = (kind: 'added' | 'removed' | 'changed') => {
    if (kind === 'added') {
      return localize(L.versionBlockAdded);
    }
    if (kind === 'removed') {
      return localize(L.versionBlockRemoved);
    }
    return localize(L.versionBlockChanged);
  };

  return (
    <div className={cn('flex h-full min-h-0 flex-col gap-4 overflow-auto p-4', className)}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-text-primary">{localize(L.versionsHeading)}</h3>
        {onCreate ? (
          <Button type="button" variant="outline" size="sm" onClick={onCreate}>
            <Save className="size-4" aria-hidden="true" />
            {localize(L.createVersion)}
          </Button>
        ) : null}
      </div>

      {versions.length === 0 ? (
        <EmptyState
          icon={History}
          title={localize(L.versionsEmptyTitle)}
          description={localize(L.versionsEmptyDescription)}
        />
      ) : (
        <ul aria-label={localize(L.versionsHeading)} className="flex list-none flex-col gap-2 p-0">
          {ordered.map((version) => {
            const activeCompare = compareState?.versionId === version.id ? compareState : null;
            const remoteResult = activeCompare?.result ?? null;
            const localDiff = describeVersionDiff(version.document, currentDocument);
            const diff = remoteResult ? remoteResult.summary : localDiff;
            const changed = diff.added + diff.removed + diff.changed > 0;
            const titleChanged = remoteResult
              ? Boolean(remoteResult.titleChanged)
              : version.document.title !== currentDocument?.title;
            const isCurrent = !changed && !titleChanged;
            const isComparing = expandedId === version.id;
            const changes = isComparing
              ? (remoteResult?.changes ?? describeVersionChanges(version.document, currentDocument))
              : [];
            return (
              <li
                key={version.id}
                className={cn(
                  'flex flex-col gap-1.5 rounded-xl border border-border-light bg-surface-primary p-3',
                  isComparing && 'border-border-medium',
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="min-w-0 flex-1 break-words text-sm font-medium text-text-primary">
                    {version.label}
                  </span>
                  {isCurrent ? (
                    <span className="shrink-0 rounded-full bg-surface-tertiary px-2 py-0.5 text-xs text-text-secondary">
                      {localize(L.versionCurrent)}
                    </span>
                  ) : null}
                </div>
                <p className="text-xs text-text-secondary">
                  {localize(L.versionCreatedAt, { at: formatTimestamp(version.createdAt) })}
                </p>
                <p className="text-xs text-text-secondary" data-testid="canvas-version-diff">
                  {changed
                    ? localize(L.versionDiffSummary, {
                        added: diff.added,
                        removed: diff.removed,
                        changed: diff.changed,
                      })
                    : localize(L.versionDiffUnchanged)}
                </p>
                <div className="flex flex-wrap items-center gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-expanded={isComparing}
                    onClick={() => toggleCompare(version)}
                  >
                    <GitCompare className="size-4" aria-hidden="true" />
                    {localize(isComparing ? L.hideComparison : L.compareVersion)}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={isCurrent}
                    onClick={() => onRestore(version.id)}
                  >
                    <RotateCcw className="size-4" aria-hidden="true" />
                    {localize(L.restoreVersion)}
                  </Button>
                  {onDelete ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      className="max-md:min-h-11 max-md:min-w-11"
                      aria-label={localize(L.deleteVersion)}
                      onClick={() => onDelete(version.id)}
                    >
                      <Trash2 className="size-4" aria-hidden="true" />
                    </Button>
                  ) : null}
                </div>

                {isComparing ? (
                  <div
                    role="region"
                    aria-label={localize(L.versionCompareHeading)}
                    className="flex flex-col gap-2 rounded-lg border border-border-light bg-surface-secondary p-2"
                  >
                    <p className="text-xs font-medium text-text-primary">
                      {localize(L.versionCompareHeading)}
                    </p>
                    {activeCompare?.loading ? (
                      <p
                        role="status"
                        className="flex items-center gap-2 text-xs text-text-secondary"
                      >
                        <Spinner className="size-3.5" aria-hidden="true" />
                        {localize(L.comparingVersion)}
                      </p>
                    ) : null}
                    {activeCompare?.error ? (
                      <p role="alert" className="text-xs text-text-destructive">
                        {localize(L.compareFailed)}
                      </p>
                    ) : null}
                    {titleChanged ? (
                      <p className="break-words text-xs text-status-warning">
                        {localize(L.versionTitleChanged, {
                          from: remoteResult?.titleFrom ?? version.document.title,
                          to: remoteResult?.titleTo ?? currentDocument?.title ?? '',
                        })}
                      </p>
                    ) : null}
                    {!activeCompare?.loading && changes.length === 0 && !titleChanged ? (
                      <p className="text-xs text-text-secondary">
                        {localize(L.versionCompareEmpty)}
                      </p>
                    ) : null}
                    {!activeCompare?.loading && (changes.length > 0 || titleChanged) ? (
                      <ul className="flex list-none flex-col gap-1.5 p-0">
                        {changes.map((change, index) => (
                          <li
                            key={`${change.kind}-${change.blockId ?? index}`}
                            data-testid="canvas-version-change"
                            className="flex flex-col gap-1 rounded-md border border-border-light bg-surface-primary p-2 text-xs"
                          >
                            <span
                              className={cn(
                                'font-medium',
                                change.kind === 'added' && 'text-status-success',
                                change.kind === 'removed' && 'text-status-error',
                                change.kind === 'changed' && 'text-status-warning',
                              )}
                            >
                              {versionChangeLabel(change.kind)}
                            </span>
                            {change.kind === 'changed' && change.previousText != null ? (
                              <span className="whitespace-pre-wrap break-words text-text-secondary line-through">
                                {change.previousText}
                              </span>
                            ) : null}
                            <span
                              className={cn(
                                'whitespace-pre-wrap break-words text-text-primary',
                                change.kind === 'removed' && 'line-through',
                              )}
                            >
                              {change.text}
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
