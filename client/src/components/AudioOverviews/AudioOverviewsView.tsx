import { useCallback, useEffect, useRef, useState } from 'react';
import { Headphones, Plus } from 'lucide-react';
import { Button, EmptyState } from '@librechat/client';
import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import type { AudioOverviewsClient } from './api';
import type { AudioOverview } from './types';
import {
  audioOverviewCreateOpenAtom,
  audioOverviewsAtom,
  audioOverviewsErrorAtom,
  audioOverviewsLoadingAtom,
  selectedAudioOverviewIdAtom,
} from './atoms';
import AudioOverviewCreateDialog from './AudioOverviewCreateDialog';
import WorkspaceShell from '~/components/Workspace/WorkspaceShell';
import AudioOverviewPlayer from './AudioOverviewPlayer';
import { useAudioOverviewLocalize } from './labels';
import { formatAudioTime } from './sync';
import { cn } from '~/utils';

export interface AudioOverviewsViewProps {
  client: AudioOverviewsClient;
  initialOverviewId?: string | null;
  className?: string;
}

const SOURCE_LABEL_KEYS = {
  chat: 'sourceChat',
  project: 'sourceProject',
  knowledge: 'sourceKnowledge',
  paste: 'sourcePaste',
} as const;

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

/**
 * Audio Overviews workspace: library list on the left, player + transcript on
 * the right, and the create dialog behind the New action. All feature state
 * lives in this folder's Jotai atoms so the route or an embedded entry point
 * can mount it under its own Provider.
 */
export default function AudioOverviewsView({
  client,
  initialOverviewId = null,
  className,
}: AudioOverviewsViewProps) {
  const t = useAudioOverviewLocalize();
  const tRef = useRef(t);
  tRef.current = t;
  const overviews = useAtomValue(audioOverviewsAtom);
  const setOverviews = useSetAtom(audioOverviewsAtom);
  const loading = useAtomValue(audioOverviewsLoadingAtom);
  const setLoading = useSetAtom(audioOverviewsLoadingAtom);
  const error = useAtomValue(audioOverviewsErrorAtom);
  const setError = useSetAtom(audioOverviewsErrorAtom);
  const [selectedId, setSelectedId] = useAtom(selectedAudioOverviewIdAtom);
  const [createOpen, setCreateOpen] = useAtom(audioOverviewCreateOpenAtom);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const load = useCallback(
    async (preferId?: string | null) => {
      setLoading(true);
      setError(null);
      setDeleteError(null);
      try {
        const list = await client.list();
        setOverviews(list);
        setSelectedId((previous) => {
          const target = preferId ?? previous;
          if (target && list.some((overview) => overview.id === target)) {
            return target;
          }
          return list[0]?.id ?? null;
        });
      } catch (caught) {
        setError(errorMessage(caught, tRef.current('libraryEmptyDescription')));
      } finally {
        setLoading(false);
      }
    },
    [client, setError, setLoading, setOverviews, setSelectedId],
  );

  useEffect(() => {
    void load(initialOverviewId);
  }, [load, initialOverviewId]);

  const selected = overviews.find((overview) => overview.id === selectedId) ?? null;

  const handleCreated = useCallback(
    (overview: AudioOverview) => {
      setOverviews((previous) => [overview, ...previous.filter((item) => item.id !== overview.id)]);
      setSelectedId(overview.id);
    },
    [setOverviews, setSelectedId],
  );

  const handleUpdated = useCallback(
    (updated: AudioOverview) => {
      setOverviews((previous) => previous.map((item) => (item.id === updated.id ? updated : item)));
    },
    [setOverviews],
  );

  const handleDeleted = useCallback(
    (id: string) => {
      setDeleteError(null);
      const next = overviews.filter((item) => item.id !== id);
      setOverviews(next);
      setSelectedId((current) => (current === id ? (next[0]?.id ?? null) : current));
    },
    [overviews, setOverviews, setSelectedId],
  );

  const hasOverviews = overviews.length > 0;
  const openCreate = () => setCreateOpen(true);

  return (
    <>
      <WorkspaceShell
        title={t('title')}
        description={t('description')}
        icon={<Headphones className="size-5" aria-hidden="true" />}
        actions={
          <Button type="button" variant="default" size="sm" onClick={openCreate}>
            <Plus className="size-4" aria-hidden="true" />
            {t('newOverview')}
          </Button>
        }
        className={className}
        loading={loading}
        error={error ?? deleteError}
        onRetry={() => void load(selectedId)}
        empty={!loading && error == null && !hasOverviews}
        emptyTitle={t('libraryEmptyTitle')}
        emptyDescription={t('libraryEmptyDescription')}
        emptyIcon={Headphones}
        emptyAction={
          <Button type="button" variant="default" size="sm" onClick={openCreate}>
            <Plus className="size-4" aria-hidden="true" />
            {t('createFirst')}
          </Button>
        }
      >
        <div className="grid min-h-0 gap-4 p-4 sm:p-6 lg:grid-cols-[18rem_minmax(0,1fr)]">
          <aside aria-label={t('libraryHeading')} className="flex min-w-0 flex-col gap-2">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-text-secondary">
              {t('libraryHeading')}
            </h2>
            <ul className="flex flex-col gap-1.5">
              {overviews.map((overview) => {
                const isSelected = overview.id === selectedId;
                return (
                  <li key={overview.id}>
                    <button
                      type="button"
                      aria-current={isSelected ? 'true' : undefined}
                      onClick={() => setSelectedId(overview.id)}
                      className={cn(
                        'flex w-full flex-col items-start gap-0.5 rounded-lg border px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary',
                        isSelected
                          ? 'border-border-medium bg-surface-tertiary text-text-primary'
                          : 'border-border-light bg-surface-secondary text-text-primary hover:bg-surface-hover',
                      )}
                    >
                      <span className="w-full truncate text-sm font-medium">{overview.title}</span>
                      <span className="flex w-full items-center justify-between gap-2 text-xs text-text-secondary">
                        <span>{t(SOURCE_LABEL_KEYS[overview.sourceType])}</span>
                        <span className="tabular-nums">
                          {formatAudioTime(overview.audioDurationMs / 1000)}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </aside>
          <div className="min-w-0">
            {selected ? (
              <AudioOverviewPlayer
                key={`${selected.id}:${selected.updatedAt}`}
                overview={selected}
                client={client}
                onDeleted={handleDeleted}
                onUpdated={handleUpdated}
              />
            ) : (
              <EmptyState
                icon={Headphones}
                title={t('playerSelectPrompt')}
                description={t('playerSelectDescription')}
              />
            )}
          </div>
        </div>
      </WorkspaceShell>
      <AudioOverviewCreateDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        client={client}
        onCreated={handleCreated}
      />
    </>
  );
}
