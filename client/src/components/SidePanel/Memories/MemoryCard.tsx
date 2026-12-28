import type { TUserMemory } from 'librechat-data-provider';
import { getMemoryMetadataEntries } from '~/utils/memory';
import MemoryCardActions from './MemoryCardActions';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

interface MemoryCardProps {
  memory: TUserMemory;
  hasUpdateAccess: boolean;
}

const formatDate = (dateString: string): string => {
  return new Date(dateString).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
};

function formatMoreMetadata(count: number): string {
  return `+${count} metadata`;
}

export default function MemoryCard({ memory, hasUpdateAccess }: MemoryCardProps) {
  const localize = useLocalize();
  const displayKey = memory.key || localize('com_ui_memory');
  const projectId =
    typeof memory.metadata?.projectId === 'string' && memory.metadata.projectId.trim() !== ''
      ? memory.metadata.projectId.trim()
      : null;
  const metadataEntries = getMemoryMetadataEntries(memory.metadata).filter(
    ([key]) => key !== 'projectId',
  );
  const hasConfidence = typeof memory.confidence === 'number' && Number.isFinite(memory.confidence);
  const hasDetails =
    memory.source != null ||
    hasConfidence ||
    memory.expiresAt != null ||
    projectId != null ||
    metadataEntries.length > 0;

  return (
    <div
      className={cn(
        'rounded-lg px-3 py-2.5',
        'border border-border-light bg-transparent',
        'hover:bg-surface-secondary',
      )}
    >
      {/* Row 1: Key + Agent badge + Token count + Actions */}
      <div className="flex items-center gap-2">
        <span className="truncate text-sm font-semibold text-text-primary">{displayKey}</span>
        {memory.agentId != null && (
          <span
            className="shrink-0 truncate rounded-full border border-border-light px-2 py-0.5 text-xs text-text-secondary"
            title={localize('com_ui_memory_agent_badge')}
          >
            {memory.agentName ?? memory.agentId}
          </span>
        )}
        {memory.tokenCount !== undefined && (
          <span className="shrink-0 text-xs text-text-secondary">
            {memory.tokenCount}{' '}
            {localize(memory.tokenCount === 1 ? 'com_ui_token' : 'com_ui_tokens')}
          </span>
        )}
        {hasUpdateAccess && (
          <div className="ml-auto shrink-0">
            <MemoryCardActions memory={memory} />
          </div>
        )}
      </div>

      {/* Row 2: Value + Date */}
      <div className="mt-1 flex items-baseline gap-2">
        <p className="min-w-0 flex-1 truncate text-sm text-text-primary" title={memory.value}>
          {memory.value}
        </p>
        <span className="shrink-0 text-xs text-text-secondary">
          {formatDate(memory.updated_at)}
        </span>
      </div>

      {/* Row 3: Source / confidence / expiry / metadata */}
      {hasDetails && (
        <div
          className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-text-secondary"
          data-testid="memory-metadata"
        >
          {memory.source != null && (
            <span
              className="rounded-full border border-border-light px-2 py-0.5"
              title={localize('com_citation_source')}
            >
              {memory.source}
            </span>
          )}
          {projectId != null && (
            <span
              data-testid="memory-project-badge"
              className="max-w-full truncate rounded-full border border-border-light px-2 py-0.5"
              title={`Project: ${projectId}`}
            >
              {`Project: ${projectId}`}
            </span>
          )}
          {hasConfidence && (
            <span
              className="rounded-full border border-border-light px-2 py-0.5"
              title="Confidence"
            >
              {Math.round((memory.confidence as number) * 100)}%
            </span>
          )}
          {memory.expiresAt != null && (
            <span
              className="rounded-full border border-border-light px-2 py-0.5"
              title={localize('com_files_expires')}
            >
              {localize('com_files_expires')} {formatDate(memory.expiresAt)}
            </span>
          )}
          {metadataEntries.slice(0, 3).map(([key, value]) => (
            <span
              key={key}
              className="max-w-full truncate rounded-full border border-border-light px-2 py-0.5"
              title={`${key}: ${value}`}
            >
              {key}: {value}
            </span>
          ))}
          {metadataEntries.length > 3 && (
            <span title={JSON.stringify(memory.metadata)}>
              {formatMoreMetadata(metadataEntries.length - 3)}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
