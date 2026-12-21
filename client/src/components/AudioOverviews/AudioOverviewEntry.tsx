import { useMemo, useState } from 'react';
import { Podcast } from 'lucide-react';
import { Provider, useAtom } from 'jotai';
import { Button } from '@librechat/client';
import type { AudioOverview, AudioOverviewSourceType } from './types';
import type { AudioOverviewsClient } from './api';
import AudioOverviewCreateDialog from './AudioOverviewCreateDialog';
import { audioOverviewCreateOpenAtom } from './atoms';
import { useAudioOverviewLocalize } from './labels';
import { createAudioOverviewsClient } from './api';
import { useAuthToken } from '~/hooks/AuthContext';
import { cn } from '~/utils';

export interface AudioOverviewEntryProps {
  sourceType: Exclude<AudioOverviewSourceType, 'paste'>;
  sourceId: string;
  sourceTitle?: string;
  /** Injectable client for tests/embedding; defaults to the authenticated HTTP client. */
  client?: AudioOverviewsClient;
  className?: string;
  onCreated?: (overview: AudioOverview) => void;
}

function AudioOverviewEntryInner({
  sourceType,
  sourceId,
  sourceTitle,
  client,
  className,
  onCreated,
}: AudioOverviewEntryProps & { client: AudioOverviewsClient }) {
  const t = useAudioOverviewLocalize();
  const [open, setOpen] = useAtom(audioOverviewCreateOpenAtom);
  const [createdTitle, setCreatedTitle] = useState<string | null>(null);

  return (
    <span className={cn('inline-flex flex-col items-start gap-1', className)}>
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
        <Podcast className="size-4" aria-hidden="true" />
        {t('embedButton')}
      </Button>
      {createdTitle != null ? (
        <span role="status" className="text-xs text-text-secondary">
          {`${t('embedCreated')} ${createdTitle}`}
        </span>
      ) : null}
      <AudioOverviewCreateDialog
        open={open}
        onOpenChange={setOpen}
        client={client}
        defaultSourceType={sourceType}
        defaultSourceId={sourceId}
        defaultSourceTitle={sourceTitle}
        onCreated={(overview) => {
          setCreatedTitle(overview.title);
          onCreated?.(overview);
        }}
      />
    </span>
  );
}

function AudioOverviewEntryWithAuth(props: AudioOverviewEntryProps) {
  const token = useAuthToken();
  const client = useMemo(() => createAudioOverviewsClient({ token }), [token]);
  return <AudioOverviewEntryInner {...props} client={client} />;
}

/**
 * Embeddable entry point for a chat, project or knowledge collection: renders a
 * "Create audio overview" button that opens the create dialog with that source
 * prefilled. Mounts its own Jotai Provider so it works outside the route.
 */
export default function AudioOverviewEntry(props: AudioOverviewEntryProps) {
  return (
    <Provider>
      {props.client ? (
        <AudioOverviewEntryInner {...props} client={props.client} />
      ) : (
        <AudioOverviewEntryWithAuth {...props} />
      )}
    </Provider>
  );
}
